import { NextResponse } from "next/server";
import { currentAccount, currentAccountWithRole, currentTokenHash, Role } from "@/lib/auth";
import { userXpSql } from "@/lib/levels";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request: Request) {
  return NextResponse.json({ token: await currentTokenHash() })
}
