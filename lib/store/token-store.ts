import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { StoredTokens } from "../hevy/types";

// NOTE: `next/headers` and `@vercel/blob` are imported lazily inside the
// stores that need them — top-level imports would break non-Next runtimes
// (the sync smoke test compiles this module to plain CJS and runs it under
// bare node).

/**
 * Token storage adapter layer.
 *
 * Implementations:
 * - FileTokenStore — local dev (single instance, .data/tokens.json).
 * - CookieTokenStore — LEGACY serverless mode: the record lives in an
 *   httpOnly cookie. Superseded in production by the blob mode below;
 *   kept as the migration source and the emergency fallback.
 * - BlobTokenStore — server-side persistent store (Vercel Blob, private).
 *   The record is one small sealed JSON per user; writes are
 *   compare-and-swap on the blob ETag so a refresh rotation can never be
 *   silently clobbered by a concurrent writer on another instance.
 * - MigratingTokenStore — production composition: blob primary, cookie
 *   legacy. Reads fall through to the cookie record once and migrate it
 *   into the blob store; deletes write a tombstone in the blob store so a
 *   stale cookie copy can never resurrect a deleted connection.
 * - MemoryTokenStore — tests.
 *
 * Refresh-token rotation contract (Hevy refresh tokens are single-use):
 * callers must persist the NEW refresh token returned by a refresh BEFORE
 * using the new access token anywhere — see lib/hevy/oauth.ts.
 *
 * `persistsInline` tells callers whether save() durably persists from ANY
 * server context. Cookie mode fails that test: an RSC render cannot set
 * cookies, so a rotation performed mid-render is lost (the failure behind
 * 交付说明 §10.17). Server-side stores persist inline — their writes are
 * plain HTTPS calls that work during renders too.
 */
export interface TokenStore {
  readonly persistsInline?: boolean;
  get(userKey: string): Promise<StoredTokens | null>;
  save(userKey: string, tokens: StoredTokens): Promise<void>;
  delete(userKey: string): Promise<void>;
}

type TokenFile = Record<string, StoredTokens>;

// --- Sealing (AES-256-GCM) ---------------------------------------------------
// Shared by the cookie store (the whole record travels in the cookie) and
// the blob/session stores (records are encrypted at rest even though the
// store itself is private). Key: sha256 of TOKEN_SEAL_SECRET, falling back
// to HEVY_CLIENT_SECRET. There is deliberately NO hardcoded fallback:
// sealing real tokens with a source-public key would be worse than an
// error, so a missing secret fails loudly (dev included — set
// TOKEN_SEAL_SECRET in .env.local).

export function sealKey(): Buffer {
  const material =
    process.env.TOKEN_SEAL_SECRET ?? process.env.HEVY_CLIENT_SECRET;
  if (!material) {
    throw new Error(
      "TOKEN_SEAL_SECRET (or HEVY_CLIENT_SECRET) must be set to seal tokens",
    );
  }
  return createHash("sha256").update(material).digest();
}

export function sealText(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString("base64url")).join(".");
}

export function unsealText(value: string): string | null {
  try {
    const [iv, tag, ct] = value.split(".").map((p) => Buffer.from(p, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", sealKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** URL-safe key for per-user records (never store raw usernames as paths). */
export function userRecordKey(userKey: string): string {
  return createHash("sha256").update(userKey).digest("hex");
}

// --- File store (local dev) --------------------------------------------------

class FileTokenStore implements TokenStore {
  readonly persistsInline = true;
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath?: string) {
    this.filePath =
      filePath ??
      process.env.TOKEN_STORE_PATH ??
      path.join(process.cwd(), ".data", "tokens.json");
  }

  private async readAll(): Promise<TokenFile> {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(raw) as TokenFile;
    } catch {
      return {};
    }
  }

  private async writeAll(data: TokenFile): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  async get(userKey: string): Promise<StoredTokens | null> {
    const all = await this.readAll();
    return all[userKey] ?? null;
  }

  async save(userKey: string, tokens: StoredTokens): Promise<void> {
    // Serialize writes so a refresh rotation can never be lost to a race.
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      all[userKey] = tokens;
      await this.writeAll(all);
    });
    await this.writeChain;
  }

  async delete(userKey: string): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      delete all[userKey];
      await this.writeAll(all);
    });
    await this.writeChain;
  }
}

// --- Cookie store (legacy) -----------------------------------------------------

export const TOKEN_COOKIE = "badgevity_tokens";

class CookieTokenStore implements TokenStore {
  readonly persistsInline = false;
  /** Last-known values for this process (read-through + write-failure fallback). */
  private memory = new Map<string, StoredTokens>();

  private async readAll(): Promise<TokenFile> {
    try {
      const { cookies } = await import("next/headers");
      const raw = (await cookies()).get(TOKEN_COOKIE)?.value;
      if (!raw) return {};
      const plain = unsealText(raw);
      return plain ? (JSON.parse(plain) as TokenFile) : {};
    } catch {
      return {};
    }
  }

  private async writeAll(data: TokenFile): Promise<void> {
    try {
      const { cookies } = await import("next/headers");
      (await cookies()).set(TOKEN_COOKIE, sealText(JSON.stringify(data)), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 30,
      });
    } catch {
      // Read-only context (RSC render): the write is dropped; values remain
      // available process-locally via this.memory for the current request.
    }
  }

  async get(userKey: string): Promise<StoredTokens | null> {
    const all = await this.readAll();
    return all[userKey] ?? this.memory.get(userKey) ?? null;
  }

  async save(userKey: string, tokens: StoredTokens): Promise<void> {
    this.memory.set(userKey, tokens);
    const all = await this.readAll();
    all[userKey] = tokens;
    await this.writeAll(all);
  }

  async delete(userKey: string): Promise<void> {
    this.memory.delete(userKey);
    const all = await this.readAll();
    delete all[userKey];
    await this.writeAll(all);
  }
}

// --- Blob store (server-side, production) --------------------------------------

/**
 * Minimal structural view of the @vercel/blob SDK used here — injectable
 * so the store logic (CAS retries, tombstones, sealing) is testable
 * against an in-memory fake without network or credentials.
 * `get` must bypass CDN cache (useCache: false → origin read) so a
 * rotation written by another instance is visible immediately.
 */
export interface BlobClient {
  get(
    pathname: string,
  ): Promise<{ statusCode: number; stream: ReadableStream<Uint8Array> | null; etag?: string } | null>;
  put(
    pathname: string,
    body: string,
    opts?: { ifMatch?: string },
  ): Promise<{ etag: string }>;
  del(pathname: string): Promise<void>;
}

/** Default BlobClient backed by the real @vercel/blob SDK (stateless). */
export function createBlobClient(): BlobClient {
  return {
    async get(pathname) {
      const { get } = await import("@vercel/blob");
      const res = await get(pathname, { access: "private", useCache: false });
      if (!res) return null;
      return {
        statusCode: res.statusCode,
        stream: res.statusCode === 200 ? res.stream : null,
        etag: res.blob.etag,
      };
    },
    async put(pathname, body, opts) {
      const { put } = await import("@vercel/blob");
      const res = await put(pathname, body, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
        cacheControlMaxAge: 60,
        ifMatch: opts?.ifMatch,
      });
      return { etag: res.etag };
    },
    async del(pathname) {
      const { del } = await import("@vercel/blob");
      await del(pathname);
    },
  };
}

interface TokenRecord {
  v: 1;
  /** Monotonic per-user write counter (diagnostics + ordering). */
  generation: number;
  /** Tombstone: the connection was deliberately deleted. */
  deleted?: boolean;
  tokens?: StoredTokens;
}

export type TokenEntry =
  | { kind: "tokens"; tokens: StoredTokens; generation: number; etag?: string }
  | { kind: "deleted"; generation: number; etag?: string }
  | { kind: "absent" };

function isPreconditionFailed(err: unknown): boolean {
  return err instanceof Error && err.name === "BlobPreconditionFailedError";
}

async function streamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  return await new Response(stream).text();
}

export class BlobTokenStore implements TokenStore {
  readonly persistsInline = true;
  private client: BlobClient;

  constructor(client?: BlobClient) {
    this.client = client ?? createBlobClient();
  }

  private pathname(userKey: string): string {
    return `tokens/v1/${userRecordKey(userKey)}.json`;
  }

  /** Read the raw record, distinguishing live / tombstoned / never-written. */
  async getEntry(userKey: string): Promise<TokenEntry> {
    const res = await this.client.get(this.pathname(userKey));
    if (!res || res.statusCode !== 200 || !res.stream) return { kind: "absent" };
    const plain = unsealText(await streamToText(res.stream));
    if (!plain) {
      // Unsealable record (seal-key rotation or corruption): behave as
      // absent so the caller falls back / reconnects instead of crashing.
      console.error("Token record could not be unsealed; treating as absent");
      return { kind: "absent" };
    }
    const record = JSON.parse(plain) as TokenRecord;
    if (record.deleted || !record.tokens) {
      return { kind: "deleted", generation: record.generation ?? 0, etag: res.etag };
    }
    return {
      kind: "tokens",
      tokens: record.tokens,
      generation: record.generation ?? 0,
      etag: res.etag,
    };
  }

  async get(userKey: string): Promise<StoredTokens | null> {
    const entry = await this.getEntry(userKey);
    return entry.kind === "tokens" ? entry.tokens : null;
  }

  /**
   * Compare-and-swap write: the new record is only written if the blob
   * still carries the ETag we read. On conflict (a concurrent writer —
   * e.g. another instance rotating the same user's tokens) re-read and
   * retry with the fresh generation instead of clobbering their write.
   */
  private async writeRecord(
    userKey: string,
    build: (generation: number) => TokenRecord,
  ): Promise<void> {
    const pathname = this.pathname(userKey);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const entry = await this.getEntry(userKey);
      const generation = (entry.kind === "absent" ? 0 : entry.generation) + 1;
      const etag = entry.kind === "absent" ? undefined : entry.etag;
      try {
        await this.client.put(
          pathname,
          sealText(JSON.stringify(build(generation))),
          etag ? { ifMatch: etag } : undefined,
        );
        return;
      } catch (err) {
        if (isPreconditionFailed(err)) {
          lastErr = err;
          continue;
        }
        throw err;
      }
    }
    throw lastErr instanceof Error
      ? lastErr
      : new Error("Token record write kept losing CAS races");
  }

  async save(userKey: string, tokens: StoredTokens): Promise<void> {
    await this.writeRecord(userKey, (generation) => ({
      v: 1,
      generation,
      tokens,
    }));
  }

  async delete(userKey: string): Promise<void> {
    // Tombstone, not a hard delete: the migrating composite reads it as
    // "deliberately disconnected" and will not resurrect the legacy
    // cookie copy. A later reconnect simply overwrites it via save().
    await this.writeRecord(userKey, (generation) => ({
      v: 1,
      generation,
      deleted: true,
    }));
  }
}

// --- Migrating composite (blob primary + cookie legacy) ------------------------

/**
 * Production token store. The blob record is the single source of truth
 * shared by every instance and every device of the user; the legacy
 * cookie record is only a migration source and an emergency fallback:
 *
 * - get: blob first. A tombstone means the connection was deleted —
 *   return null WITHOUT consulting the cookie. Only when the blob has
 *   never heard of this user do we look at the cookie, and a hit there
 *   is migrated into the blob store on the spot (blob writes work from
 *   any server context, including RSC renders, so migration needs no
 *   special route).
 * - save: blob only (F1, 2026-12-26, option A). No cookie copy is
 *   written any more, so the browser only ever holds the opaque
 *   session id — the behaviour the privacy page (§2) and the
 *   integration-review materials already describe. The cookie record
 *   survives purely as a read fallback for pre-migration records:
 *   get still consults it (and migrates a hit into the blob), and
 *   delete still clears it.
 * - delete: tombstone in blob + cookie delete.
 */
export class MigratingTokenStore implements TokenStore {
  readonly persistsInline = true;
  private primary: BlobTokenStore;
  private legacy: TokenStore;

  constructor(primary?: BlobTokenStore, legacy?: TokenStore) {
    this.primary = primary ?? new BlobTokenStore();
    this.legacy = legacy ?? new CookieTokenStore();
  }

  async get(userKey: string): Promise<StoredTokens | null> {
    let entry: TokenEntry | null = null;
    try {
      entry = await this.primary.getEntry(userKey);
    } catch (err) {
      console.error("Blob token read failed; falling back to cookie record", err);
    }
    if (entry?.kind === "tokens") return entry.tokens;
    if (entry?.kind === "deleted") return null;
    // Absent (never migrated) or blob unreadable: try the legacy cookie.
    const legacyTokens = await this.legacy.get(userKey);
    if (legacyTokens && entry?.kind === "absent") {
      try {
        await this.primary.save(userKey, legacyTokens);
      } catch (err) {
        console.error("Token migration to blob store failed", err);
      }
    }
    return legacyTokens;
  }

  async save(userKey: string, tokens: StoredTokens): Promise<void> {
    // Blob only (F1, option A): no cookie copy is written, so a blob
    // outage surfaces as a failed save in the logs instead of silently
    // degrading to a browser-side token record.
    try {
      await this.primary.save(userKey, tokens);
    } catch (err) {
      console.error("Blob token save failed", err);
    }
  }

  async delete(userKey: string): Promise<void> {
    try {
      await this.primary.delete(userKey);
    } catch (err) {
      console.error("Blob token delete (tombstone) failed", err);
    }
    try {
      await this.legacy.delete(userKey);
    } catch (err) {
      console.error("Legacy cookie token delete failed", err);
    }
  }
}

/** In-memory fallback (tests, ephemeral environments). */
class MemoryTokenStore implements TokenStore {
  readonly persistsInline = true;
  private map = new Map<string, StoredTokens>();
  async get(userKey: string) {
    return this.map.get(userKey) ?? null;
  }
  async save(userKey: string, tokens: StoredTokens) {
    this.map.set(userKey, tokens);
  }
  async delete(userKey: string) {
    this.map.delete(userKey);
  }
}

let store: TokenStore | null = null;

export function getTokenStore(): TokenStore {
  if (!store) {
    const mode = process.env.TOKEN_STORE;
    if (mode === "memory") {
      store = new MemoryTokenStore();
    } else if (mode === "blob" && process.env.BLOB_READ_WRITE_TOKEN) {
      store = new MigratingTokenStore();
    } else if (mode === "blob") {
      // Misconfigured blob mode must not take the site down: degrade to
      // the legacy cookie store and say so in the logs.
      console.error(
        "TOKEN_STORE=blob but BLOB_READ_WRITE_TOKEN is not set; using cookie store",
      );
      store = new CookieTokenStore();
    } else if (process.env.VERCEL || mode === "cookie") {
      store = new CookieTokenStore();
    } else {
      store = new FileTokenStore();
    }
  }
  return store;
}

/**
 * Whether the active store durably persists writes from any server
 * context (route handlers AND RSC renders). Only the legacy cookie store
 * fails this — callers use it to decide if an inline refresh is safe or
 * whether the /api/refresh bounce is required (see lib/data.ts).
 */
export function tokenStorePersistsInline(): boolean {
  return getTokenStore().persistsInline !== false;
}
