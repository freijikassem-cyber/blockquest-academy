// Database for the Cloudflare Worker: the D1 database bound as env.DB (see wrangler.toml).
// Same small interface as db.js: get() -> first row, all() -> rows, run() -> { rows }.
import { env } from "cloudflare:workers";
import { SCHEMA, ADDED } from "../schema.js";

export async function openDb() {
  const D = env.DB;
  if (!D) throw new Error("The D1 database binding DB is missing (wrangler.toml).");
  const NOW = "strftime('%Y-%m-%d %H:%M:%S','now')";
  const sql = (s) => s.replace(/NOW_TS/g, NOW).replace(/GREATEST\(/g, "MAX(");
  const fix = (v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v);
  const all = async (s, ...p) => (await D.prepare(sql(s)).bind(...p.map(fix)).all()).results || [];
  const db = { kind: "d1", all, run: async (s, ...p) => ({ rows: await all(s, ...p) }), get: async (s, ...p) => (await all(s, ...p))[0] };
  // one round trip for the whole schema; the database already exists after the first start
  await D.batch(SCHEMA("INTEGER PRIMARY KEY").replace(/NOW_TS/g, `(${NOW})`).split(";").map((x) => x.trim()).filter(Boolean).map((st) => D.prepare(st)));
  for (const [t, c, type] of ADDED) if (!(await all(`PRAGMA table_info(${t})`)).some((x) => x.name === c)) await all(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  return db;
}
