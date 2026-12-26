import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  createBlobClient,
  sealText,
  unsealText,
  type BlobClient,
} from "./token-store";

// NOTE: `@vercel/blob` is imported lazily (see token-store.ts header).

/**
 * Session records: the browser cookie carries only an opaque session id;
 * the mapping sid → userKey lives server-side, next to the tokens. That
 * is what makes a connection survive across devices and lets disconnect
 * sign a user out everywhere at once.
 *
 * Backends mirror the token store selection:
 * - TOKEN_STORE=blob → BlobSessionStore (production)
 * - TOKEN_STORE=memory → MemorySessionStore (tests)
 * - TOKEN_STORE=cookie → NO session store: the legacy direct mode, where
 *   the cookie value IS the user key (lib/session.ts handles that case).
 * - otherwise (local dev) → FileSessionStore (.data/sessions.json)
 */
export interface SessionStore {
  resolve(sessionId: string): Promise<string | null>;
  create(userKey: string): Promise<string>;
  destroy(sessionId: string): Promise<void>;
}

interface SessionRecord {
  v: 1;
  userKey: string;
  createdAt: string;
}

function newSessionId(): string {
  return randomBytes(32).toString("base64url");
}

// --- Blob sessions -------------------------------------------------------------

export class BlobSessionStore implements SessionStore {
  private client: BlobClient;

  constructor(client?: BlobClient) {
    this.client = client ?? createBlobClient();
  }

  private async blob(): Promise<BlobClient> {
    return this.client;
  }

  private pathname(sessionId: string): string {
    return `sessions/v1/${sessionId}.json`;
  }

  async resolve(sessionId: string): Promise<string | null> {
    const client = await this.blob();
    const res = await client.get(this.pathname(sessionId));
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    const plain = unsealText(await new Response(res.stream).text());
    if (!plain) return null;
    try {
      return (JSON.parse(plain) as SessionRecord).userKey ?? null;
    } catch {
      return null;
    }
  }

  async create(userKey: string): Promise<string> {
    const client = await this.blob();
    const sessionId = newSessionId();
    const record: SessionRecord = {
      v: 1,
      userKey,
      createdAt: new Date().toISOString(),
    };
    await client.put(this.pathname(sessionId), sealText(JSON.stringify(record)));
    return sessionId;
  }

  async destroy(sessionId: string): Promise<void> {
    const client = await this.blob();
    await client.del(this.pathname(sessionId));
  }
}

// --- File sessions (local dev) ---------------------------------------------------

type SessionFile = Record<string, SessionRecord>;

class FileSessionStore implements SessionStore {
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath?: string) {
    this.filePath =
      filePath ??
      process.env.SESSION_STORE_PATH ??
      path.join(process.cwd(), ".data", "sessions.json");
  }

  private async readAll(): Promise<SessionFile> {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(raw) as SessionFile;
    } catch {
      return {};
    }
  }

  private async writeAll(data: SessionFile): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  async resolve(sessionId: string): Promise<string | null> {
    const all = await this.readAll();
    return all[sessionId]?.userKey ?? null;
  }

  async create(userKey: string): Promise<string> {
    const sessionId = newSessionId();
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      all[sessionId] = {
        v: 1,
        userKey,
        createdAt: new Date().toISOString(),
      };
      await this.writeAll(all);
    });
    await this.writeChain;
    return sessionId;
  }

  async destroy(sessionId: string): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const all = await this.readAll();
      delete all[sessionId];
      await this.writeAll(all);
    });
    await this.writeChain;
  }
}

// --- Memory sessions (tests) -------------------------------------------------------

class MemorySessionStore implements SessionStore {
  private map = new Map<string, string>();
  async resolve(sessionId: string) {
    return this.map.get(sessionId) ?? null;
  }
  async create(userKey: string) {
    const sessionId = newSessionId();
    this.map.set(sessionId, userKey);
    return sessionId;
  }
  async destroy(sessionId: string) {
    this.map.delete(sessionId);
  }
}

let sessionStore: SessionStore | null | undefined = undefined;

/**
 * The active session store, or null in legacy direct mode
 * (TOKEN_STORE=cookie), where no server-side session records exist and
 * the cookie value itself is the user key.
 */
export function getSessionStore(): SessionStore | null {
  if (sessionStore === undefined) {
    const mode = process.env.TOKEN_STORE;
    sessionStore =
      mode === "cookie"
        ? null
        : mode === "memory"
          ? new MemorySessionStore()
          : mode === "blob"
            ? process.env.BLOB_READ_WRITE_TOKEN
              ? new BlobSessionStore()
              : null
            : process.env.VERCEL
              ? null
              : new FileSessionStore();
  }
  return sessionStore;
}
