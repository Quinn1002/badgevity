/**
 * Smoke test for the server-side token/session stores and the refresh
 * self-heal (lib/store/token-store.ts, lib/store/session-store.ts,
 * lib/hevy/oauth.ts) — fake blob backend + fake Hevy token endpoint,
 * no network, no real account.
 *
 * Run:  node --experimental-transform-types scripts/smoke-tokens.ts
 *
 * Scenarios:
 *  A. BlobTokenStore save/get roundtrip, generation increments.
 *  B. Concurrent saves from two store instances (CAS retries): no throw,
 *     no lost write, generation reflects both writes.
 *  C. Tombstone: delete() blocks the legacy cookie copy from resurrecting
 *     the connection through the migrating composite; save() revives.
 *  D. Migration: a cookie-only record is migrated into the blob store on
 *     first composite read.
 *  E. Refresh self-heal: our POST loses the rotation race (another
 *     instance rotated first) → invalid_grant → re-read adopts the
 *     winner's pair, no second POST.
 *  F. Self-heal under stale reads: the first re-read still shows the old
 *     pair (write-visibility lag), the second shows the new pair.
 *  G. Truly dead pair: invalid_grant + store unchanged → TokenEndpointError.
 *  H. Normal refresh persists the new pair before returning; concurrent
 *     in-process refreshes share one POST.
 *  I. refreshTokensIfStale: fresh pair → no POST; stale pair → refresh.
 *  J. BlobSessionStore create/resolve/destroy.
 */
process.env.TOKEN_STORE = "blob";
process.env.BLOB_READ_WRITE_TOKEN = "test-token";
process.env.HEVY_CLIENT_ID = "test-client";
process.env.HEVY_CLIENT_SECRET = "test-secret";
process.env.TOKEN_SEAL_SECRET = "test-seal";

import assert from "node:assert";
import {
  BlobTokenStore,
  MigratingTokenStore,
  type BlobClient,
  type TokenStore,
} from "../lib/store/token-store";
import { BlobSessionStore } from "../lib/store/session-store";
import {
  TokenEndpointError,
  refreshTokens,
  refreshTokensIfStale,
} from "../lib/hevy/oauth";
import type { StoredTokens } from "../lib/hevy/types";

// --- Fake blob backend --------------------------------------------------------

class FakeBlobBackend {
  private map = new Map<string, { body: string; etag: string }>();
  private etagCounter = 0;

  client(): BlobClient {
    return {
      get: async (pathname) => {
        const hit = this.map.get(pathname);
        if (!hit) return null;
        return {
          statusCode: 200,
          stream: new Blob([hit.body]).stream() as ReadableStream<Uint8Array>,
          etag: hit.etag,
        };
      },
      put: async (pathname, body, opts) => {
        const current = this.map.get(pathname);
        if (opts?.ifMatch && current && current.etag !== opts.ifMatch) {
          const err = new Error("precondition failed");
          err.name = "BlobPreconditionFailedError";
          throw err;
        }
        const etag = `etag-${++this.etagCounter}`;
        this.map.set(pathname, { body, etag });
        return { etag };
      },
      del: async (pathname) => {
        this.map.delete(pathname);
      },
    };
  }
}

function makePair(refreshToken: string, expiresInMs: number): StoredTokens {
  const now = new Date().toISOString();
  return {
    accessToken: `access-for-${refreshToken}`,
    refreshToken,
    expiresAt: Date.now() + expiresInMs,
    username: "smoke-user",
    connectedAt: now,
    updatedAt: now,
  };
}

const HOUR = 3600_000;
let passed = 0;
function ok(name: string) {
  passed++;
  console.log(`  ✓ ${name}`);
}

async function main() {
  // A. Roundtrip + generation
  {
    const backend = new FakeBlobBackend();
    const store = new BlobTokenStore(backend.client());
    await store.save("alice", makePair("R1", HOUR));
    const got = await store.get("alice");
    assert.equal(got?.refreshToken, "R1");
    const entry = await store.getEntry("alice");
    assert.equal(entry.kind, "tokens");
    assert.equal(entry.kind === "tokens" ? entry.generation : 0, 1);
    await store.save("alice", makePair("R2", HOUR));
    const entry2 = await store.getEntry("alice");
    assert.equal(entry2.kind === "tokens" ? entry2.generation : 0, 2);
    ok("A blob roundtrip + generation increments");
  }

  // B. Concurrent saves, two instances, one backend
  {
    const backend = new FakeBlobBackend();
    const a = new BlobTokenStore(backend.client());
    const b = new BlobTokenStore(backend.client());
    await a.save("bob", makePair("R1", HOUR));
    await Promise.all([
      a.save("bob", makePair("R2a", HOUR)),
      b.save("bob", makePair("R2b", HOUR)),
      a.save("bob", makePair("R2c", HOUR)),
    ]);
    const entry = await a.getEntry("bob");
    assert.equal(entry.kind, "tokens");
    assert.equal(entry.kind === "tokens" ? entry.generation : 0, 4);
    ok("B concurrent CAS saves: no clobber, generation=4");
  }

  // C + D. Migration and tombstone via the composite (legacy store is a
  // structural double; production injects CookieTokenStore).
  {
    const backend = new FakeBlobBackend();
    const primary = new BlobTokenStore(backend.client());
    const legacyData = new Map<string, StoredTokens>();
    const legacy: TokenStore & { map: Map<string, StoredTokens> } = {
      map: legacyData,
      async get(k) { return legacyData.get(k) ?? null; },
      async save(k, t) { legacyData.set(k, t); },
      async delete(k) { legacyData.delete(k); },
    };
    const composite = new MigratingTokenStore(primary, legacy);

    // D: cookie-only record migrates on first read.
    legacyData.set("carol", makePair("R-legacy", HOUR));
    const migrated = await composite.get("carol");
    assert.equal(migrated?.refreshToken, "R-legacy");
    const entry = await primary.getEntry("carol");
    assert.equal(entry.kind, "tokens");
    ok("D legacy cookie record migrated into blob on first read");

    // C: tombstone blocks resurrection from the legacy copy.
    await primary.delete("carol"); // disconnect happened elsewhere
    assert.equal(legacyData.has("carol"), true); // stale copy still exists
    const afterDelete = await composite.get("carol");
    assert.equal(afterDelete, null);
    ok("C tombstone blocks legacy resurrection");

    // C2: a fresh save (reconnect) overwrites the tombstone.
    await composite.save("carol", makePair("R-new", HOUR));
    assert.equal((await composite.get("carol"))?.refreshToken, "R-new");
    ok("C2 save after tombstone revives the record");
  }

  // --- Refresh scenarios (fetch stubbed) --------------------------------------
  const realFetch = globalThis.fetch;
  let postCount = 0;
  let postHandler: (refreshToken: string) => Promise<Response>;
  globalThis.fetch = (async (_url: unknown, init?: { body?: URLSearchParams }) => {
    postCount++;
    const rt = init?.body?.get("refresh_token") ?? "";
    return postHandler(rt);
  }) as typeof fetch;

  const jsonResponse = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  try {
    // E. Rotation race lost → heal by adopting the winner's pair.
    {
      postCount = 0;
      const backend = new FakeBlobBackend();
      const store = new BlobTokenStore(backend.client());
      await store.save("erin", makePair("R1", -1000)); // access expired
      postHandler = async (rt) => {
        assert.equal(rt, "R1");
        // The "other instance" rotates first and persists its pair.
        await store.save("erin", makePair("R2", HOUR));
        return jsonResponse(400, { error: "invalid_grant" });
      };
      const healed = await refreshTokens("erin", store);
      assert.equal(healed.refreshToken, "R2");
      assert.equal(postCount, 1);
      ok("E invalid_grant race → healed from store, single POST");
    }

    // F. Heal under stale re-reads.
    {
      postCount = 0;
      const backend = new FakeBlobBackend();
      const inner = new BlobTokenStore(backend.client());
      await inner.save("frank", makePair("R1", -1000));
      let staleReads = 0;
      const store: TokenStore = {
        persistsInline: true,
        async get(k) {
          // After the race, the first get still serves the pre-rotation
          // pair (visibility lag); later gets see the truth.
          if (staleReads > 0) {
            staleReads--;
            return makePair("R1", -1000);
          }
          return inner.get(k);
        },
        save: (k, t) => inner.save(k, t),
        delete: (k) => inner.delete(k),
      };
      postHandler = async () => {
        await inner.save("frank", makePair("R2", HOUR));
        staleReads = 1;
        return jsonResponse(400, { error: "invalid_grant" });
      };
      const healed = await refreshTokens("frank", store);
      assert.equal(healed.refreshToken, "R2");
      ok("F heal survives one stale re-read");
    }

    // G. Truly dead.
    {
      postCount = 0;
      const backend = new FakeBlobBackend();
      const store = new BlobTokenStore(backend.client());
      await store.save("gina", makePair("R1", -1000));
      postHandler = async () => jsonResponse(400, { error: "invalid_grant" });
      await assert.rejects(
        refreshTokens("gina", store),
        (err: unknown) => err instanceof TokenEndpointError && err.isInvalidGrant,
      );
      ok("G truly dead pair → TokenEndpointError(invalid_grant)");
    }

    // H. Normal refresh + in-process concurrency shares one POST.
    {
      postCount = 0;
      const backend = new FakeBlobBackend();
      const store = new BlobTokenStore(backend.client());
      await store.save("hank", makePair("R1", -1000));
      postHandler = async (rt) => {
        assert.equal(rt, "R1");
        await new Promise((r) => setTimeout(r, 30));
        return jsonResponse(200, {
          access_token: "access-for-R2",
          refresh_token: "R2",
          expires_in: 3600,
          user: { username: "hank" },
        });
      };
      const [r1, r2] = await Promise.all([
        refreshTokens("hank", store),
        refreshTokens("hank", store),
      ]);
      assert.equal(r1.refreshToken, "R2");
      assert.equal(r2.refreshToken, "R2");
      assert.equal(postCount, 1);
      assert.equal((await store.get("hank"))?.refreshToken, "R2");
      ok("H normal refresh persists first; concurrent calls share one POST");
    }

    // I. refreshTokensIfStale.
    {
      postCount = 0;
      const backend = new FakeBlobBackend();
      const store = new BlobTokenStore(backend.client());
      await store.save("ivan", makePair("R1", HOUR));
      postHandler = async () =>
        jsonResponse(200, {
          access_token: "access-for-R2",
          refresh_token: "R2",
          expires_in: 3600,
        });
      const fresh = await refreshTokensIfStale("ivan", 600_000, store);
      assert.equal(fresh?.refreshToken, "R1");
      assert.equal(postCount, 0);
      const stale = await refreshTokensIfStale("ivan", 2 * HOUR, store);
      assert.equal(stale?.refreshToken, "R2");
      assert.equal(postCount, 1);
      ok("I refreshTokensIfStale honours the margin");
    }
  } finally {
    globalThis.fetch = realFetch;
  }

  // J. Sessions.
  {
    const backend = new FakeBlobBackend();
    const sessions = new BlobSessionStore(backend.client());
    const sid = await sessions.create("judy");
    assert.equal(await sessions.resolve(sid), "judy");
    assert.equal(await sessions.resolve("nonexistent"), null);
    await sessions.destroy(sid);
    assert.equal(await sessions.resolve(sid), null);
    ok("J blob session create/resolve/destroy");
  }

  // K. F1 (option A, 2026-12-26): save never writes a cookie copy.
  // During a blob outage a save persists nothing (and must not throw);
  // a record that already lives only in the legacy cookie stays
  // readable through the read fallback, and delete still clears it.
  {
    const down: BlobClient = {
      async get() {
        throw new Error("blob down");
      },
      async put() {
        throw new Error("blob down");
      },
      async del() {
        throw new Error("blob down");
      },
    };
    const legacyData = new Map<string, StoredTokens>();
    const legacy: TokenStore = {
      async get(k) { return legacyData.get(k) ?? null; },
      async save(k, t) { legacyData.set(k, t); },
      async delete(k) { legacyData.delete(k); },
    };
    const store = new MigratingTokenStore(new BlobTokenStore(down), legacy);
    const pair = makePair("RK", HOUR);
    await store.save("kate", pair); // must not throw
    assert.equal(legacyData.has("kate"), false); // no cookie copy written
    assert.equal(await store.get("kate"), null); // nothing persisted
    legacyData.set("kate", pair); // pre-existing cookie-only record
    const got = await store.get("kate");
    assert.equal(got?.refreshToken, "RK"); // read fallback intact
    await store.delete("kate"); // must not throw either
    assert.equal(await store.get("kate"), null);
    ok("K save writes no cookie copy; legacy read fallback intact");
  }

  console.log(`\nAll ${passed} token/session smoke scenarios passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
