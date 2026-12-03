// Game Designer: event-driven levels. Instead of one program for Bolt, students give rules to creatures
// ("when chick appears → forever: move forward"), react to events ("when Bolt touches goat → drop a gem")
// and play the game they made with the arrow keys. Original creatures, drawn in code.
//
// The simulation (Sim) has no DOM and runs in node too, so scripts can check every level is winnable.
// A program is the Blockly workspace JSON; each hat block becomes a list of statements that runs as a
// coroutine. Every action (move, turn) uses up one tick; all coroutines advance once per tick.
(function () {
  const W = typeof window !== "undefined" ? window : globalThis;
  const BQ = (W.BQ = W.BQ || {});
  const N = 8, DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const DIR = { N: 0, E: 1, S: 2, W: 3 };
  const KINDS = {
    chick: { en: "chick", ar: "صوص" }, goat: { en: "goat", ar: "ماعز" }, bug: { en: "glitch bug", ar: "حشرة الخلل" },
    guard: { en: "guard bot", ar: "الروبوت الحارس" }, spark: { en: "spark", ar: "شرارة" },
  };
  const TICK_MS = 380, MAX_CREATURES = 30;
  const L = (o) => (o && typeof o === "object" ? o[W.I18N?.lang] || o.en : o);

  // ---------- program: workspace JSON -> { start, spawned, touch } ----------
  function parse(ws) {
    const prog = { start: [], spawned: {}, touch: [], used: new Set() };
    const list = (b) => { const out = []; for (; b; b = b.next?.block) out.push(stmt(b)); return out; };
    const stmt = (b) => {
      prog.used.add(b.type);
      const f = b.fields || {}, body = list(b.inputs?.DO?.block);
      return { type: b.type, f, body, n: Number(f.TIMES) || 0 };
    };
    for (const top of ws?.blocks?.blocks || []) {
      prog.used.add(top.type);
      const body = list(top.next?.block), f = top.fields || {};
      if (top.type === "ev_start") prog.start.push(...body);
      else if (top.type === "ev_spawned") (prog.spawned[f.KIND] ||= []).push(...body);
      else if (top.type === "ev_touch") prog.touch.push({ who: f.WHO, kind: f.KIND, body });
    }
    return prog;
  }

  // small seeded random, so the same program always plays the same way
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ---------- simulation ----------
  class Sim {
    constructor(level, ws, seed = 7) {
      this.level = level; this.prog = parse(ws); this.rand = rng(seed);
      this.world = new BQ.World(level);
      this.ground = this.world.ground; this.obj = this.world.obj; this.hero = this.world.hero; this.inv = this.world.inv;
      this.creatures = []; this.scripts = []; this.contacts = new Set();
      this.score = 0; this.tick = 0; this.ever = {}; this.spawnedByCode = {}; this.nextId = 1; this.actions = 0; this.ops = 0;
      for (const [kind, x, y, d] of level.creatures || []) this.add(kind, x, y, DIR[d || "E"], false);
      this.launch(this.prog.start, null);
      this.touches();
    }
    free(x, y) {
      if (x < 0 || y < 0 || x >= N || y >= N) return false;
      const g = this.ground[y][x], o = this.obj[y][x];
      return g !== "water" && g !== "lava" && o !== "tree" && o !== "rock" && o !== "ore";
    }
    add(kind, x, y, dir, byCode) {
      if (this.creatures.filter((c) => !c.dead).length >= MAX_CREATURES) return null;
      const c = { id: this.nextId++, kind, x, y, fx: x, fy: y, dir, dead: false, moved: 0, seen: new Set([x + "," + y]), born: this.tick };
      this.creatures.push(c);
      this.ever[kind] = (this.ever[kind] || 0) + 1;
      if (byCode) this.spawnedByCode[kind] = (this.spawnedByCode[kind] || 0) + 1;
      this.launch(this.prog.spawned[kind] || [], c);
      return c;
    }
    launch(body, self) {
      if (!body.length) return;
      const it = this.run(body, self);
      const s = { it, self };
      // run straight away until the first action, so e.g. "add 1 to score" happens on the touch itself
      if (!it.next().done) this.scripts.push(s);
    }
    *run(list, self) { for (const st of list) { if (self?.dead) return; yield* this.exec(st, self); } }
    *exec(st, self) {
      if (++this.ops > 20000) return; // safety net for loops with no actions
      const f = st.f;
      switch (st.type) {
        case "ev_forever":
          for (;;) {
            const before = this.actions;
            yield* this.run(st.body, self);
            if (self?.dead) return;
            if (this.actions === before) yield; // a loop with no action still waits one tick
          }
        case "ev_repeat":
          for (let i = 0; i < st.n; i++) { yield* this.run(st.body, self); if (self?.dead) return; }
          return;
        case "ev_move": if (self) this.step(self); this.actions++; yield; return;
        case "ev_turn":
          if (self) self.dir = f.DIR === "left" ? (self.dir + 3) % 4 : f.DIR === "right" ? (self.dir + 1) % 4 : f.DIR === "around" ? (self.dir + 2) % 4 : Math.floor(this.rand() * 4);
          this.actions++; yield; return;
        case "ev_toward": if (self) this.toward(self, f.TARGET); this.actions++; yield; return;
        case "ev_spawn": this.spawnRandom(f.KIND); return;
        case "ev_score": this.score++; return;
        case "ev_drop": this.drop(self || this.hero); return;
        case "ev_vanish": if (self) { self.dead = true; } return;
      }
    }
    step(c) {
      const [dx, dy] = DIRS[c.dir], x = c.x + dx, y = c.y + dy;
      if (!this.free(x, y)) { c.dir = (c.dir + 2) % 4; return; } // bump: turn around, like animals in games
      c.x = x; c.y = y; c.moved++; c.seen.add(x + "," + y);
      this.touches();
    }
    target(c, what) {
      if (what === "bolt") return this.hero;
      let best = null, bd = Infinity;
      for (const o of this.creatures) if (!o.dead && o !== c && o.kind === what) { const d = Math.abs(o.x - c.x) + Math.abs(o.y - c.y); if (d < bd) { bd = d; best = o; } }
      return best;
    }
    toward(c, what) {
      const t = this.target(c, what);
      if (!t || (t.x === c.x && t.y === c.y)) return;
      // one step along the shortest path (walking around trees and water)
      const seen = new Set([c.x + "," + c.y]), q = [[c.x, c.y, -1]];
      let first = -1;
      while (q.length) {
        const [x, y, d0] = q.shift();
        if (x === t.x && y === t.y) { first = d0; break; }
        for (const d of [c.dir, 0, 1, 2, 3]) {
          const nx = x + DIRS[d][0], ny = y + DIRS[d][1], k = nx + "," + ny;
          if (!seen.has(k) && this.free(nx, ny)) { seen.add(k); q.push([nx, ny, d0 < 0 ? d : d0]); }
        }
      }
      if (first < 0) return;
      c.dir = first; c.x += DIRS[first][0]; c.y += DIRS[first][1]; c.moved++; c.seen.add(c.x + "," + c.y);
      this.touches();
    }
    spots() {
      const out = [];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (this.free(x, y) && !this.obj[y][x] && !(x === this.hero.x && y === this.hero.y) && !this.creatures.some((c) => !c.dead && c.x === x && c.y === y)) out.push([x, y]);
      return out;
    }
    spawnRandom(kind) {
      const s = this.spots();
      if (!s.length) return;
      const [x, y] = s[Math.floor(this.rand() * s.length)];
      this.add(kind, x, y, Math.floor(this.rand() * 4), true);
    }
    drop(at) {
      const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
        .map(([dx, dy]) => [at.x + dx, at.y + dy]).filter(([x, y]) => this.free(x, y) && !this.obj[y][x] && !(x === this.hero.x && y === this.hero.y));
      if (!near.length) return;
      const [x, y] = near[0];
      this.obj[y][x] = "gem";
      this.drops = (this.drops || 0) + 1;
    }
    // Bolt is played with the arrow keys
    player(d) {
      const h = this.hero; h.dir = d;
      const x = h.x + DIRS[d][0], y = h.y + DIRS[d][1];
      if (!this.free(x, y)) return false;
      h.x = x; h.y = y;
      if (this.obj[y][x] === "gem") { this.obj[y][x] = null; this.inv.gem++; }
      this.touches();
      return true;
    }
    touches() {
      const now = new Set();
      for (const c of this.creatures) {
        if (c.dead) continue;
        if (c.x === this.hero.x && c.y === this.hero.y) now.add("bolt:" + c.id);
        if (c.kind === "guard") for (const o of this.creatures) if (!o.dead && o !== c && o.x === c.x && o.y === c.y) now.add("guard:" + o.id + ":" + c.id);
      }
      for (const key of now) {
        if (this.contacts.has(key)) continue;
        const [who, id] = key.split(":"), c = this.creatures.find((x) => x.id === Number(id));
        for (const r of this.prog.touch) if (r.who === who && r.kind === c.kind && !c.dead) this.launch(r.body, c);
      }
      this.contacts = now;
    }
    advance() {
      this.tick++; this.ops = 0;
      for (const s of [...this.scripts]) {
        if (s.self?.dead || s.it.next().done) this.scripts.splice(this.scripts.indexOf(s), 1);
      }
    }
    alive(kind) { return this.creatures.filter((c) => !c.dead && c.kind === kind); }
    // which parts of the goal are still missing (keys for the message), empty = won
    missing() {
      const g = this.level.goal, out = [];
      if (g.need) for (const t of g.need) if (!this.prog.used.has(t)) out.push(["mNeed", { b: BLOCK_LABEL[t] || t }]);
      if (g.moved) { const a = this.alive(g.moved.kind); if (!a.length || a.some((c) => c.moved < g.moved.n)) out.push(["mMoved", { k: g.moved.kind, n: g.moved.n }]); }
      if (g.tiles) { const a = this.alive(g.tiles.kind); if (!a.length || a.some((c) => c.seen.size < g.tiles.n)) out.push(["mTiles", { k: g.tiles.kind, n: g.tiles.n }]); }
      if (g.spawned && (this.spawnedByCode[g.spawned.kind] || 0) < g.spawned.n) out.push(["mSpawned", { k: g.spawned.kind, n: g.spawned.n }]);
      if (g.gems && this.inv.gem < g.gems) out.push(["mGems", { n: g.gems - this.inv.gem }]);
      if (g.score && this.score < g.score) out.push(["mScore", { n: g.score }]);
      if (g.cleared && (this.alive(g.cleared).length || !this.ever[g.cleared])) out.push(["mCleared", { k: g.cleared }]);
      if (g.herd) { const [x0, y0, x1, y1] = g.herd.area, a = this.alive(g.herd.kind); if (!a.length || a.some((c) => c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1)) out.push(["mHerd", { k: g.herd.kind }]); }
      return out;
    }
  }

  const BLOCK_LABEL = { ev_forever: "forever", ev_repeat: "repeat", ev_move: "move forward", ev_turn: "turn", ev_toward: "move toward", ev_spawn: "spawn",
    ev_score: "add 1 to score", ev_drop: "drop a gem", ev_vanish: "disappear", ev_start: "when game starts", ev_spawned: "when … appears", ev_touch: "when … touches …" };

  // ---------- blocks ----------
  const KIND_OPTS = [["chick 🐤", "chick"], ["goat 🐐", "goat"], ["glitch bug 🐞", "bug"], ["guard bot 🛡️", "guard"], ["spark ✨", "spark"]];
  function defineBlocks() {
    if (typeof Blockly === "undefined" || Blockly.Blocks.ev_start) return;
    const stmt = { previousStatement: null, nextStatement: null };
    const hat = { nextStatement: null, colour: 45 };
    Blockly.defineBlocksWithJsonArray([
      { type: "ev_start", message0: "when game starts ▶", ...hat },
      { type: "ev_spawned", message0: "when %1 appears", args0: [{ type: "field_dropdown", name: "KIND", options: KIND_OPTS }], ...hat },
      { type: "ev_touch", message0: "when %1 touches %2", args0: [{ type: "field_dropdown", name: "WHO", options: [["Bolt 🤖", "bolt"], ["guard bot 🛡️", "guard"]] }, { type: "field_dropdown", name: "KIND", options: KIND_OPTS }], ...hat },
      { type: "ev_forever", message0: "forever", message1: "do %1", args1: [{ type: "input_statement", name: "DO" }], previousStatement: null, colour: 130 },
      { type: "ev_repeat", message0: "repeat %1 times", args0: [{ type: "field_number", name: "TIMES", value: 3, min: 1, max: 20, precision: 1 }], message1: "do %1", args1: [{ type: "input_statement", name: "DO" }], ...stmt, colour: 130 },
      { type: "ev_move", message0: "move forward", ...stmt, colour: 205 },
      { type: "ev_turn", message0: "turn %1", args0: [{ type: "field_dropdown", name: "DIR", options: [["left ↺", "left"], ["right ↻", "right"], ["random 🎲", "random"], ["around ⟲", "around"]] }], ...stmt, colour: 205 },
      { type: "ev_toward", message0: "move toward %1", args0: [{ type: "field_dropdown", name: "TARGET", options: [["Bolt 🤖", "bolt"], ["a glitch bug 🐞", "bug"], ["a goat 🐐", "goat"], ["a chick 🐤", "chick"], ["a spark ✨", "spark"]] }], ...stmt, colour: 205 },
      { type: "ev_spawn", message0: "spawn %1 at a random spot", args0: [{ type: "field_dropdown", name: "KIND", options: KIND_OPTS }], ...stmt, colour: 20 },
      { type: "ev_score", message0: "add 1 to score ⭐", ...stmt, colour: 65 },
      { type: "ev_drop", message0: "drop a gem 💠", ...stmt, colour: 20 },
      { type: "ev_vanish", message0: "disappear 💨", ...stmt, colour: 20 },
    ]);
  }
  defineBlocks();
  // toolbox entry: "ev_spawned:chick", "ev_touch:bolt:goat", "ev_turn:random", "ev_toward:bolt", "ev_spawn:bug", or a plain type
  function toolEntry(t) {
    const [type, a, b] = t.split(":"), fields = {};
    if (type === "ev_spawned" || type === "ev_spawn") { if (a) fields.KIND = a; }
    else if (type === "ev_touch") { if (a) fields.WHO = a; if (b) fields.KIND = b; }
    else if (type === "ev_turn" && a) fields.DIR = a;
    else if (type === "ev_toward" && a) fields.TARGET = a;
    return { kind: "block", type, ...(Object.keys(fields).length ? { fields } : {}) };
  }
  const isHat = (type) => type === "ev_start" || type === "ev_spawned" || type === "ev_touch";
  const label = (b) => b.inputList.map((i) => i.fieldRow.map((f) => f.getText()).join(" ")).join(" ").replace(/\s+/g, " ").trim();

  // ---------- drawing (original pixel creatures) ----------
  function drawCreature(ctx, c, now) {
    const px = c.fx * 60, py = c.fy * 60, bob = Math.sin(now / 200 + c.id) * 1.5;
    ctx.save();
    ctx.translate(px, py + bob);
    if (c.dead) { ctx.globalAlpha = Math.max(0, 1 - (c.fadeT || 0)); ctx.translate(30, 30); ctx.scale(1 + (c.fadeT || 0) * 0.6, 1 + (c.fadeT || 0) * 0.6); ctx.translate(-30, -30); }
    ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.beginPath(); ctx.ellipse(30, 52, 14, 4, 0, 0, Math.PI * 2); ctx.fill();
    const flip = c.dir === 3;
    if (flip) { ctx.translate(60, 0); ctx.scale(-1, 1); }
    if (c.kind === "chick") {
      ctx.fillStyle = "#ffd84a"; BQ.rr(ctx, 18, 24, 26, 24, 10); ctx.fill();
      ctx.fillStyle = "#ffe98a"; BQ.rr(ctx, 22, 30, 12, 10, 5); ctx.fill();
      ctx.fillStyle = "#ffd84a"; BQ.rr(ctx, 28, 12, 18, 18, 8); ctx.fill();
      ctx.fillStyle = "#1d2b44"; ctx.fillRect(38, 18, 4, 4);
      ctx.fillStyle = "#ff8a2b"; ctx.beginPath(); ctx.moveTo(46, 20); ctx.lineTo(53, 23); ctx.lineTo(46, 26); ctx.fill();
      ctx.fillStyle = "#ff8a2b"; ctx.fillRect(26, 47, 3, 6); ctx.fillRect(34, 47, 3, 6);
    } else if (c.kind === "goat") {
      ctx.fillStyle = "#e9e4da"; BQ.rr(ctx, 10, 22, 34, 20, 6); ctx.fill();
      ctx.fillStyle = "#cfc8ba"; ctx.fillRect(14, 40, 5, 12); ctx.fillRect(34, 40, 5, 12);
      ctx.fillStyle = "#e9e4da"; BQ.rr(ctx, 36, 12, 16, 16, 5); ctx.fill();
      ctx.fillStyle = "#8a7a62"; ctx.fillRect(38, 6, 3, 8); ctx.fillRect(46, 6, 3, 8);
      ctx.fillStyle = "#1d2b44"; ctx.fillRect(45, 17, 3, 3);
      ctx.fillStyle = "#cfc8ba"; ctx.fillRect(44, 28, 5, 6);
    } else if (c.kind === "bug") {
      const leg = Math.sin(now / 90 + c.id) * 2;
      ctx.fillStyle = "#3a2350"; for (let i = 0; i < 3; i++) { ctx.fillRect(14, 28 + i * 7 + leg, 8, 3); ctx.fillRect(38, 28 + i * 7 - leg, 8, 3); }
      ctx.fillStyle = "#7b3fbf"; BQ.rr(ctx, 18, 22, 24, 28, 10); ctx.fill();
      ctx.fillStyle = "#a66bf0"; ctx.fillRect(29, 24, 2, 24);
      ctx.fillStyle = "#3a2350"; BQ.rr(ctx, 21, 12, 18, 13, 6); ctx.fill();
      ctx.fillStyle = now % 600 < 300 ? "#ff3b5c" : "#ff8fa3"; ctx.fillRect(24, 16, 4, 4); ctx.fillRect(32, 16, 4, 4);
      ctx.fillStyle = "#3a2350"; ctx.fillRect(23, 5, 2, 8); ctx.fillRect(35, 5, 2, 8);
    } else if (c.kind === "guard") {
      ctx.fillStyle = "#2b3a55"; ctx.fillRect(18, 44, 8, 8); ctx.fillRect(34, 44, 8, 8);
      ctx.fillStyle = "#ff9f1c"; BQ.rr(ctx, 14, 16, 32, 30, 6); ctx.fill();
      ctx.fillStyle = "#d17a00"; ctx.fillRect(14, 40, 32, 6);
      ctx.fillStyle = "#1d2b44"; BQ.rr(ctx, 19, 21, 22, 10, 4); ctx.fill();
      ctx.fillStyle = "#7be07b"; ctx.fillRect(23, 24, 5, 4); ctx.fillRect(33, 24, 5, 4);
      ctx.fillStyle = "#49e0f5"; ctx.beginPath(); ctx.moveTo(46, 26); ctx.lineTo(56, 26); ctx.lineTo(56, 36); ctx.lineTo(51, 42); ctx.lineTo(46, 36); ctx.fill();
      ctx.fillStyle = "#2b3a55"; ctx.fillRect(29, 9, 2, 7); ctx.fillStyle = "#ff5d73"; ctx.fillRect(27, 6, 6, 4);
    } else if (c.kind === "spark") {
      const r = 10 + Math.sin(now / 150 + c.id) * 2;
      ctx.fillStyle = "rgba(255,210,63,.35)"; ctx.beginPath(); ctx.arc(30, 30, r + 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd23f"; ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + now / 600, rad = i % 2 ? r * 0.45 : r; ctx.lineTo(30 + Math.cos(a) * rad, 30 + Math.sin(a) * rad); }
      ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillRect(27, 27, 5, 5);
    }
    ctx.restore();
  }

  // ---------- browser side: attach to the level screen ----------
  let cur = null; // { level, renderer, sim, timer, onEnd, keys }
  function lerp(o, k) { o.fx += (o.x - o.fx) * k; o.fy += (o.y - o.fy) * k; }
  function attach(level, renderer) {
    detach();
    cur = { level, renderer, sim: null };
    const preview = () => (level.creatures || []).map(([kind, x, y, d], i) => ({ id: i + 1, kind, x, y, fx: x, fy: y, dir: DIR[d || "E"] }));
    cur.idle = preview();
    renderer.extraDraw = (ctx, now) => {
      const s = cur?.sim, list = s ? s.creatures : cur?.idle || [];
      for (const c of list) {
        lerp(c, 0.25);
        if (c.dead) { c.fadeT = (c.fadeT || 0) + 0.06; if (c.fadeT >= 1) continue; }
        drawCreature(ctx, c, now);
      }
      if (s) {
        const h = renderer.hero; h.fx += (s.hero.x - h.fx) * 0.35; h.fy += (s.hero.y - h.fy) * 0.35; h.dir = s.hero.dir;
        const left = Math.max(0, Math.ceil((cur.maxTicks - s.tick) * TICK_MS / 1000));
        ctx.fillStyle = "rgba(20,28,44,.72)"; BQ.rr(ctx, 6, 6, 150, 30, 8); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.font = "bold 16px system-ui, sans-serif"; ctx.textBaseline = "middle";
        ctx.fillText(`⭐ ${s.score}   ⏱ ${left}s`, 16, 21);
      }
    };
    if (!level.player) return;
    // arrow pad for touch screens
    const pad = document.createElement("div");
    pad.id = "dpad"; pad.className = "dpad";
    pad.innerHTML = `<span class="muted">${esc(W.I18N.t("dpadTip"))}</span><button data-d="0" aria-label="up">▲</button><button data-d="3" aria-label="left">◀</button><button data-d="2" aria-label="down">▼</button><button data-d="1" aria-label="right">▶</button>`;
    document.getElementById("canvas").after(pad);
    pad.addEventListener("click", (e) => { const d = e.target.closest("[data-d]")?.dataset.d; if (d !== undefined) move(Number(d)); });
    cur.keys = (e) => {
      const d = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key];
      if (d === undefined || !cur?.sim || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      e.preventDefault(); move(d);
    };
    document.addEventListener("keydown", cur.keys);
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function move(d) {
    if (!cur?.sim || cur.over) return;
    cur.sim.player(d);
    cur.renderer.onInv && cur.renderer.onInv(cur.sim.inv);
    check();
  }
  function check() {
    const s = cur.sim, miss = s.missing();
    if (!miss.length) return end(true, []);
    if (s.tick >= cur.maxTicks) return end(false, miss);
  }
  function end(ok, miss) {
    if (cur.over) return;
    cur.over = true; clearInterval(cur.timer);
    const cb = cur.onEnd; cur.onEnd = null;
    cb && cb(ok, miss.map(([k, v]) => W.I18N.t(k, { ...v, k: v.k ? L(KINDS[v.k]) : "" })));
  }
  function run(ws, onEnd) {
    stop();
    const { level, renderer } = cur;
    renderer.load(level);
    const sim = new Sim(level, ws);
    cur.sim = sim; cur.over = false; cur.onEnd = onEnd;
    cur.maxTicks = Math.round((level.time || 15) * 1000 / TICK_MS);
    renderer.obj = sim.obj; renderer.inv = sim.inv; renderer.onInv && renderer.onInv(sim.inv);
    const tick = () => { if (!cur || cur.over) return; sim.advance(); renderer.onInv && renderer.onInv(sim.inv); check(); };
    cur.timer = setInterval(tick, TICK_MS / (renderer.speed || 1));
    check();
    document.getElementById("canvas")?.focus?.();
  }
  function stop() {
    if (!cur) return;
    clearInterval(cur.timer); cur.over = true; cur.onEnd = null; cur.sim = null;
    cur.idle = (cur.level.creatures || []).map(([kind, x, y, d], i) => ({ id: i + 1, kind, x, y, fx: x, fy: y, dir: DIR[d || "E"] }));
  }
  function detach() {
    if (!cur) return;
    stop();
    cur.renderer.extraDraw = null;
    document.removeEventListener("keydown", cur.keys);
    document.getElementById("dpad")?.remove();
    cur = null;
  }

  BQ.Designer = { Sim, parse, attach, detach, run, stop, toolEntry, isHat, label, KINDS, TICK_MS, active: () => !!cur?.sim && !cur.over };
})();
