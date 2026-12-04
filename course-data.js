// Course list and AI Lab ids, read from the same files the browser uses (public/levels.js, public/ai.js).
// The Cloudflare Worker can't run code this way, so `npm run build:cf` writes the result to cf/course-data.gen.js.
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const shared = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(pub, "levels.js"), "utf8"), shared);
vm.runInNewContext(fs.readFileSync(path.join(pub, "ai.js"), "utf8").replace(/window\.I18N\.lang/g, '"en"'), { window: shared.window, document: {} });

export const COURSES = shared.window.COURSES;
export const AI_IDS = (shared.window.AI_LEVELS || []).map((a) => a.id);
