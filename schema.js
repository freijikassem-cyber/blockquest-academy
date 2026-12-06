// Tables used by every database engine (db.js and cf/db-binding.js). NOW_TS is replaced per engine.
export const SCHEMA = (pk) => `
CREATE TABLE IF NOT EXISTS teachers(
  id ${pk}, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL, created TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  created TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS banks(
  id ${pk}, teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL, grade TEXT DEFAULT '', code TEXT NOT NULL UNIQUE, shared INTEGER DEFAULT 1,
  created TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS questions(
  id ${pk}, bank_id INTEGER NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
  text TEXT NOT NULL, options TEXT NOT NULL, answer INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS students(
  id ${pk}, bank_id INTEGER NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
  name TEXT NOT NULL, track TEXT NOT NULL, token TEXT NOT NULL UNIQUE, gems INTEGER DEFAULT 0,
  created TEXT DEFAULT NOW_TS, last_seen TEXT DEFAULT NOW_TS,
  UNIQUE(bank_id, name, track));
CREATE TABLE IF NOT EXISTS progress(
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  level_id TEXT NOT NULL, stars INTEGER NOT NULL, at TEXT DEFAULT NOW_TS,
  PRIMARY KEY(student_id, level_id));
CREATE TABLE IF NOT EXISTS answers(
  id ${pk}, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  chosen INTEGER NOT NULL, correct INTEGER NOT NULL, at TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS projects(
  id ${pk}, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  share TEXT NOT NULL UNIQUE, title TEXT NOT NULL, track TEXT NOT NULL,
  world TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', updated TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS attempts(
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  level_id TEXT NOT NULL, runs INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, at TEXT DEFAULT NOW_TS,
  PRIMARY KEY(student_id, level_id));
CREATE TABLE IF NOT EXISTS parent_kids(
  email TEXT NOT NULL, pkey TEXT NOT NULL, created TEXT DEFAULT NOW_TS,
  PRIMARY KEY(email, pkey));
CREATE TABLE IF NOT EXISTS parent_devices(
  email TEXT PRIMARY KEY, device TEXT NOT NULL, created TEXT DEFAULT NOW_TS);
CREATE TABLE IF NOT EXISTS audit(
  id ${pk}, at TEXT DEFAULT NOW_TS, actor TEXT, action TEXT NOT NULL, target TEXT, detail TEXT);
`;

// columns added after the first release: [table, column, type]
export const ADDED = [["students", "pkey", "TEXT"], ["students", "pic", "TEXT"], ["banks", "locked", "TEXT DEFAULT '[]'"], ["attempts", "code", "TEXT"], ["banks", "course", "INTEGER"], ["teachers", "status", "TEXT DEFAULT 'approved'"], ["students", "full", "INTEGER DEFAULT 0"], ["teachers", "courses", "TEXT"]];
