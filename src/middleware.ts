import { NextResponse, type NextRequest } from "next/server";
import { oldHostRedirectUrl } from "@/lib/old-host-redirect";

export function middleware(request: NextRequest) {
  const location = oldHostRedirectUrl({
    method: request.method,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    accept: request.headers.get("accept"),
    fetchDest: request.headers.get("sec-fetch-dest"),
    fetchMode: request.headers.get("sec-fetch-mode"),
  });
  if (!location) return NextResponse.next();
  return NextResponse.redirect(location, {
    status: 307,
    headers: { "Cache-Control": "no-store" },
  });
}

export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico).*)"],
};
