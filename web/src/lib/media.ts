import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { deleteMedia, storeMedia } from "@/lib/platform";
import { readBoundedFormData, readBoundedJson, RequestBodyTooLargeError } from "@/lib/bounded-body";
import { normalizeFeedBody } from "@/lib/feed-limits";

export type MediaOwner = "post" | "comment" | "message";
export type MediaItem = { id: string; filename: string; mime: string; size: number };
type PreparedMedia = { filename: string; mime: string; data: Buffer };

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const fileTypes = new Set([
  "application/pdf", "text/plain", "application/zip", "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export class MediaError extends Error {}

function readBody(raw: string, maxBody: number) {
  const body = normalizeFeedBody(raw);
  if (body.length > maxBody) throw new MediaError(`El texto puede tener hasta ${maxBody} caracteres.`);
  return body;
}

function matchesMime(data: Buffer, mime: string): boolean {
  if (mime === "image/jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mime === "image/png") return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/webp") return data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
  if (mime === "video/mp4") return data.toString("ascii", 4, 8) === "ftyp";
  if (mime === "video/quicktime") return ["ftyp", "moov", "mdat"].includes(data.toString("ascii", 4, 8));
  if (mime === "video/webm") return data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (mime === "application/pdf") return data.toString("ascii", 0, 5) === "%PDF-";
  if (mime === "text/plain") return !data.includes(0);
  return data[0] === 0x50 && data[1] === 0x4b && [0x03, 0x05, 0x07].includes(data[2]);
}

function pollOptionsFromValues(values: unknown[]) {
  return [...new Set(values
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim().replace(/\s+/g, " "))
    .filter((value) => value.length >= 1 && value.length <= 80))].slice(0, 4);
}

export async function readSubmission(request: Request, maxBody: number): Promise<{ body: string; media: PreparedMedia[]; parentId: string | null; pollOptions: string[] }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    const input = await readBoundedJson(request, 32_768).catch(error => {
      if (error instanceof RequestBodyTooLargeError) throw error;
      return null;
    });
    const body = typeof input?.body === "string" ? readBody(input.body, maxBody) : "";
    const pollRaw = input && typeof input === "object" && Array.isArray((input as { poll_options?: unknown }).poll_options)
      ? (input as { poll_options: unknown[] }).poll_options
      : [];
    return { body, media: [], parentId: typeof input?.parent_id === "string" ? input.parent_id : null, pollOptions: pollOptionsFromValues(pollRaw) };
  }
  const form = await readBoundedFormData(request, 31_000_000);
  if (!form) throw new MediaError("No pudimos leer los archivos.");
  return readFormSubmission(form, maxBody);
}

export async function readFormSubmission(form: FormData, maxBody: number): Promise<{ body: string; media: PreparedMedia[]; parentId: string | null; pollOptions: string[] }> {
  let body = readBody(String(form.get("body") ?? ""), maxBody);
  const parentValue = form.get("parent_id");
  const parentId = typeof parentValue === "string" && parentValue ? parentValue : null;
  const pollOptions = pollOptionsFromValues(form.getAll("poll_option"));
  const entries = form.getAll("media");
  if (entries.length > 3) throw new MediaError("Puedes adjuntar hasta tres archivos.");
  if (entries.reduce((sum, entry) => sum + (entry instanceof File ? entry.size : 0), 0) > 30_000_000)
    throw new MediaError("Los adjuntos juntos no pueden superar 30 MB.");
  const media: PreparedMedia[] = [];
  for (const entry of entries) {
    if (!(entry instanceof File)) throw new MediaError("El archivo no es válido.");
    const maxSize = imageTypes.has(entry.type) ? 5_000_000 : videoTypes.has(entry.type) ? 25_000_000 : 10_000_000;
    if ((!imageTypes.has(entry.type) && !videoTypes.has(entry.type) && !fileTypes.has(entry.type)) || entry.size < 1 || entry.size > maxSize)
      throw new MediaError("Usa fotos de hasta 5 MB, videos MP4, WebM o MOV de hasta 25 MB, o archivos de hasta 10 MB.");
    const data = Buffer.from(await entry.arrayBuffer());
    if (!matchesMime(data, entry.type)) throw new MediaError("El contenido del archivo no coincide con su formato.");
    media.push({ filename: entry.name.replace(/[\\/\r\n]/g, "_").slice(0, 120) || "archivo", mime: entry.type, data });
  }
  // DB CHECKs require length(body) >= 1; keep media-only rows as a single space (hidden by trim in the UI).
  if (!body && media.length) body = " ";
  return { body, media, parentId, pollOptions };
}

const mediaQuota = 100_000_000;

export async function reserveMediaBytes(userId: string, bytes: number) {
  if (bytes < 0 || bytes > mediaQuota) throw new MediaError("No tienes espacio para más archivos.");
  const result = await db().prepare(`INSERT INTO media_usage (user_id, used_bytes) VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET used_bytes = used_bytes + excluded.used_bytes
    WHERE used_bytes + excluded.used_bytes <= ?`).run(userId, bytes, mediaQuota);
  if (result.changes !== 1) throw new MediaError("No tienes espacio para más archivos.");
}

export async function releaseMediaBytes(userId: string, bytes: number) {
  await db().prepare("UPDATE media_usage SET used_bytes = MAX(0, used_bytes - ?) WHERE user_id = ?").run(bytes, userId);
}

export async function saveMedia(ownerType: MediaOwner, ownerId: string, userId: string, media: PreparedMedia[]) {
  if (!media.length) return;
  const bytes = media.reduce((total, item) => total + item.data.length, 0);
  await reserveMediaBytes(userId, bytes);
  const saved: { id: string; data: Buffer | string | null }[] = [];
  try {
    for (const [position, item] of media.entries()) {
      const id = randomUUID();
      const data = await storeMedia(item.data);
      saved.push({ id, data });
      await db().prepare("INSERT INTO media_attachments (id, owner_type, owner_id, position, filename, mime, size, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, ownerType, ownerId, position, item.filename, item.mime, item.data.length, data);
    }
  } catch (error) {
    for (const item of saved) {
      await db().prepare("DELETE FROM media_attachments WHERE id = ?").run(item.id);
      await deleteMedia(item.data);
    }
    await releaseMediaBytes(userId, bytes);
    throw error;
  }
}
