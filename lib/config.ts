/**
 * Server-side configuration. Secrets are read from env only — never hardcode
 * HEVY_CLIENT_SECRET in source (see 技术验证-进度.md V1 §6).
 */

export const HEVY_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_TOKEN_URL = "https://hevy.com/api/token";
export const HEVY_API_BASE =
  process.env.HEVY_API_BASE ?? "https://api.hevyapp.com/v1";

/** The only scope the MVP requests (covers reads + create/edit workouts + image upload). */
export const HEVY_SCOPE = "modify-workout";

export function getClientId(): string {
  const id = process.env.HEVY_CLIENT_ID;
  if (!id) throw new Error("HEVY_CLIENT_ID is not set");
  return id;
}

export function getClientSecret(): string {
  const secret = process.env.HEVY_CLIENT_SECRET;
  if (!secret) throw new Error("HEVY_CLIENT_SECRET is not set");
  return secret;
}

export function getRedirectUri(): string {
  const uri = process.env.HEVY_REDIRECT_URI;
  if (!uri) throw new Error("HEVY_REDIRECT_URI is not set");
  return uri;
}

export const PRODUCT_NAME = "Badgevity";
