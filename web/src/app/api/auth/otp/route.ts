import { canSendCode, deliverCode } from "@/lib/platform";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { issueRegistrationCode } from "@/lib/registration";
import { readBoundedJson, RequestBodyTooLargeError } from "@/lib/bounded-body";
import { registrationEmailError } from "@/lib/registration-email";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: { email?: unknown };
  try { body = await readBoundedJson(request, 4_096); }
  catch (error) { return NextResponse.json({ error: error instanceof RequestBodyTooLargeError ? error.message : "Datos inválidos." }, { status: error instanceof RequestBodyTooLargeError ? 413 : 400 }); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const emailError = registrationEmailError(email);
  if (emailError) return NextResponse.json({ error: emailError }, { status: 400 });
  if (!await canSendCode(request, email)) {
    return NextResponse.json({ error: "Espera un minuto antes de volver a intentarlo." }, { status: 429 });
  }
  if (await db().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
    return NextResponse.json({ error: "Ese correo ya tiene una cuenta." }, { status: 409 });
  }
  const code = await issueRegistrationCode(email);
  try {
    return NextResponse.json(await deliverCode(email, code));
  } catch (error) {
    await db().prepare("DELETE FROM registration_codes WHERE email = ?").run(email);
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    console.error("Verification email submission failed", { code: code === "E_RECIPIENT_SUPPRESSED" ? code : "provider_error" });
    return NextResponse.json({ error: code === "E_RECIPIENT_SUPPRESSED" ? "Este correo no puede recibir mensajes. Revisa la dirección o usa otro correo." : "No se pudo enviar el correo. Inténtalo más tarde." }, { status: 503 });
  }
}
