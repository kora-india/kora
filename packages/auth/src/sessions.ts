import crypto from "crypto";
import { Redis } from "@upstash/redis";

/**
 * Every signed-in session, kept in Redis, so a session can be ended from the
 * server: signing out, changing a password, deactivating a login or
 * suspending a school ends it at once, even if someone copied the cookie.
 *
 * The cookie still holds the signed token (NextAuth's JWT); the token carries
 * a session id, and the session is valid only while Redis has its record.
 *
 * Without Upstash, sessions aren't tracked (in tests they live in memory) and
 * sign-in falls back to the periodic database check, as before.
 */

/** How long a session lasts without use; matches the cookie's maxAge. */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
/** "Last active" and the expiry move forward at most this often. */
const TOUCH_EVERY_MS = 5 * 60 * 1000;
/** A check is remembered by this server this long, as one page load calls it several times. */
const CHECK_CACHE_MS = 5 * 1000;

export interface SessionRecord {
  sid: string;
  userId: string;
  schoolId: string | null;
  role: string;
  /** "password" or "google". */
  method: string;
  /** "Chrome on Windows". */
  device: string;
  createdAt: number;
  lastSeenAt: number;
}

const sessionKey = (sid: string) => `auth:session:${sid}`;
/** In memory only: a session that was ended here, so "missing" means ended. */
const endedKey = (sid: string) => `auth:ended:${sid}`;
const userKey = (userId: string) => `auth:user-sessions:${userId}`;

// --- Storage -----------------------------------------------------------------

interface Store {
  /**
   * Redis is shared by every server, so a session it doesn't have is over.
   * Memory isn't (in development the middleware and the pages can each have
   * their own), so there a missing session is only "unknown".
   */
  shared: boolean;
  get(key: string): Promise<SessionRecord | null>;
  set(key: string, value: SessionRecord, ttlSeconds: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  addToSet(key: string, member: string, ttlSeconds: number): Promise<void>;
  removeFromSet(key: string, ...members: string[]): Promise<void>;
  members(key: string): Promise<string[]>;
}

function upstashStore(): Store | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (
    !url ||
    !token ||
    url.includes("fake.upstash.io") ||
    token.includes("fake_token")
  ) {
    return null;
  }
  const redis = new Redis({ url, token });
  return {
    shared: true,
    get: (key) => redis.get<SessionRecord>(key),
    set: async (key, value, ttl) => {
      await redis.set(key, value, { ex: ttl });
    },
    del: async (...keys) => {
      if (keys.length) await redis.del(...keys);
    },
    addToSet: async (key, member, ttl) => {
      await redis.sadd(key, member);
      await redis.expire(key, ttl);
    },
    removeFromSet: async (key, ...members) => {
      if (members.length)
        await redis.srem(key, ...(members as [string, ...string[]]));
    },
    members: (key) => redis.smembers(key),
  };
}

const memory = globalThis as typeof globalThis & {
  __koraSessions?: Map<string, { value: unknown; expiresAt: number }>;
};

function memoryStore(): Store {
  const map = (memory.__koraSessions ??= new Map());
  const read = (key: string) => {
    const entry = map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      map.delete(key);
      return null;
    }
    return entry.value;
  };
  return {
    shared: false,
    get: async (key) => (read(key) as SessionRecord) ?? null,
    set: async (key, value, ttl) => {
      map.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
    },
    del: async (...keys) => {
      for (const k of keys) map.delete(k);
    },
    addToSet: async (key, member, ttl) => {
      const set = new Set((read(key) as string[]) ?? []);
      set.add(member);
      map.set(key, { value: [...set], expiresAt: Date.now() + ttl * 1000 });
    },
    removeFromSet: async (key, ...members) => {
      const entry = map.get(key);
      if (!entry) return;
      entry.value = (entry.value as string[]).filter(
        (m) => !members.includes(m),
      );
    },
    members: async (key) => (read(key) as string[]) ?? [],
  };
}

let cached: Store | null | undefined;
/**
 * Upstash when it's set; memory in tests; otherwise none. Not memory in
 * development: there the middleware and the pages can each have their own,
 * and two views of one session disagree.
 */
function store(): Store | null {
  if (cached !== undefined) return cached;
  cached =
    upstashStore() ?? (process.env.NODE_ENV === "test" ? memoryStore() : null);
  if (cached === null && process.env.NODE_ENV === "production") {
    console.warn(
      "Session tracking is off: set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN so signing out and deactivating a login end sessions at once.",
    );
  }
  return cached;
}

/** For tests: forget the chosen store and every remembered check. */
export function resetSessionStoreForTests() {
  cached = undefined;
  recentChecks.clear();
  memory.__koraSessions?.clear();
}

// --- Sessions ----------------------------------------------------------------------

/** "Chrome on Windows", "Safari on iPhone", from a browser's user agent. */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "A browser";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  return os ? `${browser} on ${os}` : browser;
}

/**
 * Records a new session and returns its id, or null when sessions aren't
 * tracked here or Redis can't be reached (sign-in still works, on the older
 * database check).
 */
export async function createSession(
  user: { id: string; schoolId: string | null; role: string },
  { method, userAgent }: { method: string; userAgent?: string | null },
): Promise<string | null> {
  const s = store();
  if (!s) return null;
  // The prefix keeps Upstash from reading an id that happens to look like
  // JSON (all digits) back as a number.
  const sid = `s_${crypto.randomBytes(24).toString("base64url")}`;
  const now = Date.now();
  const record: SessionRecord = {
    sid,
    userId: user.id,
    schoolId: user.schoolId,
    role: user.role,
    method,
    device: describeDevice(userAgent),
    createdAt: now,
    lastSeenAt: now,
  };
  try {
    await s.set(sessionKey(sid), record, SESSION_TTL_SECONDS);
    await s.addToSet(userKey(user.id), sid, SESSION_TTL_SECONDS);
    recentChecks.set(sid, { result: "valid", at: now });
    return sid;
  } catch (e) {
    console.error("Couldn't record the session", String(e));
    return null;
  }
}

export type SessionCheck = "valid" | "ended" | "unknown";

async function markEnded(s: Store, sid: string) {
  await s.set(endedKey(sid), { sid } as SessionRecord, SESSION_TTL_SECONDS);
}

const recentChecks = new Map<string, { result: SessionCheck; at: number }>();

/**
 * Whether a session is still on: "ended" once it's been signed out, revoked
 * or has expired; "unknown" when Redis can't be asked, so the caller can fall
 * back to the database check instead of signing everyone out.
 *
 * Answers are kept for a few seconds in this instance. `fresh` asks Redis
 * anyway, for decisions a stale "valid" would get wrong.
 */
export async function checkSession(
  sid: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<SessionCheck> {
  const s = store();
  if (!s) return "unknown";
  const now = Date.now();
  const recent = recentChecks.get(sid);
  if (!fresh && recent && now - recent.at < CHECK_CACHE_MS) {
    return recent.result;
  }

  try {
    const record = await s.get(sessionKey(sid));
    const result: SessionCheck = record
      ? "valid"
      : s.shared || (await s.get(endedKey(sid)))
        ? "ended"
        : "unknown";
    if (recentChecks.size > 5000) recentChecks.clear();
    recentChecks.set(sid, { result, at: now });
    // Sliding expiry: a session in use stays on.
    if (record && now - record.lastSeenAt > TOUCH_EVERY_MS) {
      await s.set(
        sessionKey(sid),
        { ...record, lastSeenAt: now },
        SESSION_TTL_SECONDS,
      );
      await s.addToSet(userKey(record.userId), sid, SESSION_TTL_SECONDS);
    }
    return result;
  } catch (e) {
    console.error("Couldn't check the session", String(e));
    return "unknown";
  }
}

/** Ends one session. Never throws. */
export async function endSession(sid: string | null | undefined) {
  if (!sid) return;
  const s = store();
  recentChecks.set(sid, { result: "ended", at: Date.now() });
  if (!s) return;
  try {
    const record = await s.get(sessionKey(sid));
    await s.del(sessionKey(sid));
    if (record) await s.removeFromSet(userKey(record.userId), sid);
    if (!s.shared) await markEnded(s, sid);
  } catch (e) {
    console.error("Couldn't end the session", String(e));
  }
}

/** A user's sessions, newest first; ones that have expired are dropped. */
export async function listUserSessions(
  userId: string,
): Promise<SessionRecord[]> {
  const s = store();
  if (!s) return [];
  const sids = await s.members(userKey(userId));
  const records: SessionRecord[] = [];
  const gone: string[] = [];
  for (const sid of sids) {
    const record = await s.get(sessionKey(sid));
    if (record) records.push(record);
    else gone.push(sid);
  }
  if (gone.length) await s.removeFromSet(userKey(userId), ...gone);
  return records.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

/**
 * Ends every session of a user, except `keep` if given: after a password
 * change, a deactivated login, a reissued temporary password. Never throws.
 */
export async function endUserSessions(
  userId: string,
  { keep }: { keep?: string } = {},
) {
  const s = store();
  if (!s) return;
  try {
    const sids = (await s.members(userKey(userId))).filter(
      (sid) => sid !== keep,
    );
    const now = Date.now();
    for (const sid of sids) recentChecks.set(sid, { result: "ended", at: now });
    await s.del(...sids.map(sessionKey));
    await s.removeFromSet(userKey(userId), ...sids);
    if (!s.shared) for (const sid of sids) await markEnded(s, sid);
  } catch (e) {
    console.error("Couldn't end the user's sessions", String(e));
  }
}

/** Ends the sessions of every login at a school: when the school is suspended. */
export async function endSchoolSessions(schoolId: string) {
  if (!store()) return;
  const { prisma } = await import("@schoolos/db");
  const users = await prisma.user.findMany({
    where: { schoolId },
    select: { id: true },
  });
  for (const u of users) await endUserSessions(u.id);
}

/** Whether sessions are tracked on this server (Upstash set, or tests). */
export function sessionTrackingEnabled() {
  return store() !== null;
}

/**
 * A short, stable name for a session, safe to show the browser: it names a
 * session in "sign out this device" but can't stand in for it.
 */
export function sessionKeyOf(sid: string) {
  return crypto
    .createHash("sha256")
    .update(sid)
    .digest("base64url")
    .slice(0, 16);
}
