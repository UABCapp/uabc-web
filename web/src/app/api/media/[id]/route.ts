import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/auth";
import { db } from "@/lib/db";
import { isVideoMime, mediaByteRange, mediaContentDisposition } from "@/lib/media-mime";
import { readMedia, readMediaRange } from "@/lib/platform";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Inicia sesión." }, { status: 401 });
  const { id } = await context.params;
  const item = await db().prepare("SELECT owner_type, owner_id, filename, mime, size, data FROM media_attachments WHERE id = ?").get(id) as
    { owner_type: string; owner_id: string; filename: string; mime: string; size: number; data: Buffer | string } | undefined;
  if (!item) return new Response(null, { status: 404 });

  let accessible = false;
  if (item.owner_type === "post") accessible = Boolean(await db().prepare("SELECT 1 FROM feed_posts WHERE id = ?").get(item.owner_id));
  if (item.owner_type === "comment") accessible = Boolean(await db().prepare("SELECT 1 FROM feed_comments WHERE id = ?").get(item.owner_id));
  if (item.owner_type === "message") accessible = Boolean(await db().prepare("SELECT 1 FROM direct_messages WHERE id = ? AND (sender_id = ? OR recipient_id = ?)").get(item.owner_id, account.id, account.id));
  if (!accessible) return new Response(null, { status: 404 });

  const video = isVideoMime(item.mime);
  let range: { start: number; end: number } | null = null;
  if (video) {
    try { range = mediaByteRange(request.headers.get("range"), item.size); }
    catch { return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${item.size}`, "Accept-Ranges": "bytes" } }); }
  }
  return new Response(range ? await readMediaRange(item.data as Buffer, range.start, range.end) : await readMedia(item.data as Buffer), { status: range ? 206 : 200, headers: {
    "Content-Type": item.mime,
    "Content-Disposition": mediaContentDisposition(item.mime, item.filename),
    ...(video ? { "Accept-Ranges": "bytes", "Content-Length": String(range ? range.end - range.start + 1 : item.size) } : {}),
    ...(range ? { "Content-Range": `bytes ${range.start}-${range.end}/${item.size}` } : {}),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  } });
}
