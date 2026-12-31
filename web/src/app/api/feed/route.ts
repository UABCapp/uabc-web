import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/auth";
import { db, feedPostsPageFor, feedPostFor } from "@/lib/db";
import { MediaError, readSubmission, saveMedia } from "@/lib/media";
import { FEED_POST_BODY_MAX } from "@/lib/feed-limits";
import { RequestBodyTooLargeError } from "@/lib/bounded-body";
import { XP } from "@/lib/levels";
import { awardAppXp } from "@/lib/levels-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const account = await currentAccount();
  if (!account) return new Response(null, { status: 401 });
  const before = new URL(request.url).searchParams.get("before");
  if (before && !/^[0-9a-f-]{36}$/i.test(before)) return NextResponse.json({ error: "Cursor inválido." }, { status: 400 });
  return NextResponse.json(await feedPostsPageFor(account.id, before ?? undefined), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Inicia sesión para publicar." }, { status: 401 });

  let submission;
  try { submission = await readSubmission(request, FEED_POST_BODY_MAX); }
  catch (cause) { return NextResponse.json({ error: cause instanceof Error ? cause.message : "No pudimos leer la publicación." }, { status: cause instanceof RequestBodyTooLargeError ? 413 : 400 }); }
  const { body, media, pollOptions } = submission;
  if ((!body && !media.length && !pollOptions.length) || body.length > FEED_POST_BODY_MAX) {
    return NextResponse.json({ error: `Escribe una publicación de hasta ${FEED_POST_BODY_MAX} caracteres o adjunta una foto o video.` }, { status: 400 });
  }
  if (pollOptions.length === 1 || pollOptions.length > 4) {
    return NextResponse.json({ error: "La encuesta necesita entre 2 y 4 opciones." }, { status: 400 });
  }

  const id = randomUUID();
  try {
    await db().prepare("INSERT INTO feed_posts (id, user_id, body) VALUES (?, ?, ?)").run(id, account.id, body || " ");
  } catch (error) {
    console.error("Post insert failed", error);
    return NextResponse.json({ error: "No pudimos publicar." }, { status: 500 });
  }
  if (pollOptions.length >= 2) {
    try {
      for (const [index, label] of pollOptions.entries()) {
        await db().prepare("INSERT INTO feed_poll_options (id, post_id, label, position) VALUES (?, ?, ?, ?)")
          .run(randomUUID(), id, label, index);
      }
    } catch (error) {
      await db().prepare("DELETE FROM feed_posts WHERE id = ? AND user_id = ?").run(id, account.id);
      console.error("Poll insert failed", error);
      return NextResponse.json({ error: "No pudimos guardar la encuesta." }, { status: 500 });
    }
  }
  try { await saveMedia("post", id, account.id, media); }
  catch (error) {
    await db().prepare("DELETE FROM feed_posts WHERE id = ? AND user_id = ?").run(id, account.id);
    if (error instanceof MediaError) return NextResponse.json({ error: error.message }, { status: 413 });
    console.error("Post media save failed", error);
    return NextResponse.json({ error: "No pudimos guardar el archivo." }, { status: 500 });
  }
  await awardAppXp(account.id, `post:${id}`, XP.post).catch((error) => console.error("Post XP award failed", error));
  const handles = [...new Set([...body.matchAll(/(?:^|\s)@([\w.-]{1,32})\b/g)].map(match => match[1].toLowerCase()))].slice(0, 20);
  for (const handle of handles) {
    const mentioned = await db().prepare("SELECT id FROM users WHERE lower(username) = ? AND id != ?").get(handle, account.id) as { id: string } | undefined;
    if (mentioned) await db().prepare("INSERT OR IGNORE INTO feed_mentions (post_id, user_id) VALUES (?, ?)").run(id, mentioned.id);
  }
  const post = await feedPostFor(id, account.id);
  return NextResponse.json({ post }, { status: 201 });
}
