// BlockQuest Academy — server (accounts, question banks, play sessions, reports)
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
// "#db" and "#course-data" resolve to the Node versions here, and to the Cloudflare versions (cf/) in the Worker
// build: see "imports" in package.json.
import { openDb } from "#db";
import { COURSES, AI_IDS } from "#course-data";

let here = "/";
try { here = path.dirname(fileURLToPath(import.meta.url)); } catch {}
const PORT = process.env.PORT || 4173;

// The database opens on the first request (Cloudflare Workers allow no I/O while the module loads).
let db = null, dbReady = null;
function initDb() {
  if (!dbReady) dbReady = (async () => {
    const d = await openDb({ url: process.env.DATABASE_URL, password: process.env.DB_PASSWORD, dir: process.env.DATA_DIR || path.join(here, "data") });
    console.log("database:", d.kind);
    for (const b of await d.all("SELECT id, grade FROM banks WHERE course IS NULL")) await d.run("UPDATE banks SET course=? WHERE id=?", gradeToCourse(b.grade), b.id);
    db = d;
  })().catch((e) => { dbReady = null; throw e; });
  return dbReady;
}
const get = (...a) => db.get(...a), all = (...a) => db.all(...a), run = (...a) => db.run(...a);

// ---------- courses: each class is for ONE grade-level course (paid separately) ----------
const courseOf = (n) => COURSES.find((c) => c.n === Number(n));
// everything a student in this course may play: its levels, projects, quizzes, final project, plus the AI Lab
const courseIds = (n) => { const c = courseOf(n); return new Set(c ? [...c.units.flatMap((u) => [...u.levels, u.project, u.quiz]), c.final, ...AI_IDS] : AI_IDS); };
// the free part of every course: Unit 1 (its levels, project and quiz). The rest needs the full course (students.full = 1).
const freeIds = (n) => { const u = courseOf(n)?.units[0]; return new Set(u ? [...u.levels, u.project, u.quiz] : []); };
const gradeToCourse = (g) => { const m = String(g || "").match(/(\d)/); const n = m ? Number(m[1]) : 0; return n >= 7 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 2; };
// teacher accounts: the owner(s) approve new teachers. OWNER_EMAILS = comma-separated list (set on the server).
const OWNERS = String(process.env.OWNER_EMAILS || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const DEV = process.env.NODE_ENV !== "production";
const isOwner = (email) => OWNERS.includes(String(email).toLowerCase());

const PKEY_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// picture passwords for young students (the same list is in public/game.js)
const PICS = ["dog", "cat", "lion", "frog", "monkey", "panda", "fox", "turtle", "octopus", "unicorn", "bee", "dolphin"];
const LEVEL_ID = /^[bpaqe]\d{1,3}$/;
function parseList(v) { try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a.filter((x) => LEVEL_ID.test(x)) : []; } catch { return []; } }
function newPkey() {
  let c = "";
  for (let i = 0; i < 10; i++) c += PKEY_CHARS[crypto.randomInt(PKEY_CHARS.length)];
  return c;
}
// one progress code per student (same code for their blocks and Python records)
async function pkeyFor(s) {
  if (s.pkey) return s.pkey;
  const sib = await get("SELECT pkey FROM students WHERE bank_id=? AND lower(name)=lower(?) AND pkey IS NOT NULL", s.bank_id, s.name);
  const key = sib?.pkey || newPkey();
  await run("UPDATE students SET pkey=? WHERE bank_id=? AND lower(name)=lower(?)", key, s.bank_id, s.name);
  return key;
}
const app = express();
app.use(express.json({ limit: "4mb" }));
// API calls wait for the database; static files never touch it
app.use("/api", (req, res, next) => { initDb().then(() => next(), next); });

// ---------- helpers ----------
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString("hex");
const newToken = () => crypto.randomBytes(32).toString("hex");
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
async function newCode() {
  for (;;) {
    let c = "";
    for (let i = 0; i < 6; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!await get("SELECT 1 FROM banks WHERE code=?", c)) return c;
  }
}
function cookie(req, name) {
  const m = (req.headers.cookie || "").match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
  return m ? m[1] : null;
}
function setSession(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `bq_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${token ? 2592000 : 0}${secure}`);
}
async function auth(req, res, next) {
  const t = cookie(req, "bq_session");
  const row = t && await get("SELECT t.id, t.name, t.email, t.status, t.courses FROM sessions s JOIN teachers t ON t.id=s.teacher_id WHERE s.token=?", t);
  if (!row) return res.status(401).json({ error: "Please sign in." });
  row.owner = isOwner(row.email);
  // courses this teacher may create classes for: all for the owner and for old BlockQuest-only accounts,
  // otherwise the ones their Freiji Academy account can open (saved at sign-in)
  let list = null; try { list = row.courses ? JSON.parse(row.courses) : null; } catch {}
  row.courses = row.owner || !Array.isArray(list) ? COURSES.map((c) => c.n) : list;
  if (row.owner && row.status !== "approved") { row.status = "approved"; await run("UPDATE teachers SET status='approved' WHERE id=?", row.id); }
  req.teacher = row;
  next();
}
// classes can only be used by approved teachers
async function approved(req, res, next) {
  await auth(req, res, () => {
    if (req.teacher.status !== "approved") return res.status(403).json({ error: "Your teacher account is waiting for approval.", pending: true });
    next();
  });
}
function ownerOnly(req, res, next) { if (!req.teacher.owner) return res.status(403).json({ error: "Only the site owner can do this." }); next(); }
async function ownBank(req, res) {
  const bank = await get("SELECT * FROM banks WHERE id=? AND teacher_id=?", Number(req.params.id), req.teacher.id);
  if (!bank) res.status(404).json({ error: "Question bank not found." });
  return bank;
}
function cleanQuestion(raw) {
  const text = String(raw?.text ?? "").trim().slice(0, 1000);
  const options = (Array.isArray(raw?.options) ? raw.options : []).map((o) => String(o ?? "").trim().slice(0, 300)).filter(Boolean).slice(0, 6);
  const answer = Number(raw?.answer);
  if (!text || options.length < 2 || !Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  return { text, options, answer };
}
// tiny in-memory limiter for login / join
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}

// ---------- audit list (who unlocked, reset, approved or removed what) ----------
async function audit(actor, action, target, detail) {
  try { await run("INSERT INTO audit(actor,action,target,detail) VALUES(?,?,?,?)", String(actor || "").slice(0, 200), action, String(target ?? "").slice(0, 200), detail ? JSON.stringify(detail) : null); } catch { /* never block the action */ }
}

// ---------- Freiji Academy sign-in (freijiacademy.com accounts, Supabase) ----------
// The page gets the visitor's Supabase access token from freijiacademy.com/bq-bridge.html (same site) and
// sends it here; the server asks Supabase who it belongs to. The token itself is never stored.
const ACADEMY_URL = process.env.ACADEMY_SB_URL || "https://wrrcttgwbotiakwckxix.supabase.co";
const ACADEMY_KEY = process.env.ACADEMY_SB_KEY || "sb_publishable_a21efGufDj78k72Z8iLYlQ_hxywtNUa"; // public key
async function academyUser(token) {
  token = String(token || "");
  if (!token || token.length > 4096) return null;
  try {
    const r = await fetch(ACADEMY_URL + "/auth/v1/user", { headers: { apikey: ACADEMY_KEY, Authorization: "Bearer " + token } });
    if (!r.ok) return null;
    const u = await r.json();
    if (!u?.email || !u.email_confirmed_at) return null;
    const m = u.user_metadata || {};
    // fa_role is set only by the academy admin (Admin → Test emails); users cannot change app_metadata
    return { email: String(u.email).toLowerCase(), name: String(m.full_name || m.name || u.email.split("@")[0]).trim().slice(0, 80), role: (u.app_metadata || {}).fa_role || (u.user_metadata || {}).role || "", trusted: !!(u.app_metadata || {}).fa_role, token };
  } catch { return null; }
}
const bearer = (req) => (String(req.headers.authorization || "").match(/^Bearer\s+(\S+)$/) || [])[1];
// email + password of a Freiji Academy account: ask Supabase for a token (the password is passed on, never stored)
async function academyPassword(email, password) {
  if (!email || !password || password.length > 200) return null;
  try {
    const r = await fetch(ACADEMY_URL + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { apikey: ACADEMY_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    return d.access_token ? await academyUser(d.access_token) : null;
  } catch { return null; }
}
app.post("/api/academy-login", async (req, res) => {
  if (limited("acad:" + req.ip, 20, 60000)) return res.status(429).json({ error: "Too many attempts. Wait a minute." });
  const u = await academyUser(req.body.token);
  if (!u) return res.status(401).json({ error: "Sign in on freijiacademy.com first." });
  await academySession(u, res);
});
// the BlockQuest courses this academy account may teach: those whose Freiji Academy course it can open
async function academyCourses(token) {
  const ids = [...new Set(COURSES.map((c) => c.academy).filter(Boolean))];
  const ok = new Set();
  await Promise.all(ids.map(async (cid) => {
    try {
      const r = await fetch(ACADEMY_URL + "/rest/v1/rpc/can_access", { method: "POST", headers: { apikey: ACADEMY_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ cid }) });
      if (r.ok && (await r.json()) === true) ok.add(cid);
    } catch { /* not allowed */ }
  }));
  return COURSES.filter((c) => ok.has(c.academy)).map((c) => c.n);
}
const ROLE_NAME = { student: "a student", parent: "a parent" };
async function academySession(u, res) {
  if (ROLE_NAME[u.role] && !isOwner(u.email)) return res.status(403).json({ error: `This is ${ROLE_NAME[u.role]} account. The teacher dashboard is only for teacher accounts.`, role: u.role });
  let t = await get("SELECT * FROM teachers WHERE email=?", u.email);
  if (!t) {
    const salt = crypto.randomBytes(16).toString("hex");
    // auto-approved: the owner, and test teachers made by the academy admin (fa_role). Others wait for approval
    // in the Freiji Academy admin (Approvals) or the BlockQuest owner panel.
    const status = isOwner(u.email) || DEV || (u.trusted && u.role === "teacher") ? "approved" : "pending";
    // no BlockQuest password: this account signs in through Freiji Academy only (a random one is stored)
    t = await get("INSERT INTO teachers(name,email,pass_hash,salt,status) VALUES(?,?,?,?,?) RETURNING *", u.name, u.email, hashPw(newToken(), salt), salt, status);
  }
  // a test teacher made by the academy admin is approved automatically (not if the owner blocked them)
  if (u.trusted && u.role === "teacher" && t.status === "pending") { await run("UPDATE teachers SET status='approved' WHERE id=?", t.id); t.status = "approved"; }
  await run("UPDATE teachers SET courses=? WHERE id=?", JSON.stringify(await academyCourses(u.token)), t.id);
  const token = newToken();
  await run("INSERT INTO sessions(token,teacher_id) VALUES(?,?)", token, t.id);
  setSession(res, token);
  res.json({ name: t.name, email: t.email, status: isOwner(t.email) ? "approved" : t.status, owner: isOwner(t.email) });
}
// parents: a Freiji Academy account keeps the progress codes of their children
async function parent(req, res) {
  if (limited("parent:" + req.ip, 60, 60000)) { res.status(429).json({ error: "Too many tries. Wait a minute." }); return null; }
  const u = await academyUser(bearer(req));
  if (!u) { res.status(401).json({ error: "Sign in on freijiacademy.com first." }); return null; }
  // one device per parent account: the first device that opens it keeps it (the owner can reset it)
  const device = String(req.headers["x-device"] || "");
  if (!/^[a-z0-9]{16,64}$/.test(device)) { res.status(400).json({ error: "This browser can't be identified. Allow site storage and try again." }); return null; }
  const d = await get("SELECT device FROM parent_devices WHERE email=?", u.email);
  if (!d) await run("INSERT INTO parent_devices(email,device) VALUES(?,?) ON CONFLICT DO NOTHING", u.email, device);
  else if (d.device !== device && !isOwner(u.email)) { res.status(403).json({ error: "This parent account is already used on another device. Contact Freiji Academy to move it to this device.", otherDevice: true }); return null; }
  return u;
}
async function kidsOf(email) {
  const out = [];
  for (const k of await all("SELECT pkey FROM parent_kids WHERE email=? ORDER BY created", email)) {
    const s = await get("SELECT s.name, s.full, b.title FROM students s JOIN banks b ON b.id=s.bank_id WHERE s.pkey=? ORDER BY s.full DESC", k.pkey);
    if (s) out.push({ key: k.pkey, name: s.name, bankTitle: s.title, full: !!s.full });
  }
  return out;
}
app.get("/api/parent/kids", async (req, res) => { const u = await parent(req, res); if (u) res.json({ email: u.email, kids: await kidsOf(u.email) }); });
app.post("/api/parent/kids", async (req, res) => {
  const u = await parent(req, res); if (!u) return;
  const key = String(req.body.key || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(key) || !await get("SELECT 1 FROM students WHERE pkey=?", key)) return res.status(404).json({ error: "That progress code doesn't work." });
  const n = await get("SELECT COUNT(*) AS n FROM parent_kids WHERE email=?", u.email);
  if (n.n >= 1 && !isOwner(u.email)) return res.status(400).json({ error: "A parent account follows one child. Contact Freiji Academy to change it." });
  await run("INSERT INTO parent_kids(email,pkey) VALUES(?,?) ON CONFLICT DO NOTHING", u.email, key);
  res.json({ email: u.email, kids: await kidsOf(u.email) });
});
app.delete("/api/parent/kids/:key", async (req, res) => {
  const u = await parent(req, res); if (!u) return;
  if (!isOwner(u.email)) return res.status(403).json({ error: "Contact Freiji Academy to change the child on this account." });
  await run("DELETE FROM parent_kids WHERE email=? AND pkey=?", u.email, String(req.params.key).toUpperCase());
  res.json({ email: u.email, kids: await kidsOf(u.email) });
});

// owner: free a parent account (its device and child) so it can be used again
app.post("/api/admin/parent-reset", auth, ownerOnly, async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "Type the parent's email." });
  const kids = await get("SELECT COUNT(*) AS n FROM parent_kids WHERE email=?", email);
  const dev = await get("SELECT COUNT(*) AS n FROM parent_devices WHERE email=?", email);
  await run("DELETE FROM parent_kids WHERE email=?", email);
  await run("DELETE FROM parent_devices WHERE email=?", email);
  await audit(req.teacher.email, "parent account reset", email, { children: kids.n, devices: dev.n });
  res.json({ ok: true, children: kids.n, devices: dev.n });
});

// ---------- teacher accounts ----------
app.post("/api/register", async (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 80);
  const email = String(req.body.email || "").trim().toLowerCase().slice(0, 200);
  const password = String(req.body.password || "");
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: "Enter your name and a valid email." });
  if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  if (await get("SELECT 1 FROM teachers WHERE email=?", email)) return res.status(409).json({ error: "That email is already registered. Sign in instead." });
  const salt = crypto.randomBytes(16).toString("hex");
  const status = isOwner(email) || DEV ? "approved" : "pending";
  const r = await get("INSERT INTO teachers(name,email,pass_hash,salt,status) VALUES(?,?,?,?,?) RETURNING id", name, email, hashPw(password, salt), salt, status);
  const token = newToken();
  await run("INSERT INTO sessions(token,teacher_id) VALUES(?,?)", token, r.id);
  setSession(res, token);
  res.json({ name, email, status, owner: isOwner(email) });
});
app.post("/api/login", async (req, res) => {
  if (limited("login:" + req.ip, 10, 60000)) return res.status(429).json({ error: "Too many attempts. Wait a minute." });
  const email = String(req.body.email || "").trim().toLowerCase();
  const t = await get("SELECT * FROM teachers WHERE email=?", email);
  const ok = t && crypto.timingSafeEqual(Buffer.from(hashPw(String(req.body.password || ""), t.salt), "hex"), Buffer.from(t.pass_hash, "hex"));
  if (!ok) {
    // not a BlockQuest password: try it as a Freiji Academy account
    const u = await academyPassword(email, String(req.body.password || ""));
    if (u) return academySession(u, res);
    return res.status(401).json({ error: "Wrong email or password." });
  }
  const token = newToken();
  await run("INSERT INTO sessions(token,teacher_id) VALUES(?,?)", token, t.id);
  setSession(res, token);
  res.json({ name: t.name, email: t.email, status: isOwner(t.email) ? "approved" : t.status, owner: isOwner(t.email) });
});
app.post("/api/logout", async (req, res) => {
  const t = cookie(req, "bq_session");
  if (t) await run("DELETE FROM sessions WHERE token=?", t);
  setSession(res, "");
  res.json({ ok: true });
});
app.get("/api/me", auth, async (req, res) => res.json(req.teacher));
// owner: approve or refuse teacher accounts
app.get("/api/admin/teachers", auth, ownerOnly, async (req, res) => {
  res.json(await all(`SELECT t.id, t.name, t.email, t.status, t.created, (SELECT COUNT(*) FROM banks WHERE teacher_id=t.id) AS classes FROM teachers t ORDER BY t.status='pending' DESC, t.id DESC`));
});
app.post("/api/admin/teachers/:tid", auth, ownerOnly, async (req, res) => {
  const status = ["approved", "pending", "blocked"].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: "Bad status." });
  await setTeacherStatus(req.teacher.email, Number(req.params.tid), status);
  res.json({ ok: true });
});

async function setTeacherStatus(actor, tid, status) {
  const t = await get("SELECT email, status FROM teachers WHERE id=?", tid);
  if (!t) return false;
  await run("UPDATE teachers SET status=? WHERE id=?", status, tid);
  if (status !== "approved") await run("DELETE FROM sessions WHERE teacher_id=?", tid);
  if (t.status !== status) await audit(actor, `teacher ${status}`, t.email, { from: t.status });
  return true;
}

// ---------- Freiji Academy admin panel (freijiacademy.com/admin.html → Approvals, Audit log) ----------
// Called from the site with the admin's own Freiji Academy token (no BlockQuest cookie). Allowed for
// OWNER_EMAILS or anyone the academy says is an admin (rpc is_admin).
const SITE_ORIGIN = /^(https:\/\/(www\.)?freijiacademy\.com|https:\/\/freiji-academy-source\.freiji-kassem\.workers\.dev|http:\/\/(localhost|127\.0\.0\.1):\d+)$/;
app.use("/api/site-admin", (req, res, next) => {
  const o = String(req.headers.origin || "");
  if (SITE_ORIGIN.test(o)) {
    res.setHeader("Access-Control-Allow-Origin", o);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});
async function siteAdmin(req, res, next) {
  if (limited("sadm:" + req.ip, 60, 60000)) return res.status(429).json({ error: "Too many requests. Wait a minute." });
  const u = await academyUser(bearer(req));
  if (!u) return res.status(401).json({ error: "Sign in on freijiacademy.com first." });
  let ok = isOwner(u.email);
  if (!ok) {
    try {
      const r = await fetch(ACADEMY_URL + "/rest/v1/rpc/is_admin", { method: "POST", headers: { apikey: ACADEMY_KEY, Authorization: "Bearer " + u.token, "Content-Type": "application/json" }, body: "{}" });
      ok = r.ok && (await r.json()) === true;
    } catch { /* not admin */ }
  }
  if (!ok) return res.status(403).json({ error: "Only Freiji Academy admins can do this." });
  req.admin = u;
  next();
}
app.get("/api/site-admin/teachers", siteAdmin, async (req, res) => {
  res.json(await all(`SELECT t.id, t.name, t.email, t.status, t.created, (SELECT COUNT(*) FROM banks WHERE teacher_id=t.id) AS classes FROM teachers t ORDER BY t.status='pending' DESC, t.id DESC`));
});
app.post("/api/site-admin/teachers/:tid", siteAdmin, async (req, res) => {
  const status = ["approved", "pending", "blocked"].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: "Bad status." });
  if (!await setTeacherStatus(req.admin.email, Number(req.params.tid), status)) return res.status(404).json({ error: "Teacher not found." });
  res.json({ ok: true });
});
app.get("/api/site-admin/audit", siteAdmin, async (req, res) => {
  res.json(await all("SELECT id, at, actor, action, target, detail FROM audit ORDER BY id DESC LIMIT 300"));
});
// who would get the weekly progress email (nothing is sent)
app.get("/api/site-admin/weekly", siteAdmin, async (req, res) => {
  res.json({ email: !!process.env.RESEND_API_KEY, list: (await weeklyReports()).map((r) => ({ to: r.to, child: r.child, week: r.week, done: r.done })) });
});

// owner: unlock the full course for one student after payment, found by their progress code
async function byKey(req, res) {
  const key = String(req.query.key || req.body?.key || "").trim().toUpperCase();
  const rows = /^[A-Z0-9]{10}$/.test(key) ? await all(`SELECT s.id, s.name, s.full, b.title AS class, b.course, t.name AS teacher
    FROM students s JOIN banks b ON b.id=s.bank_id JOIN teachers t ON t.id=b.teacher_id WHERE s.pkey=?`, key) : [];
  if (!rows.length) res.status(404).json({ error: "No student has that progress code." });
  return rows.length ? { key, rows } : null;
}
const keyInfo = ({ key, rows }) => ({ key, name: rows[0].name, class: rows[0].class, teacher: rows[0].teacher,
  course: courseOf(rows[0].course)?.name || null, full: rows.some((r) => r.full) });
app.get("/api/admin/student", auth, ownerOnly, async (req, res) => { const f = await byKey(req, res); if (f) res.json(keyInfo(f)); });
app.post("/api/admin/student", auth, ownerOnly, async (req, res) => {
  const f = await byKey(req, res); if (!f) return;
  await run("UPDATE students SET full=? WHERE pkey=?", req.body.full ? 1 : 0, f.key);
  await audit(req.teacher.email, req.body.full ? "full course unlocked" : "full course locked", `${f.rows[0].name} (${f.key})`);
  const again = await byKey(req, res); if (again) res.json(keyInfo(again));
});

// ---------- question banks ----------
app.get("/api/banks", approved, async (req, res) => {
  res.json(await all(`SELECT b.*, (SELECT COUNT(*) FROM questions WHERE bank_id=b.id) AS question_count,
    (SELECT COUNT(DISTINCT name) FROM students WHERE bank_id=b.id) AS student_count
    FROM banks b WHERE teacher_id=? ORDER BY b.id DESC`, req.teacher.id));
});
app.post("/api/banks", approved, async (req, res) => {
  const title = String(req.body.title || "").trim().slice(0, 120);
  if (!title) return res.status(400).json({ error: "Give the bank a title." });
  const c = courseOf(req.body.course);
  if (!c) return res.status(400).json({ error: "Choose the grade level (course) for this class." });
  if (!req.teacher.courses.includes(c.n)) return res.status(403).json({ error: "Your account doesn't have this course. Contact Freiji Academy to get it." });
  const r = await get("INSERT INTO banks(teacher_id,title,grade,code,course) VALUES(?,?,?,?,?) RETURNING id", req.teacher.id, title, "Grades " + c.grades, await newCode(), c.n);
  res.json(await get("SELECT * FROM banks WHERE id=?", r.id));
});
app.put("/api/banks/:id", approved, async (req, res) => {
  const bank = await ownBank(req, res); if (!bank) return;
  const title = String(req.body.title ?? bank.title).trim().slice(0, 120) || bank.title;
  const grade = String(req.body.grade ?? bank.grade).slice(0, 30);
  const shared = req.body.shared === undefined ? bank.shared : req.body.shared ? 1 : 0;
  const locked = Array.isArray(req.body.locked) ? JSON.stringify(parseList(JSON.stringify(req.body.locked))) : bank.locked;
  await run("UPDATE banks SET title=?, grade=?, shared=?, locked=? WHERE id=?", title, grade, shared, locked, bank.id);
  res.json(await get("SELECT * FROM banks WHERE id=?", bank.id));
});
app.delete("/api/banks/:id", approved, async (req, res) => {
  const bank = await ownBank(req, res); if (!bank) return;
  await run("DELETE FROM banks WHERE id=?", bank.id);
  res.json({ ok: true });
});
app.get("/api/banks/:id/questions", approved, async (req, res) => {
  const bank = await ownBank(req, res); if (!bank) return;
  res.json((await all("SELECT id,text,options,answer FROM questions WHERE bank_id=? ORDER BY id", bank.id)).map((r) => ({ ...r, options: JSON.parse(r.options) })));
});
app.post("/api/banks/:id/questions", approved, async (req, res) => {
  const bank = await ownBank(req, res); if (!bank) return;
  const list = Array.isArray(req.body.questions) ? req.body.questions : [req.body];
  let added = 0, skipped = 0;
  for (const raw of list.slice(0, 500)) {
    const c = cleanQuestion(raw);
    if (!c) { skipped++; continue; }
    await run("INSERT INTO questions(bank_id,text,options,answer) VALUES(?,?,?,?)", bank.id, c.text, JSON.stringify(c.options), c.answer);
    added++;
  }
  res.json({ added, skipped });
});
app.put("/api/questions/:qid", approved, async (req, res) => {
  const row = await get("SELECT q.id FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.teacher_id=?", Number(req.params.qid), req.teacher.id);
  if (!row) return res.status(404).json({ error: "Question not found." });
  const c = cleanQuestion(req.body);
  if (!c) return res.status(400).json({ error: "A question needs text, at least 2 options and a correct answer." });
  await run("UPDATE questions SET text=?, options=?, answer=? WHERE id=?", c.text, JSON.stringify(c.options), c.answer, row.id);
  res.json({ ok: true });
});
app.delete("/api/questions/:qid", approved, async (req, res) => {
  const row = await get("SELECT q.id FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.teacher_id=?", Number(req.params.qid), req.teacher.id);
  if (!row) return res.status(404).json({ error: "Question not found." });
  await run("DELETE FROM questions WHERE id=?", row.id);
  res.json({ ok: true });
});

// ---------- questions from teaching material ----------
// 1) If the text already contains written questions (Q + A-D options + "Answer: B"), read them directly.
function parseWrittenQuestions(text) {
  const out = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let cur = null;
  const push = () => {
    if (cur && cur.options.length >= 2) {
      if (cur.answer < 0 || cur.answer >= cur.options.length) cur.needsAnswer = true, (cur.answer = 0);
      out.push(cur);
    }
    cur = null;
  };
  for (const line of lines) {
    const opt = line.match(/^\(?([A-Fa-f])[).:\-]\s+(.+)$/);
    const ans = line.match(/^(?:answer|correct(?: answer)?|ans|key)\s*[:=\-]\s*\(?([A-Fa-f])\b/i);
    const qm = line.match(/^(?:Q(?:uestion)?\s*\d*\s*[:.)\-]|\d+\s*[.)])\s*(.+)$/i);
    if (ans && cur) { cur.answer = ans[1].toUpperCase().charCodeAt(0) - 65; continue; }
    if (opt && cur) {
      let o = opt[2];
      if (/\*\s*$|\(correct\)\s*$/i.test(o)) { cur.answer = cur.options.length; o = o.replace(/\*\s*$|\(correct\)\s*$/i, "").trim(); }
      cur.options.push(o);
      continue;
    }
    if (qm) { push(); cur = { text: qm[1], options: [], answer: -1 }; continue; }
    if (cur && !cur.options.length) cur.text += " " + line;
  }
  push();
  return out;
}

let anthropicClient = null;
async function generateWithClaude(text, count, grade) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { z } = await import("zod");
  const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
  anthropicClient ??= new Anthropic();
  const Schema = z.object({
    questions: z.array(z.object({
      text: z.string(),
      options: z.array(z.string()),
      answer: z.number().int(),
    })),
  });
  const response = await anthropicClient.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    system:
      "You write multiple-choice quiz questions for school students, based only on the teaching material the teacher provides. " +
      "Each question has exactly 4 options with one clearly correct answer; `answer` is the zero-based index of the correct option. " +
      "Vary which position holds the correct answer. Keep wording simple and age-appropriate, and write in the same language as the material.",
    messages: [{
      role: "user",
      content: `Write ${count} questions${grade ? ` for ${grade} students` : ""} from this material:\n\n<material>\n${text}\n</material>`,
    }],
    output_config: { format: zodOutputFormat(Schema) },
  });
  if (response.stop_reason === "refusal") throw new Error("The AI declined to write questions from this material.");
  return response.parsed_output?.questions ?? [];
}

const MAX_MATERIAL = 300000;
app.post("/api/generate", approved, async (req, res) => {
  const text = String(req.body.text || "").trim();
  const count = Math.min(Math.max(Number(req.body.count) || 10, 1), 40);
  if (text.length < 40) return res.status(400).json({ error: "I couldn't find enough text in that file." });
  if (text.length > MAX_MATERIAL) return res.status(413).json({ error: `That material is too long (${text.length.toLocaleString()} characters). Split it into smaller files of under ${MAX_MATERIAL.toLocaleString()} characters.` });
  const written = parseWrittenQuestions(text).map(cleanQuestion).filter(Boolean);
  if (written.length >= 2) return res.json({ source: "document", questions: written });
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return res.status(503).json({
      error: "This file has no ready-made questions in it, and AI question writing is not switched on for this site yet (the site owner needs to add an Anthropic API key). You can still upload a file that already contains questions with A–D options and an 'Answer: B' line.",
    });
  }
  try {
    const qs = (await generateWithClaude(text, count, String(req.body.grade || ""))).map(cleanQuestion).filter(Boolean);
    res.json({ source: "ai", questions: qs });
  } catch (e) {
    console.error("generate failed:", e?.status, e?.message);
    res.status(502).json({ error: "The AI could not write questions right now: " + (e?.message || "unknown error") });
  }
});

// ---------- report ----------
app.get("/api/banks/:id/report", approved, async (req, res) => {
  const bank = await ownBank(req, res); if (!bank) return;
  for (const st of await all("SELECT * FROM students WHERE bank_id=? AND pkey IS NULL", bank.id)) await pkeyFor(st);
  const students = await all(`SELECT s.id, s.name, s.track, s.gems, s.last_seen, s.pkey, s.pic, s.full,
      (SELECT COUNT(*) FROM progress WHERE student_id=s.id AND level_id NOT LIKE 'a%' AND level_id NOT LIKE 'q%') AS levels_done,
      (SELECT COALESCE(SUM(stars),0) FROM progress WHERE student_id=s.id AND level_id NOT LIKE 'a%' AND level_id NOT LIKE 'q%') AS stars,
      (SELECT COUNT(*) FROM progress WHERE student_id=s.id AND level_id LIKE 'q%') AS quizzes_passed,
      (SELECT COUNT(*) FROM answers WHERE student_id=s.id) AS answered,
      (SELECT COALESCE(SUM(correct),0) FROM answers WHERE student_id=s.id) AS correct
    FROM students s WHERE s.bank_id=? ORDER BY lower(s.name), s.track`, bank.id);
  const questions = await all(`SELECT q.id, q.text,
      (SELECT COUNT(*) FROM answers WHERE question_id=q.id) AS answered,
      (SELECT COALESCE(SUM(correct),0) FROM answers WHERE question_id=q.id) AS correct
    FROM questions q WHERE q.bank_id=? ORDER BY q.id`, bank.id);
  res.json({ bank, students, questions });
});
async function ownStudent(req, res) {
  const row = await get("SELECT s.* FROM students s JOIN banks b ON b.id=s.bank_id WHERE s.id=? AND b.teacher_id=?", Number(req.params.sid), req.teacher.id);
  if (!row) res.status(404).json({ error: "Student not found." });
  return row;
}
// everything about one student for the teacher: levels with stars, runs and their latest code, and their projects
app.get("/api/students/:sid", approved, async (req, res) => {
  const s = await ownStudent(req, res); if (!s) return;
  const levels = {};
  for (const r of await all("SELECT level_id, stars, at FROM progress WHERE student_id=?", s.id)) levels[r.level_id] = { stars: r.stars, at: r.at };
  for (const r of await all("SELECT level_id, runs, fails, code, at FROM attempts WHERE student_id=?", s.id)) levels[r.level_id] = { stars: 0, ...levels[r.level_id], runs: r.runs, fails: r.fails, code: r.code, lastRun: r.at };
  const projects = await all("SELECT title, share, track, updated FROM projects WHERE student_id=? ORDER BY updated DESC", s.id);
  res.json({ id: s.id, name: s.name, track: s.track, gems: s.gems, pic: s.pic, pkey: s.pkey, levels, projects });
});
app.post("/api/students/:sid/reset-picture", approved, async (req, res) => {
  const s = await ownStudent(req, res); if (!s) return;
  await run("UPDATE students SET pic=NULL WHERE bank_id=? AND lower(name)=lower(?)", s.bank_id, s.name);
  await audit(req.teacher.email, "secret picture reset", s.name);
  res.json({ ok: true });
});
app.delete("/api/students/:sid", approved, async (req, res) => {
  const row = await get("SELECT s.id, s.name, b.title FROM students s JOIN banks b ON b.id=s.bank_id WHERE s.id=? AND b.teacher_id=?", Number(req.params.sid), req.teacher.id);
  if (!row) return res.status(404).json({ error: "Student not found." });
  await run("DELETE FROM students WHERE id=?", row.id);
  await audit(req.teacher.email, "student results removed", row.name, { class: row.title });
  res.json({ ok: true });
});

// ---------- student play ----------
// may this student save results for this level? (only levels of their class's course, plus the AI Lab)
async function inCourse(s, levelId, res) {
  const b = await get("SELECT course FROM banks WHERE id=?", s.bank_id);
  if (!courseIds(b?.course).has(levelId)) { res.status(403).json({ error: "This level is not part of your class's course." }); return false; }
  if (s.full || AI_IDS.includes(levelId) || freeIds(b.course).has(levelId)) return true;
  res.status(403).json({ error: "Unit 1 is free. This part needs the full course.", paid: true });
  return false;
}
async function student(req, res) {
  const s = await get("SELECT * FROM students WHERE token=?", String(req.body?.token || req.query.token || ""));
  if (!s) { res.status(401).json({ error: "Join again with your class code." }); return null; }
  await run("UPDATE students SET last_seen=NOW_TS WHERE id=?", s.id);
  return s;
}
async function playState(s) {
  const bank = await get("SELECT title, grade, locked, course FROM banks WHERE id=?", s.bank_id);
  const teacher = await get("SELECT t.name FROM teachers t JOIN banks b ON b.teacher_id=t.id WHERE b.id=?", s.bank_id);
  const progress = Object.fromEntries((await all("SELECT level_id, stars FROM progress WHERE student_id=?", s.id)).map((r) => [r.level_id, r.stars]));
  return { token: s.token, pkey: await pkeyFor(s), name: s.name, track: s.track, gems: s.gems, bankTitle: bank.title, grade: bank.grade, teacher: teacher?.name || "", progress, locked: parseList(bank.locked), course: bank.course, full: !!s.full };
}
app.post("/api/play/join", async (req, res) => {
  if (limited("join:" + req.ip, 30, 60000)) return res.status(429).json({ error: "Too many tries. Wait a minute." });
  const code = String(req.body.code || "").trim().toUpperCase();
  const name = String(req.body.name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  const bank = await get("SELECT * FROM banks WHERE code=?", code);
  const track = courseOf(bank?.course)?.track || "blocks"; // the class's course decides blocks or Python
  if (!bank || !bank.shared) return res.status(404).json({ error: "That class code doesn't work. Check it with your teacher." });
  if (name.length < 2) return res.status(400).json({ error: "Type your name." });
  // picture password: one secret picture per student name in this class (shared by their blocks and Python records)
  const pic = PICS.includes(req.body.pic) ? req.body.pic : null;
  const same = await all("SELECT * FROM students WHERE bank_id=? AND lower(name)=lower(?)", bank.id, name);
  const known = same.find((r) => r.pic)?.pic;
  if (known) {
    if (!pic) return res.json({ needPic: "enter" });
    const key = `pic:${bank.id}:${name.toLowerCase()}`;
    if (limited(key, 8, 10 * 60000)) return res.status(429).json({ error: "Too many wrong pictures. Ask your teacher, or wait 10 minutes." });
    if (pic !== known) return res.status(401).json({ error: "That is not your secret picture. Try again!", wrongPic: true });
  } else {
    if (!pic) return res.json({ needPic: "choose" });
    if (same.length) await run("UPDATE students SET pic=? WHERE bank_id=? AND lower(name)=lower(?)", pic, bank.id, name);
  }
  let s = same.find((r) => r.track === track);
  if (!s) {
    const r = await get("INSERT INTO students(bank_id,name,track,token,pic,pkey) VALUES(?,?,?,?,?,?) RETURNING id", bank.id, name, track, newToken(), known || pic, same.find((x) => x.pkey)?.pkey || null);
    s = await get("SELECT * FROM students WHERE id=?", r.id);
  }
  res.json(await playState(s));
});
app.get("/api/play/state", async (req, res) => { const s = await student(req, res); if (s) res.json(await playState(s)); });
app.get("/api/play/question", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  const exclude = String(req.query.exclude || "").split(",").map(Number).filter(Boolean);
  // prefer questions this student has not answered correctly yet, least-seen first
  const rows = await all(`SELECT q.id, q.text, q.options,
      (SELECT COUNT(*) FROM answers a WHERE a.question_id=q.id AND a.student_id=?) AS seen,
      (SELECT COALESCE(MAX(correct),0) FROM answers a WHERE a.question_id=q.id AND a.student_id=?) AS got
    FROM questions q WHERE q.bank_id=? ORDER BY got, seen, RANDOM()`, s.id, s.id, s.bank_id);
  const pick = rows.find((r) => !exclude.includes(r.id)) || rows[0];
  if (!pick) return res.json({ question: null });
  res.json({ question: { id: pick.id, text: pick.text, options: JSON.parse(pick.options) } });
});
app.post("/api/play/answer", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  const row = await get("SELECT * FROM questions WHERE id=? AND bank_id=?", Number(req.body.questionId), s.bank_id);
  if (!row) return res.status(404).json({ error: "Question not found." });
  const chosen = Number(req.body.chosen);
  const correct = chosen === row.answer ? 1 : 0;
  await run("INSERT INTO answers(student_id,question_id,chosen,correct) VALUES(?,?,?,?)", s.id, row.id, Number.isInteger(chosen) ? chosen : -1, correct);
  if (correct) await run("UPDATE students SET gems=gems+10 WHERE id=?", s.id);
  res.json({ correct: !!correct, answer: row.answer, gems: s.gems + (correct ? 10 : 0) });
});
app.post("/api/play/progress", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  const levelId = String(req.body.levelId || "").slice(0, 20);
  const stars = Math.min(Math.max(Number(req.body.stars) || 1, 1), 3);
  if (!LEVEL_ID.test(levelId)) return res.status(400).json({ error: "Bad level." });
  if (!(await inCourse(s, levelId, res))) return;
  // 10 gems per new star (replaying a level only pays for stars beyond the best so far)
  const before = (await get("SELECT stars FROM progress WHERE student_id=? AND level_id=?", s.id, levelId))?.stars || 0;
  const earned = Math.max(0, stars - before) * 10;
  if (earned) await run("UPDATE students SET gems=gems+? WHERE id=?", earned, s.id);
  await run(`INSERT INTO progress(student_id,level_id,stars) VALUES(?,?,?)
     ON CONFLICT(student_id,level_id) DO UPDATE SET stars=GREATEST(progress.stars,excluded.stars), at=NOW_TS`, s.id, levelId, stars);
  res.json({ ok: true, earned, gems: s.gems + earned });
});

app.post("/api/play/attempt", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  const levelId = String(req.body.levelId || "").slice(0, 20);
  if (!LEVEL_ID.test(levelId)) return res.status(400).json({ error: "Bad level." });
  if (!(await inCourse(s, levelId, res))) return;
  const code = typeof req.body.code === "string" ? req.body.code.slice(0, 8000) : null;
  await run(`INSERT INTO attempts(student_id,level_id,runs,fails,code) VALUES(?,?,1,?,?)
     ON CONFLICT(student_id,level_id) DO UPDATE SET runs=attempts.runs+1, fails=attempts.fails+excluded.fails, code=COALESCE(excluded.code, attempts.code), at=NOW_TS`, s.id, levelId, req.body.ok ? 0 : 1, code);
  res.json({ ok: true });
});

// ---------- My Projects (free-build sandbox) ----------
const TILE = /^[.,~^TRO*F]{8}$/;
function cleanWorld(w) {
  const grid = Array.isArray(w?.grid) && w.grid.length === 8 && w.grid.every((r) => typeof r === "string" && TILE.test(r)) ? w.grid : null;
  const st = Array.isArray(w?.start) ? w.start : [];
  const start = [Math.min(Math.max(Number(st[0]) | 0, 0), 7), Math.min(Math.max(Number(st[1]) | 0, 0), 7), ["N", "E", "S", "W"].includes(st[2]) ? st[2] : "E"];
  return grid && { grid, start };
}
const newShare = () => crypto.randomBytes(6).toString("base64url");
app.get("/api/play/projects", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  res.json(await all("SELECT id, title, share, track, updated FROM projects WHERE student_id=? ORDER BY updated DESC", s.id));
});
app.post("/api/play/projects", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  const title = String(req.body.title || "").trim().slice(0, 60) || "My project";
  const world = cleanWorld(req.body.world);
  const code = String(req.body.code ?? "").slice(0, 20000);
  if (!world) return res.status(400).json({ error: "That world can't be saved." });
  const id = Number(req.body.id);
  if (id) {
    const mine = await get("SELECT id, share FROM projects WHERE id=? AND student_id=?", id, s.id);
    if (!mine) return res.status(404).json({ error: "Project not found." });
    await run("UPDATE projects SET title=?, world=?, code=?, updated=NOW_TS WHERE id=?", title, JSON.stringify(world), code, id);
    return res.json({ id, share: mine.share, title });
  }
  const count = await get("SELECT COUNT(*) AS n FROM projects WHERE student_id=?", s.id);
  if (count.n >= 30) return res.status(400).json({ error: "You have 30 projects. Delete one to make a new one." });
  const r = await get("INSERT INTO projects(student_id,share,title,track,world,code) VALUES(?,?,?,?,?,?) RETURNING id, share", s.id, newShare(), title, s.track, JSON.stringify(world), code);
  res.json({ id: r.id, share: r.share, title });
});
app.delete("/api/play/projects/:id", async (req, res) => {
  const s = await student(req, res); if (!s) return;
  await run("DELETE FROM projects WHERE id=? AND student_id=?", Number(req.params.id), s.id);
  res.json({ ok: true });
});
// anyone with the share link can open a project (read-only)
app.get("/api/projects/:share", async (req, res) => {
  if (limited("proj:" + req.ip, 60, 60000)) return res.status(429).json({ error: "Too many tries. Wait a minute." });
  const p = await get("SELECT p.title, p.track, p.world, p.code, p.updated, s.name FROM projects p JOIN students s ON s.id=p.student_id WHERE p.share=?", String(req.params.share));
  if (!p) return res.status(404).json({ error: "Project not found." });
  res.json({ title: p.title, track: p.track, world: JSON.parse(p.world), code: p.code, author: p.name.split(" ")[0], updated: p.updated });
});

// ---------- progress report for the student and their parent (read-only, opened with the progress code) ----------
app.get("/api/progress", async (req, res) => {
  if (limited("pkey:" + req.ip, 40, 60000)) return res.status(429).json({ error: "Too many tries. Wait a minute." });
  const key = String(req.query.key || "").trim().toUpperCase();
  const rows = /^[A-Z0-9]{10}$/.test(key) ? await all("SELECT * FROM students WHERE pkey=?", key) : [];
  if (!rows.length) return res.status(404).json({ error: "not found" });
  const bank = await get("SELECT title, grade, teacher_id FROM banks WHERE id=?", rows[0].bank_id);
  const teacher = await get("SELECT name FROM teachers WHERE id=?", bank.teacher_id);
  const tracks = {};
  let answered = 0, correct = 0, last = "";
  for (const s of rows) {
    const levels = {};
    for (const r of await all("SELECT level_id, stars, at FROM progress WHERE student_id=?", s.id)) levels[r.level_id] = { stars: r.stars, at: r.at, runs: 0, fails: 0 };
    for (const r of await all("SELECT level_id, runs, fails FROM attempts WHERE student_id=?", s.id)) levels[r.level_id] = { stars: 0, ...levels[r.level_id], runs: r.runs, fails: r.fails };
    const a = await get("SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c FROM answers WHERE student_id=?", s.id);
    answered += a.n; correct += a.c;
    if ((s.last_seen || "") > last) last = s.last_seen;
    tracks[s.track] = { gems: s.gems, levels };
  }
  res.json({ name: rows[0].name, full: rows.some((r) => r.full), bankTitle: bank.title, grade: bank.grade, teacher: teacher?.name || "", lastSeen: last, answered, correct, tracks });
});

// ---------- weekly progress email to parents (Cloudflare cron, see wrangler.toml) ----------
// Every parent account that follows a child (parent_kids) gets one email a week. Needs RESEND_API_KEY.
const BQ_SITE = "https://blockquest.freijiacademy.com";
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function weeklyReports() {
  const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 19).replace("T", " ");
  const out = [];
  for (const k of await all("SELECT email, pkey FROM parent_kids")) {
    const studs = await all("SELECT id, name, last_seen FROM students WHERE pkey=?", k.pkey);
    if (!studs.length) continue;
    let done = 0, week = 0, stars = 0, last = "";
    for (const s of studs) {
      const a = await get("SELECT COUNT(*) AS n, COALESCE(SUM(stars),0) AS st, COALESCE(SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END),0) AS w FROM progress WHERE student_id=? AND stars>0", since, s.id);
      done += a.n; stars += a.st; week += a.w;
      if ((s.last_seen || "") > last) last = s.last_seen;
    }
    out.push({ to: k.email, key: k.pkey, child: studs[0].name, done, week, stars, last });
  }
  return out;
}
function weeklyEmail(r) {
  const n = escH(r.child), link = `${BQ_SITE}/progress#${r.key}`;
  const line = r.week ? `<b>${n}</b> finished <b>${r.week}</b> level${r.week === 1 ? "" : "s"} this week.` : `<b>${n}</b> didn't play this week. A few minutes of practice keeps the skills fresh!`;
  const lineAr = r.week ? `أنهى <b>${n}</b> هذا الأسبوع <b>${r.week}</b> من المستويات.` : `لم يلعب <b>${n}</b> هذا الأسبوع. دقائق قليلة من التدريب تحافظ على مهاراته!`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#0f172a;line-height:1.6">
  <h2 style="color:#1e3a8a">Code with Minecraft · Freiji Academy</h2>
  <div dir="rtl" style="text-align:right"><p>${lineAr}</p><p>المجموع: ${r.done} مستوى مكتمل · ${r.stars} ⭐</p></div>
  <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0">
  <p>${line}</p><p>Total: ${r.done} levels finished · ${r.stars} ⭐${r.last ? ` · last played ${escH(r.last.slice(0, 10))}` : ""}</p>
  <p style="margin:22px 0"><a href="${link}" style="background:#2563eb;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700;display:inline-block">See the full report · التقرير الكامل</a></p>
  <p style="color:#64748b;font-size:13px">You get this weekly because your Freiji Academy parent account follows ${n}. To stop it, reply to this email.<br><span dir="rtl">تصلك هذه الرسالة أسبوعياً لأن حساب وليّ الأمر يتابع ${n}. لإيقافها، رُدّ على هذه الرسالة.</span></p></div>`;
  return { html, text: `${r.child}: ${r.week} levels this week, ${r.done} in total. Report: ${link}` };
}
export async function weeklyParentEmails() {
  await initDb();
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: 0, skipped: "no RESEND_API_KEY" };
  let sent = 0, failed = 0;
  for (const r of await weeklyReports()) {
    const { html, text } = weeklyEmail(r);
    try {
      const m = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: process.env.MAIL_FROM || "Code with Minecraft · Freiji Academy <noreply@freijiacademy.com>", reply_to: "info@freijiacademy.com",
          to: [r.to], subject: `${r.child}'s week in Code with Minecraft · أسبوع ${r.child} في برمج مع ماينكرافت`, html, text }),
      });
      if (m.ok) sent++; else failed++;
    } catch { failed++; }
  }
  await audit("system", "weekly parent emails", `${sent} sent`, failed ? { failed } : null);
  return { sent, failed };
}

// ---------- health check (also keeps the free database from pausing: a scheduled job calls it) ----------
app.get("/api/health", async (req, res) => {
  await get("SELECT 1 AS ok");
  res.json({ ok: true, db: db.kind });
});

// ---------- static ----------
const vendor = (route, dir) => app.use(route, express.static(path.join(here, "node_modules", dir), { maxAge: "7d" }));
vendor("/vendor/blockly", "blockly");
vendor("/vendor/skulpt", "skulpt/dist");
vendor("/vendor/pdfjs", "pdfjs-dist/build");
vendor("/vendor/mammoth", "mammoth");
vendor("/vendor/xlsx", "xlsx/dist");
vendor("/vendor/jszip", "jszip/dist");
// each grade band has its own course page; they all run the play page
app.get(COURSES.map((c) => c.path), (req, res) => res.sendFile(path.join(here, "public", "play.html")));
app.use(express.static(path.join(here, "public"), { extensions: ["html"] }));

// database or other unexpected errors: log them and answer with JSON instead of an HTML page
app.use((err, req, res, next) => {
  console.error(req.method, req.path, err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "Something went wrong on the server. Please try again." });
});

app.listen(PORT, () => console.log(`BlockQuest Academy running on http://localhost:${PORT}`));
