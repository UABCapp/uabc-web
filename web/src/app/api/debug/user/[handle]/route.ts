import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

type Context = { params: Promise<{ handle: string; }>; };

export async function GET(_request: Request, context: Context) {
  const { handle } = await context.params;
  const user = await db().prepare("SELECT * FROM users WHERE lower(username) = lower(?)").get(handle) as { id: string } | undefined;
  if (!user) return NextResponse.json({ error: "Perfil no encontrado." }, { status: 404 });
  return NextResponse.json(user)
}
