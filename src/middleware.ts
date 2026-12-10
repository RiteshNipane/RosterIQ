import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "../auth.config";

const { auth } = NextAuth(authConfig);

const canonicalHost = "roster-iq-ten.vercel.app";
const staleAuthCookies = [
  "__Secure-authjs.pkce.code_verifier",
  "authjs.pkce.code_verifier",
  "__Secure-authjs.state",
  "authjs.state",
  "__Secure-authjs.nonce",
  "authjs.nonce",
];

export default auth((request) => {
  const hostname = request.nextUrl.hostname.toLowerCase();
  if (process.env.NODE_ENV === "production" && hostname.endsWith(".vercel.app") && hostname !== canonicalHost) {
    const canonicalUrl = request.nextUrl.clone();
    canonicalUrl.protocol = "https:";
    canonicalUrl.hostname = canonicalHost;
    return NextResponse.redirect(canonicalUrl, 308);
  }

  const isApiRequest = request.nextUrl.pathname.startsWith("/api/");
  const authRequired = process.env.VERCEL_ENV === "production" || process.env.AUTH_ENABLED !== "false" || process.env.NODE_ENV === "production";
  const hasAuthSessionCookie = request.cookies.getAll().some(({ name }) => /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/.test(name));
  if (authRequired && !isApiRequest && request.nextUrl.pathname !== "/login" && (!request.auth?.user || !hasAuthSessionCookie)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const response = NextResponse.next();
  if (request.nextUrl.pathname === "/login" && request.method === "GET") {
    for (const name of staleAuthCookies) {
      response.cookies.set(name, "", {
        path: "/",
        expires: new Date(0),
        maxAge: 0,
        httpOnly: true,
        sameSite: "lax",
        secure: name.startsWith("__Secure-"),
      });
    }
  }
  return response;
});

export const config = {
  matcher: ["/((?!api/auth|api/session|_next/static|_next/image|favicon.ico).*)"]
};
