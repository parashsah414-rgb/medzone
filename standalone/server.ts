// MEDZONE — standalone server.
//
// Runs the exact same app outside Muse:
//   - serves the prebuilt web app from ../client/dist
//   - answers POST /actions with the prebuilt action bundle
//     (../server/dist/actions.js) — the same code the Muse app runs
//   - stores data in a local SQLite file (DATABASE_PATH env, default
//     <project>/data/app.db); the drizzle migrations in ../drizzle run
//     automatically on start
//   - stores uploaded note files on local disk (UPLOADS_DIR env, default
//     <project>/data/uploads) and serves them through signed /files/ links
//
// Run it with Bun:  bun standalone/server.ts   (or: bun run start)

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
// The prebuilt server bundle has no type declarations; it is the same file
// the Muse runtime executes, so the standalone server stays in lockstep
// with the app code.
// @ts-ignore -- prebuilt bundle without types
import { Actions } from "../server/dist/actions.js";

/* ---------------- paths & config ---------------- */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT_DIST = join(ROOT, "client", "dist");
const MIGRATIONS_DIR = join(ROOT, "drizzle");

const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, "data");
const DB_PATH = process.env.DATABASE_PATH ?? join(DATA_DIR, "app.db");
const UPLOADS_DIR = process.env.UPLOADS_DIR ?? join(DATA_DIR, "uploads");
const PORT = Number(process.env.PORT ?? 3000);

mkdirSync(dirname(DB_PATH), { recursive: true });
mkdirSync(UPLOADS_DIR, { recursive: true });

/* ---------------- database ---------------- */

const sqlite = new Database(DB_PATH, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");

function runMigrations() {
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS __standalone_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const appliedRows = sqlite.query("SELECT name FROM __standalone_migrations").all() as {
    name: string;
  }[];
  const applied = new Set(appliedRows.map((r) => r.name));
  const usersTable = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  // A database copied from the Muse app already has every table but no
  // standalone migration record — baseline it instead of re-running CREATEs.
  if (usersTable && applied.size === 0) {
    for (const file of files) {
      sqlite
        .query("INSERT OR IGNORE INTO __standalone_migrations (name, applied_at) VALUES (?, ?)")
        .run(file, Date.now());
    }
    console.log("Existing database detected — migrations baselined, data kept as-is.");
    return;
  }
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    const statements = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    sqlite.exec("BEGIN");
    try {
      for (const statement of statements) sqlite.exec(statement);
      sqlite.exec("COMMIT");
    } catch (err) {
      sqlite.exec("ROLLBACK");
      throw err;
    }
    sqlite
      .query("INSERT INTO __standalone_migrations (name, applied_at) VALUES (?, ?)")
      .run(file, Date.now());
    console.log(`Migration applied: ${file}`);
  }
}
runMigrations();

const db = drizzle(sqlite);

/* ---------------- note files (local blob storage) ---------------- */

// Secret used to sign the /files/ links handed out by the getNoteUrl action.
// Stored next to the database so links survive restarts of the same server.
const SECRET_PATH = join(dirname(DB_PATH), ".file-secret");
let FILE_SECRET = process.env.FILE_SECRET ?? "";
if (!FILE_SECRET) {
  if (existsSync(SECRET_PATH)) {
    FILE_SECRET = readFileSync(SECRET_PATH, "utf8").trim();
  } else {
    FILE_SECRET = randomBytes(32).toString("hex");
    writeFileSync(SECRET_PATH, FILE_SECRET);
  }
}

function blobPath(key: string): string {
  const base = resolve(UPLOADS_DIR);
  const path = resolve(base, key);
  if (path !== base && !path.startsWith(base + sep)) throw new Error("Invalid file key.");
  return path;
}

function readBlobMeta(path: string): { contentType: string } {
  try {
    const raw = readFileSync(`${path}.meta.json`, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "contentType" in parsed) {
      return { contentType: String((parsed as { contentType: unknown }).contentType ?? "") };
    }
  } catch {
    /* no sidecar — fall through */
  }
  return { contentType: "" };
}

function signFileUrl(key: string): string {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60; // links last 1 hour
  const sig = createHmac("sha256", FILE_SECRET).update(`${key}:${exp}`).digest("hex").slice(0, 32);
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  return `/files/${encoded}?exp=${exp}&sig=${sig}`;
}

function validFileSig(key: string, exp: number, sig: string): boolean {
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = createHmac("sha256", FILE_SECRET)
    .update(`${key}:${exp}`)
    .digest("hex")
    .slice(0, 32);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const blobs = {
  async put(key: string, data: unknown, options?: { contentType?: string }): Promise<void> {
    const path = blobPath(key);
    mkdirSync(dirname(path), { recursive: true });
    const bytes =
      data instanceof Uint8Array
        ? data
        : data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new TextEncoder().encode(String(data ?? ""));
    writeFileSync(path, bytes);
    writeFileSync(
      `${path}.meta.json`,
      JSON.stringify({ contentType: options?.contentType ?? "application/octet-stream" }),
    );
  },
  async getUrl(key: string): Promise<string> {
    return signFileUrl(key);
  },
  async delete(key: string): Promise<void> {
    const path = blobPath(key);
    for (const target of [path, `${path}.meta.json`]) {
      try {
        unlinkSync(target);
      } catch {
        /* already gone */
      }
    }
  },
  async head(key: string): Promise<{ size: number; contentType: string } | null> {
    const path = blobPath(key);
    if (!existsSync(path)) return null;
    return { size: statSync(path).size, contentType: readBlobMeta(path).contentType };
  },
  async list(prefix = ""): Promise<{ key: string; size: number; contentType: string }[]> {
    const out: { key: string; size: number; contentType: string }[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (!entry.name.endsWith(".meta.json")) {
          const key = full.slice(resolve(UPLOADS_DIR).length + 1).split(sep).join("/");
          if (key.startsWith(prefix)) {
            out.push({ key, size: statSync(full).size, contentType: readBlobMeta(full).contentType });
          }
        }
      }
    };
    if (existsSync(UPLOADS_DIR)) walk(UPLOADS_DIR);
    return out;
  },
};

/* ---------------- action dispatch (same wire protocol as the Muse app) ---------------- */

type ActionDef = {
  request: { parse: (value: unknown) => Record<string, unknown> };
  response: { parse: (value: unknown) => unknown };
  handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
const actionMap = Actions as unknown as Record<string, ActionDef>;

const ctx = {
  slug: "medzone",
  invocationId: "standalone",
  spaceDir: ROOT,
  db: () => db,
  blobs,
  // A single standalone server has no push channel to other browsers; the
  // app refetches on its own after every change, so this is a safe no-op.
  invalidateQueries: () => undefined,
  emit: () => undefined,
  executePrivileged: async (): Promise<never> => {
    throw new Error("Privileged functions are not available in the standalone server.");
  },
};

const JSON_HEADERS = { "content-type": "application/json" };

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: JSON_HEADERS });
}

async function handleAction(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "Request body must be JSON.");
  }
  const actionName =
    typeof body === "object" && body !== null ? (body as { action?: unknown }).action : undefined;
  const rawArgs =
    typeof body === "object" && body !== null ? (body as { args?: unknown }).args : undefined;
  if (typeof actionName !== "string" || !actionMap[actionName]) {
    return jsonError(404, "Unknown action.");
  }
  const def = actionMap[actionName] as ActionDef;
  let args: Record<string, unknown>;
  try {
    args = def.request.parse(rawArgs ?? {});
  } catch (err) {
    const issues = (err as { issues?: unknown }).issues;
    // Same shape the Muse worker sends, so the app shows field errors.
    return new Response(JSON.stringify({ error: `invalid args: ${JSON.stringify(issues ?? [])}` }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }
  try {
    const result = await def.handler(ctx, args);
    return Response.json({ data: def.response.parse(result) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Something went wrong. Please try again.";
    if (!/^(Session expired|Account not found|Course not found|Class not found|Note not found|Set not found|Payment not found)/.test(message) && message.length > 200) {
      console.error(`Action ${actionName} failed:`, err);
    }
    return jsonError(400, message);
  }
}

/* ---------------- file & static serving ---------------- */

function serveUploadedFile(url: URL): Response {
  const key = url.pathname
    .slice("/files/".length)
    .split("/")
    .map((part) => decodeURIComponent(part))
    .join("/");
  const exp = Number(url.searchParams.get("exp") ?? 0);
  const sig = url.searchParams.get("sig") ?? "";
  if (!validFileSig(key, exp, sig)) {
    return new Response("This file link has expired. Open the note again from inside the app.", {
      status: 403,
    });
  }
  let path: string;
  try {
    path = blobPath(key);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!existsSync(path) || !statSync(path).isFile()) return new Response("Not found", { status: 404 });
  const meta = readBlobMeta(path);
  return new Response(Bun.file(path), {
    headers: {
      "content-type": meta.contentType || "application/octet-stream",
      "cache-control": "private, max-age=3600",
    },
  });
}

function serveStatic(pathname: string): Response | null {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, "");
  const base = resolve(CLIENT_DIST);
  const target = resolve(base, rel === "" ? "index.html" : rel);
  if (target !== base && !target.startsWith(base + sep)) return null;
  if (existsSync(target) && statSync(target).isFile()) {
    const isIndex = target.endsWith("index.html");
    return new Response(Bun.file(target), {
      headers: {
        "cache-control": isIndex ? "no-cache" : "public, max-age=31536000, immutable",
      },
    });
  }
  // SPA fallback: extension-less paths get the app shell.
  if (!extname(rel)) {
    const index = join(base, "index.html");
    if (existsSync(index)) {
      return new Response(Bun.file(index), { headers: { "cache-control": "no-cache" } });
    }
  }
  return null;
}

/* ---------------- http server ---------------- */

if (!existsSync(join(CLIENT_DIST, "index.html"))) {
  console.warn(
    "WARNING: client/dist/index.html not found — the web app UI will 404 until the app is built.",
  );
}

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/healthz") return Response.json({ ok: true, app: "medzone" });
    if (url.pathname === "/actions") {
      if (req.method !== "POST") return jsonError(405, "Use POST.");
      return handleAction(req);
    }
    if (url.pathname.startsWith("/files/") && req.method === "GET") return serveUploadedFile(url);
    if (req.method === "GET" || req.method === "HEAD") {
      const res = serveStatic(url.pathname);
      if (res) return res;
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`MEDZONE standalone server is running: http://localhost:${server.port}`);
console.log(`  Database : ${DB_PATH}`);
console.log(`  Uploads  : ${UPLOADS_DIR}`);
console.log(`  Web app  : ${CLIENT_DIST}`);
