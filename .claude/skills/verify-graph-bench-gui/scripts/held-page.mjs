#!/usr/bin/env node
// held-page.mjs open <url> <dir> [--width 1600] [--height 900] [--scheme light|dark] [--hold-min 90] --cdp <your port, never 9222 or 9333>
// held-page.mjs look <dir> <png> [--when-text "<text>" [--when-within <s>]] [--hover-sel "<css>"] [--click "<text>" | --click-sel "<css>"]
//                                [--key f] [--type "<text>"]
//                                [--then <key>] [--wheel <px>] [--settle light|dark] [--wait-text "<text>" --within <s>]
//                                [--frames <s>] [--scheme light|dark] [--width <px>] [--titles "<css>"] [--shot-sel "<css>"]
//                                [--clip <file>]
// The paired walk's page: opened once from the page address and held open across the walk's steps, so following,
// marks and "view held · f to follow" are judged on a page never reloaded (a reload is the skeptic's move).
// open  runs in the background and stays up: one Chromium of its own (persistent profile under <dir>, a CDP port,
//       headed with HEADED=1; never 9222, the watched browser's port, which other sessions share: refused), the
//       address opened once; writes <dir>/held.json {pid, cdp, url} and appends each console error, page error
//       and failed request to <dir>/held-console.jsonl, and each write the page makes (any request but GET and HEAD:
//       sprint 6's Pause and Continue are the page's only ones) to <dir>/held-writes.jsonl {at, method, url, status}.
//       Exits by itself after --hold-min minutes (default 90)
//       or when the browser closes; stop it earlier by its pid. Exits 4 if the page does not open in 30 s.
// look  reaches the held page over CDP, does at most one of the person's acts, in this order: a click on a text or
//       a selector (e.g. the theme toggle '[data-testid="theme-toggle"]'), a key, a text typed after it and a key
//       after that (an address: --key / --type "<address>" --then Enter), a scroll over the page's middle (--wheel);
//       waits, bounded, for the page to settle on a theme (--settle) or for a text if asked; with --frames <s> (at
//       most 10) measures the longest gap between the page's animation frames over that time (a frozen page shows
//       a gap of a second or more; the window must be visible, or the browser throttles its frames); saves a
//       screenshot and prints one JSON line: the URL, the title, the page's text (first 600 characters), the
//       console errors so far. --scheme and --width apply to this
//       look only (Chromium drops them when look disconnects); a scheme switch waits for the page to settle as
//       frame-shots.mjs does. --titles prints the title attribute of each element the selector matches (at most 30:
//       the tooltips a screenshot cannot show); --shot-sel shoots the first element it matches instead of the page
//       (a Cache bar and its 1 px marker ticks). --hover-sel hovers an element before the click (a block header, so
//       its Copy ↑ shows). --clip <file> keeps what the page hands the clipboard during the act: before it, the page's
//       navigator.clipboard (writeText, write) is wrapped so the text is kept in the page and never reaches the system
//       clipboard (the person's own stays untouched), and a copy event's text is caught too; after the act it waits
//       for a copy (5 s), writes it to <file> and prints {file, chars, json, keys, keyMark}: keys the top-level keys
//       when it parses as JSON, keyMark whether it holds x-api-key, authorization, stub-not-a-key or sk-ant- (any is a
//       blocker); no copy seen reads "clip": null. --when-text waits, bounded (--when-within, default 10 s, at most
//       20), for a text before any act, and acts only once it shows ("when": {seen: false} and no act past the bound):
//       Pause pressed while a round is in flight. Each look's line lists the page's writes so far ("writes").
//       Never reloads, never navigates. Bounded: exits 4 after 30 s.
// Run from the repository root after `bun install` (Playwright is resolved from the current folder).
import { createRequire } from "node:module";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i < 0 ? dflt : argv[i + 1]; };
const [mode, a1, a2] = argv;
const usage = "usage: held-page.mjs open <url> <dir> [--width 1600] [--height 900] [--scheme light|dark] [--hold-min 90] --cdp <your port, never 9222 or 9333>\n       held-page.mjs look <dir> <png> [--when-text \"<text>\" [--when-within <s>]] [--hover-sel \"<css>\"] [--click \"<text>\" | --click-sel \"<css>\"] [--key f] [--type \"<text>\"] [--then <key>] [--wheel <px>] [--settle light|dark] [--wait-text \"<text>\" --within <s>] [--frames <s>] [--scheme light|dark] [--width <px>] [--titles \"<css>\"] [--shot-sel \"<css>\"] [--clip <file>]";
if (!["open", "look"].includes(mode) || !a1 || !a2 || a1.startsWith("--") || a2.startsWith("--")) { console.error(usage); process.exit(2); }
if (mode === "open" && [9222, 9333].includes(Number(opt("cdp", "")))) { console.error("held-page: 9222 and 9333 are the debugging ports of browsers other sessions and the person share; take a port of your own range (--cdp <port>)"); process.exit(2); }
if (mode === "open" && !Number(opt("cdp", ""))) { console.error("held-page: open needs --cdp <port of your own range>"); process.exit(2); }

const req = createRequire(join(process.cwd(), "noop.js"));
let pw;
for (const id of ["playwright", "@playwright/test"]) { try { pw = req(id); break; } catch {} }
if (!pw) { console.error("held-page: Playwright not found; run from the repository root after `bun install`"); process.exit(3); }
const { chromium } = pw;

if (mode === "open") {
  const [url, dir] = [a1, resolve(a2)];
  const holdMin = Number(opt("hold-min", "90"));
  const cdp = Number(opt("cdp", ""));
  mkdirSync(dir, { recursive: true });
  const log = join(dir, "held-console.jsonl");
  const note = (o) => appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
  const opening = setTimeout(() => { console.error("held-page: the page did not open in 30 s; is the instance up?"); process.exit(4); }, 30_000);
  const ctx = await chromium.launchPersistentContext(join(dir, "profile"), {
    headless: !process.env.HEADED,
    viewport: { width: Number(opt("width", "1600")), height: Number(opt("height", "900")) },
    colorScheme: opt("scheme", "light"),
    args: [`--remote-debugging-port=${cdp}`],
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on("console", (m) => { if (m.type() === "error") note({ console: m.text().slice(0, 300) }); });
  page.on("pageerror", (e) => note({ pageerror: String(e.message).slice(0, 300) }));
  page.on("requestfailed", (r) => note({ failed: `${r.failure()?.errorText ?? "failed"} ${r.url()}` }));
  page.on("response", (r) => { if (r.status() >= 400) note({ failed: `${r.status()} ${r.url()}` }); });
  const writes = join(dir, "held-writes.jsonl");
  const wrote = (o) => appendFileSync(writes, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
  const isWrite = (q) => !["GET", "HEAD"].includes(q.method());
  page.on("response", (r) => { const q = r.request(); if (isWrite(q)) wrote({ method: q.method(), url: q.url(), status: r.status() }); });
  page.on("requestfailed", (q) => { if (isWrite(q)) wrote({ method: q.method(), url: q.url(), failed: q.failure()?.errorText ?? "failed" }); });
  const resp = await page.goto(url, { waitUntil: "load", timeout: 25_000 });
  clearTimeout(opening);
  const held = { pid: process.pid, cdp, url, status: resp?.status() ?? null, finalUrl: page.url(), holdMin };
  writeFileSync(join(dir, "held.json"), JSON.stringify(held));
  console.log(JSON.stringify(held));
  const stop = () => { ctx.close().catch(() => {}).finally(() => process.exit(0)); };
  setTimeout(stop, holdMin * 60_000);
  ctx.on("close", () => process.exit(0));
} else {
  const [dir, png] = [resolve(a1), resolve(a2)];
  const timer = setTimeout(() => { console.error("held-page look: past 30 s, stopped; is the held page still open?"); process.exit(4); }, 30_000);
  if (!existsSync(join(dir, "held.json"))) { console.error(`held-page look: no ${join(dir, "held.json")}; run open first`); process.exit(2); }
  const held = JSON.parse(readFileSync(join(dir, "held.json"), "utf8"));
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${held.cdp}`, { timeout: 10_000 });
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    const origin = new URL(held.finalUrl ?? held.url).origin;
    const page = pages.find((p) => p.url().startsWith(origin)) ?? pages[0];
    if (!page) throw new Error("no page held");
    const did = {};
    const scheme = opt("scheme");
    if (scheme) {
      await page.emulateMedia({ colorScheme: scheme });
      const t0 = Date.now();
      did.settled = await page.waitForFunction(themeSettled, scheme, { timeout: 5_000, polling: "raf" }).then(() => true, () => false);
      did.settleMs = Date.now() - t0;
    }
    if (opt("width")) { await page.setViewportSize({ width: Number(opt("width")), height: page.viewportSize()?.height ?? 900 }); did.width = Number(opt("width")); }
    if (opt("clip")) await page.evaluate(holdClipboard);
    let act = true;
    if (opt("when-text")) {
      const within = Math.min(Number(opt("when-within", "10")), 20) * 1000;
      const t0 = Date.now();
      const seen = await page.getByText(opt("when-text")).first().waitFor({ timeout: within }).then(() => true, () => false);
      did.when = { text: opt("when-text"), seen, ms: Date.now() - t0 };
      act = seen; // the act belongs to that state: not seen, no act
    }
    if (act && opt("hover-sel")) { await page.locator(opt("hover-sel")).first().hover({ timeout: 5_000 }); did.hover = opt("hover-sel"); }
    if (act && opt("click")) { await page.getByText(opt("click"), { exact: true }).first().click({ timeout: 5_000 }); did.click = opt("click"); }
    else if (act && opt("click-sel")) { await page.locator(opt("click-sel")).first().click({ timeout: 5_000 }); did.click = opt("click-sel"); }
    if (act && opt("key")) { await page.keyboard.press(opt("key")); did.key = opt("key"); }
    if (act && opt("type")) { await page.keyboard.type(opt("type"), { delay: 20 }); did.typed = opt("type"); }
    if (act && opt("then")) { await page.keyboard.press(opt("then")); did.then = opt("then"); }
    if (act && opt("wheel")) {
      const vp = page.viewportSize() ?? { width: 1600, height: 900 };
      await page.mouse.move(vp.width / 2, vp.height / 2);
      await page.mouse.wheel(0, Number(opt("wheel")));
      did.wheel = Number(opt("wheel"));
    }
    if (opt("settle")) {
      const t0 = Date.now();
      did.settled = await page.waitForFunction(themeSettled, opt("settle"), { timeout: 5_000, polling: "raf" }).then(() => true, () => false);
      did.settleMs = Date.now() - t0;
    }
    const wait = opt("wait-text");
    if (wait) {
      const within = Math.min(Number(opt("within", "10")), 25) * 1000;
      const t0 = Date.now();
      did.waited = { text: wait, seen: await page.getByText(wait).first().waitFor({ timeout: within }).then(() => true, () => false), ms: Date.now() - t0 };
    }
    if (opt("clip")) {
      const text = await page.waitForFunction(() => window.__gbvClip ?? null, null, { timeout: 5_000 }).then((h) => h.jsonValue(), () => null);
      if (text === null) did.clip = null;
      else {
        const file = resolve(opt("clip"));
        writeFileSync(file, text);
        let keys = null;
        try { const v = JSON.parse(text); keys = v && typeof v === "object" ? Object.keys(v) : null; } catch {}
        did.clip = { file, chars: text.length, json: keys !== null, keys, keyMark: /x-api-key|authorization|stub-not-a-key|sk-ant-/i.test(text) };
      }
    }
    if (opt("frames")) did.frames = await page.evaluate(watchFrames, Math.min(Number(opt("frames")), 10) * 1000);
    if (opt("titles")) did.titles = await page.locator(opt("titles")).evaluateAll((els) => els.slice(0, 30).map((el) => el.getAttribute("title")));
    if (opt("shot-sel")) { await page.locator(opt("shot-sel")).first().screenshot({ path: png, timeout: 5_000 }); did.shot = opt("shot-sel"); }
    else await page.screenshot({ path: png });
    const lines = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    const errors = lines("held-console.jsonl"), writes = lines("held-writes.jsonl");
    console.log(JSON.stringify({ png, url: page.url(), title: await page.title(), ...did, text: (await page.locator("body").innerText()).slice(0, 600), errors, writes }));
  } finally {
    await browser.close(); // a CDP connection: disconnects, the held browser and its page stay
    clearTimeout(timer);
  }
}

// In the page: whether the computed --bg (else the body's background) has reached `want` and no CSS transition runs.
function themeSettled(want) {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || getComputedStyle(document.body).backgroundColor;
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  c.fillStyle = "#808080"; c.fillStyle = bg; c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  const dark = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
  const moving = document.getAnimations().some((a) => typeof CSSTransition !== "undefined" && a instanceof CSSTransition && a.playState === "running");
  return dark === (want === "dark") && !moving;
}

// In the page: what it hands the clipboard is kept in window.__gbvClip, never written to the system clipboard; wrapped
// once per page load, emptied before each act.
function holdClipboard() {
  if (!window.__gbvClipHeld) {
    window.__gbvClipHeld = true;
    const c = navigator.clipboard;
    if (c) {
      c.writeText = (t) => { window.__gbvClip = String(t); return Promise.resolve(); };
      c.write = async (items) => { for (const it of items) if (it.types.includes("text/plain")) window.__gbvClip = await (await it.getType("text/plain")).text(); };
    }
    document.addEventListener("copy", (e) => { const t = e.clipboardData?.getData("text/plain") || String(document.getSelection() ?? ""); if (t) window.__gbvClip = t; }, true);
  }
  window.__gbvClip = null;
}

// In the page: the longest gap between animation frames over `ms`, and how many frames came.
function watchFrames(ms) {
  return new Promise((done) => {
    const t0 = performance.now();
    let last = t0, longest = 0, count = 0;
    const tick = (t) => {
      longest = Math.max(longest, t - last); last = t; count += 1;
      if (t - t0 < ms) requestAnimationFrame(tick); else done({ ms, count, longestMs: Math.round(longest) });
    };
    requestAnimationFrame(tick);
  });
}
