import { NextResponse, type NextRequest } from "next/server";

const adminHosts = new Set(["admin.uabc.app", "admin.localhost"]);

export function proxy(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase() ?? "";
  const { pathname } = request.nextUrl;
  const adminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const adminApi = pathname === "/api/admin" || pathname.startsWith("/api/admin/");
  const debugApi = pathname === "/api/debug" || pathname.startsWith("/api/debug/");
  if (debugApi && process.env.NODE_ENV !== "development") {
    return new NextResponse(null, { status: 404 });
  }
  if (!adminHosts.has(host)) {
    if (adminApi) return new NextResponse(null, { status: 404 });
    return NextResponse.next();
  }
  if (adminPath) {
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/admin" ? "/" : pathname.slice("/admin".length) || "/";
    return NextResponse.redirect(url);
  }
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/maplibre") ||
    pathname === "/uabc-icon-green.svg" ||
    pathname === "/uabc-app-logo-white.png" ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  url.pathname = pathname === "/" ? "/admin" : `/admin${pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
