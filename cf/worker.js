// Cloudflare Worker entry: the same Express app as on a Node server, run through Cloudflare's Node HTTP support.
// Static files (cf/assets) are served by Cloudflare before this code runs; course pages and /api come here.
import { httpServerHandler } from "cloudflare:node";
import { COURSES } from "./course-data.gen.js";
import "../server.js"; // starts the Express app with app.listen(4173)

const express = httpServerHandler({ port: 4173 });
const COURSE_PATHS = new Set(COURSES.map((c) => c.path));

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    // every course page runs the play page
    if (COURSE_PATHS.has(p)) return env.ASSETS.fetch(new Request(new URL("/play" + url.search, url), request));
    return express.fetch(request, env, ctx);
  },
};
