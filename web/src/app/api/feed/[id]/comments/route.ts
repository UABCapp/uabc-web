import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/auth";
import { db, mediaJsonSelect } from "@/lib/db";
import { MediaError, readSubmission, saveMedia } from "@/lib/media";
import { FEED_COMMENT_BODY_MAX } from "@/lib/feed-limits";
import { RequestBodyTooLargeError } from "@/lib/bounded-body";
import { XP } from "@/lib/levels";
import { awardAppXp } from "@/lib/levels-store";
import { userXpSql } from "@/lib/levels";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Inicia sesión para ver comentarios." }, { status: 401 });
  const { id } = await context.params;
  if (!await db().prepare("SELECT 1 FROM feed_posts WHERE id = ?").get(id)) return NextResponse.json({ error: "Publicación no encontrada." }, { status: 404 });
  const comments = await db().prepare(`SELECT feed_comments.id, feed_comments.user_id, feed_comments.parent_id, feed_comments.body, feed_comments.created_at,
    ${mediaJsonSelect("comment", "feed_comments.id")},
    COALESCE(NULLIF(trim(COALESCE(users.first_name,'') || ' ' || COALESCE(users.last_name,'')), ''), users.name) AS author, users.username AS handle, CASE WHEN users.avatar_data IS NOT NULL THEN users.id END AS avatar_id, (${userXpSql("users.id")}) AS author_xp, users.favorite_color, users.id = ? AS mine,
    (SELECT COUNT(*) FROM feed_comment_likes WHERE comment_id = feed_comments.id) AS likes,
    EXISTS(SELECT 1 FROM feed_comment_likes WHERE comment_id = feed_comments.id AND user_id = ?) AS liked
    FROM feed_comments JOIN users ON users.id = feed_comments.user_id
    WHERE feed_comments.post_id = ? ORDER BY feed_comments.created_at ASC, feed_comments.rowid ASC LIMIT 500`)
    .all(account.id, account.id, id);
  return NextResponse.json({ comments });
}

export async function POST(request: Request, context: Context) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Inicia sesión para comentar." }, { status: 401 });
  const { id } = await context.params;
  const post = await db().prepare("SELECT users.allow_post_comments FROM feed_posts JOIN users ON users.id = feed_posts.user_id WHERE feed_posts.id = ?").get(id) as { allow_post_comments: number } | undefined;
  if (!post) return NextResponse.json({ error: "Publicación no encontrada." }, { status: 404 });
  if (!post.allow_post_comments) return NextResponse.json({ error: "Esta publicación no acepta comentarios." }, { status: 403 });
  let submission;
  try { submission = await readSubmission(request, FEED_COMMENT_BODY_MAX); }
  catch (cause) { return NextResponse.json({ error: cause instanceof Error ? cause.message : "No pudimos leer el comentario." }, { status: cause instanceof RequestBodyTooLargeError ? 413 : 400 }); }
  const { body, media, parentId } = submission;
  if ((!body && !media.length) || body.length > FEED_COMMENT_BODY_MAX) return NextResponse.json({ error: `Escribe un comentario de hasta ${FEED_COMMENT_BODY_MAX} caracteres o adjunta una foto o video.` }, { status: 400 });
  if (parentId) {
    if (parentId.length > 100 || !await db().prepare("SELECT 1 FROM feed_comments WHERE id = ? AND post_id = ?").get(parentId, id))
      return NextResponse.json({ error: "El comentario al que respondes ya no está disponible." }, { status: 400 });
  }
  const commentId = randomUUID();
  try {
    await db().prepare("INSERT INTO feed_comments (id, post_id, user_id, parent_id, body) VALUES (?, ?, ?, ?, ?)").run(commentId, id, account.id, parentId, body);
  } catch (error) {
    console.error("Comment insert failed", error);
    return NextResponse.json({ error: "No pudimos publicar el comentario." }, { status: 500 });
  }
  try { await saveMedia("comment", commentId, account.id, media); }
  catch (error) {
    await db().prepare("DELETE FROM feed_comments WHERE id = ? AND user_id = ?").run(commentId, account.id);
    if (error instanceof MediaError) return NextResponse.json({ error: error.message }, { status: 413 });
    console.error("Comment media save failed", error);
    return NextResponse.json({ error: "No pudimos guardar el archivo." }, { status: 500 });
  }
  await awardAppXp(account.id, `comment:${commentId}`, XP.comment).catch((error) => console.error("Comment XP award failed", error));
  const comment = await db().prepare(`SELECT feed_comments.id, feed_comments.user_id, feed_comments.parent_id, feed_comments.body, feed_comments.created_at,
    ${mediaJsonSelect("comment", "feed_comments.id")},
    COALESCE(NULLIF(trim(COALESCE(users.first_name,'') || ' ' || COALESCE(users.last_name,'')), ''), users.name) AS author, users.username AS handle, CASE WHEN users.avatar_data IS NOT NULL THEN users.id END AS avatar_id, (${userXpSql("users.id")}) AS author_xp, users.favorite_color, 1 AS mine, 0 AS likes, 0 AS liked
    FROM feed_comments JOIN users ON users.id = feed_comments.user_id WHERE feed_comments.id = ?`).get(commentId);
  return NextResponse.json({ comment }, { status: 201 });
}
