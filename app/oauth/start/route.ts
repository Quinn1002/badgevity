import { NextResponse } from "next/server";
import { buildAuthorizeUrl, createOAuthState } from "@/lib/hevy/oauth";


/**
 * Step 1 of the authorization-code flow: mint a random state, stash it in an
 * httpOnly cookie, and redirect to Hevy's authorize page.
 * The authorization code Hevy returns is valid for 10 minutes, single use.
 */
export async function GET(request: Request) {
  const state = createOAuthState();
  const response = NextResponse.redirect(buildAuthorizeUrl(state));
  response.cookies.set("hevy_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60, // matches the code lifetime
  });
  void request;
  return response;
}
