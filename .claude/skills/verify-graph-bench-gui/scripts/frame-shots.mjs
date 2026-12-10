#!/usr/bin/env node
// frame-shots.mjs <url> <outdir> [--label app] [--widths 1600,1280,900] [--height 900]
//                 [--themes light,dark] [--theme-attr] [--story "<title>" --step <n>] [--key <key>] [--wait-text "<text>"]
// Opens <url> (the bench's plain page address) once, then for each theme and width:
// a screenshot <label>-<theme>-<width>.png, horizontal overflow, and per theme the
// resolved design tokens, the body type and the fonts loaded. Ends with the console
// errors, page errors and failed requests seen. One JSON line per result on stdout.
// --theme-attr: also sets <html data-theme> (the prototype switches theme that way).
// --story/--step: the prototype's stories layer, put at that step, its panel closed.
// --key: one key pressed once the page is open (after the story, if any): `3` Cost, `4` Cache, on the prototype and the
// page alike. --click-sel (repeatable, in order, after the key): a click no story step makes, a v17 state of the labs
// screen ('[data-lmode="raw"]', '[data-rpfold]', '.reqv > summary'), each bounded (5 s).
// --wait-text: then waits for that text, bounded (WAIT_MS); without it one render after the key or clicks (300 ms).
// After each colour-scheme switch it waits, bounded (SETTLE_MS), for the page to settle: the computed
// --bg (else the body's background) reaching the requested theme (dark: luminance under 0.5) and no CSS
// transition running; a line {theme, settled, settleMs, bg} says how it went. settled:false is evidence
// (the page did not follow the scheme within the bound: a theme of its own, or a missed switch), never a hang.
// Run from the repository root (Playwright is resolved from the current folder).
// Bounded: exits 4 after 90 s.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const LIMIT_MS = 90_000;
const SETTLE_MS = 5_000;
const WAIT_MS = 10_000;
const TOKENS = ["--bg", "--bg2", "--card", "--bar", "--line", "--line2", "--ink", "--mute", "--faint",
  "--sel", "--hov", "--acc", "--read", "--read-bg", "--written", "--written-bg", "--plain",
  "--err", "--err-bg", "--ok", "--wait", "--sans", "--mono"];

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i < 0 ? dflt : argv[i + 1]; };
const [url, outdirArg] = argv; // the two positionals come first
if (!url || !outdirArg || url.startsWith("--") || outdirArg.startsWith("--")) {
  console.error("usage: frame-shots.mjs <url> <outdir> [--label app] [--widths 1600,1280,900] [--height 900] [--themes light,dark] [--theme-attr] [--story \"<title>\" --step <n>] [--key <key>] [--click-sel \"<css>\"]… [--wait-text \"<text>\"]");
  process.exit(2);
}
const label = opt("label", "app");
const widths = opt("widths", "1600,1280,900").split(",").map(Number);
const height = Number(opt("height", "900"));
const themes = opt("themes", "light,dark").split(",");
const themeAttr = argv.includes("--theme-attr");
const story = opt("story");
const step = Number(opt("step", "1"));
const key = opt("key");
const clicks = argv.flatMap((a, i) => (a === "--click-sel" && argv[i + 1] ? [argv[i + 1]] : []));
const waitText = opt("wait-text");
const outdir = resolve(outdirArg);
mkdirSync(outdir, { recursive: true });

const out = (o) => console.log(JSON.stringify(o));

// In the page: the background token as computed now, and whether the page has settled on `want`.
function bgNow() {
  return getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || getComputedStyle(document.body).backgroundColor;
}
function themeSettled(want) {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || getComputedStyle(document.body).backgroundColor;
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  c.fillStyle = "#808080"; c.fillStyle = bg; c.fillRect(0, 0, 1, 1); // any CSS colour syntax, read back as sRGB
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  const dark = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
  const moving = document.getAnimations().some((a) => typeof CSSTransition !== "undefined" && a instanceof CSSTransition && a.playState === "running");
  return dark === (want === "dark") && !moving;
}
const timer = setTimeout(() => { console.error(`frame-shots: past ${LIMIT_MS / 1000} s, stopped; is the page answering? open ${url} by hand`); process.exit(4); }, LIMIT_MS);

function playwright() {
  const req = createRequire(join(process.cwd(), "noop.js"));
  for (const id of ["playwright", "@playwright/test"]) {
    try { return req(id); } catch {}
  }
  for (const sub of ["apps/page"]) {
    const r = createRequire(join(process.cwd(), sub, "noop.js"));
    for (const id of ["playwright", "@playwright/test"]) { try { return r(id); } catch {} }
  }
  console.error("frame-shots: Playwright not found from this folder; run from the repository root after `bun install` (and `bunx playwright install chromium`)");
  process.exit(3);
}

const { chromium } = playwright();
const browser = await chromium.launch({ headless: !process.env.HEADED });
try {
  const ctx = await browser.newContext({ viewport: { width: widths[0], height } });
  const page = await ctx.newPage();
  const errors = [], failed = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${String(e.message).slice(0, 300)}`));
  page.on("requestfailed", (r) => failed.push(`${r.failure()?.errorText ?? "failed"} ${r.url()}`));
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });

  const resp = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
  out({ opened: url, status: resp?.status() ?? null, finalUrl: page.url() });

  if (story) {
    await page.click("text=stories");
    await page.locator("#story").getByText(story, { exact: true }).first().click();
    for (let i = 0; i < step; i++) await page.click("#stnext");
    await page.click("#stx");
    out({ story, step, main: (await page.locator("#main").innerText()).slice(0, 200) });
  }

  if (key) { await page.keyboard.press(key); out({ key }); }
  for (const sel of clicks) { await page.locator(sel).first().click({ timeout: 5_000 }); out({ clicked: sel }); }
  if (waitText) {
    const t0 = Date.now();
    const seen = await page.getByText(waitText).first().waitFor({ timeout: WAIT_MS }).then(() => true, () => false);
    out({ waited: waitText, seen, ms: Date.now() - t0 });
  } else if (key || clicks.length) await page.waitForTimeout(300); // one render after the key or clicks, not a wait on the app

  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    if (themeAttr) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const t0 = Date.now();
    const settled = await page.waitForFunction(themeSettled, theme, { timeout: SETTLE_MS, polling: "raf" }).then(() => true, () => false);
    out({ theme, settled, settleMs: Date.now() - t0, bg: await page.evaluate(bgNow) });
    await page.evaluate(() => document.fonts.ready);
    const read = await page.evaluate((names) => {
      const cs = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const loaded = [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family} ${f.weight}`);
      return {
        tokens: Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]).filter(([, v]) => v)),
        body: { font: body.fontFamily, size: body.fontSize, lineHeight: body.lineHeight, color: body.color, background: body.backgroundColor },
        fontsLoaded: [...new Set(loaded)],
        dataTheme: document.documentElement.dataset.theme ?? null,
      };
    }, TOKENS);
    out({ theme, ...read });
    for (const width of widths) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150); // one layout settle after a resize, not a wait on the app
      const file = join(outdir, `${label}-${theme}-${width}.png`);
      await page.screenshot({ path: file });
      const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      out({ theme, width, file, overflowX });
    }
  }
  out({ consoleErrors: errors, failedRequests: failed });
} finally {
  await browser.close();
  clearTimeout(timer);
}
