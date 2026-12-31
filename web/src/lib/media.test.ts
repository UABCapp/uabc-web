import { describe, expect, it } from "vitest";
import { MediaError, readFormSubmission, readSubmission, reserveMediaBytes, releaseMediaBytes, saveMedia } from "./media";
import { db, feedPostFor, personalNotificationsFor } from "./db";
import { FEED_POST_BODY_MAX } from "./feed-limits";

function requestWith(file: File) {
  const form = new FormData();
  form.append("media", file);
  return new Request("http://localhost/api/feed", { method: "POST", body: form });
}

describe("adjuntos", () => {
  it("counts a 992-character composer body as 992 even when multipart uses CRLF", async () => {
    const composer = `${"x".repeat(491)}${"\n".repeat(10)}${"x".repeat(491)}`;
    expect(composer.length).toBe(992);
    const form = new FormData();
    form.set("body", composer.replaceAll("\n", "\r\n"));
    expect(String(form.get("body")).length).toBe(1002);
    const result = await readFormSubmission(form, 1000);
    expect(result.body).toBe(composer);
    expect(result.body.length).toBe(992);
  });

  it("rejects only after newline folding exceeds the cap", async () => {
    const form = new FormData();
    form.set("body", `${"x".repeat(1000)}\r\n`);
    await expect(readFormSubmission(form, 1000)).resolves.toMatchObject({ body: "x".repeat(1000) });
    form.set("body", "x".repeat(1001));
    await expect(readFormSubmission(form, 1000)).rejects.toBeInstanceOf(MediaError);
  });

  it("accepts a post at the raised character cap", async () => {
    const form = new FormData();
    form.set("body", "ñ".repeat(FEED_POST_BODY_MAX));
    const result = await readFormSubmission(form, FEED_POST_BODY_MAX);
    expect(result.body.length).toBe(FEED_POST_BODY_MAX);
  });

  it("enforces an atomic per-account storage budget", async () => {
    process.env.RUTA_DB_PATH = ":memory:";
    db().prepare("INSERT OR IGNORE INTO users (id, name, email, password_hash, salt) VALUES (?, ?, ?, ?, ?)")
      .run("quota-user", "Ana", "quota@example.test", "hash", "salt");
    await reserveMediaBytes("quota-user", 99_999_999);
    await expect(reserveMediaBytes("quota-user", 2)).rejects.toBeInstanceOf(MediaError);
    await releaseMediaBytes("quota-user", 1);
    await reserveMediaBytes("quota-user", 2);
  });
  it("permite una foto sin texto", async () => {
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "foto.jpg", { type: "image/jpeg" });
    const result = await readSubmission(requestWith(file), 1000);
    expect(result.body).toBe(" ");
    expect(result.media).toHaveLength(1);
  });

  it("guarda un comentario solo con foto", async () => {
    process.env.RUTA_DB_PATH = ":memory:";
    db().prepare("INSERT INTO users (id, name, email, password_hash, salt) VALUES (?, ?, ?, ?, ?)").run("u-photo", "Ana", "photo@example.test", "hash", "salt");
    db().prepare("INSERT INTO feed_posts (id, user_id, body) VALUES (?, ?, ?)").run("p-photo", "u-photo", "Hola");
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "foto.jpg", { type: "image/jpeg" });
    const { body, media } = await readSubmission(requestWith(photo), 500);
    db().prepare("INSERT INTO feed_comments (id, post_id, user_id, body) VALUES (?, ?, ?, ?)").run("c-photo", "p-photo", "u-photo", body);
    await saveMedia("comment", "c-photo", "u-photo", media);
    const row = await db().prepare("SELECT body FROM feed_comments WHERE id = ?").get("c-photo") as { body: string };
    expect(row.body).toBe(" ");
    const attachments = await db().prepare("SELECT filename FROM media_attachments WHERE owner_id = ?").all("c-photo") as { filename: string }[];
    expect(attachments).toMatchObject([{ filename: "foto.jpg" }]);
  });

  it("rechaza contenido que finge ser una foto y no admite GIF", async () => {
    const fake = new File(["texto"], "foto.jpg", { type: "image/jpeg" });
    await expect(readSubmission(requestWith(fake), 1000)).rejects.toBeInstanceOf(MediaError);
    const gif = new File(["GIF89a"], "animacion.gif", { type: "image/gif" });
    await expect(readSubmission(requestWith(gif), 1000)).rejects.toBeInstanceOf(MediaError);
  });

  it("admite MP4 real y rechaza videos con un formato fingido", async () => {
    const mp4 = new File([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])], "clip.mp4", { type: "video/mp4" });
    const result = await readSubmission(requestWith(mp4), 1000);
    expect(result.body).toBe(" ");
    expect(result.media).toMatchObject([{ filename: "clip.mp4", mime: "video/mp4" }]);
    await expect(readSubmission(requestWith(new File(["not a video"], "clip.mp4", { type: "video/mp4" })), 1000)).rejects.toBeInstanceOf(MediaError);
  });

  it("recupera los adjuntos de una publicación", async () => {
    process.env.RUTA_DB_PATH = ":memory:";
    db().prepare("INSERT INTO users (id, name, email, password_hash, salt) VALUES (?, ?, ?, ?, ?)").run("u1", "Ana", "ana@example.test", "hash", "salt");
    db().prepare("INSERT INTO feed_posts (id, user_id, body) VALUES (?, ?, ?)").run("p1", "u1", "Mira esto");
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "foto.jpg", { type: "image/jpeg" });
    const { media } = await readSubmission(requestWith(photo), 1000);
    await saveMedia("post", "p1", "u1", media);
    const post = await feedPostFor("p1", "u1");
    expect(JSON.parse(post?.media_json ?? "[]")).toMatchObject([{ filename: "foto.jpg", mime: "image/jpeg" }]);
  });

  it("guarda la relación entre respuestas y permite abrir su notificación", async () => {
    process.env.RUTA_DB_PATH = ":memory:";
    db().prepare("INSERT OR IGNORE INTO users (id, name, email, password_hash, salt) VALUES (?, ?, ?, ?, ?)")
      .run("original-author", "Ana", "original@example.test", "hash", "salt");
    db().prepare("INSERT INTO users (id, name, email, password_hash, salt) VALUES (?, ?, ?, ?, ?)")
      .run("reply-author", "Luis", "luis@example.test", "hash", "salt");
    db().prepare("INSERT INTO feed_posts (id, user_id, body) VALUES (?, ?, ?)")
      .run("reply-post", "original-author", "Publicación para respuestas");
    db().prepare("INSERT INTO feed_comments (id, post_id, user_id, body) VALUES (?, ?, ?, ?)")
      .run("original-comment", "reply-post", "original-author", "Comentario original");
    const form = new FormData();
    form.set("body", "Una respuesta");
    form.set("parent_id", "original-comment");
    const submission = await readSubmission(new Request("http://localhost/api/feed/reply-post/comments", { method: "POST", body: form }), 500);
    db().prepare("INSERT INTO feed_comments (id, post_id, user_id, parent_id, body) VALUES (?, ?, ?, ?, ?)")
      .run("reply-comment", "reply-post", "reply-author", submission.parentId, submission.body);
    const notification = (await personalNotificationsFor("original-author")).find(item => item.id === "reply-comment");
    expect(notification).toMatchObject({ kind: "reply", post_id: "reply-post", comment_id: "reply-comment" });
  });
});
