#!/usr/bin/env node
// fresh-open.mjs <url> <png> [--width 1600] [--scheme light|dark]
// Opens <url> once in a fresh Chromium context (no cookie, no storage): the skeptic's
// "same link in a fresh context" and "the bare address with no session". Prints one JSON
// line: the status, the final URL, the page's text, the console errors; saves a screenshot.
// Its own Chromium, headed with HEADED=1; never the watched browser (CDP 9222) nor an MCP browser.
// Run from the repository root after `bun install` (Playwright resolved from there).
// Bounded: exits 4 after 30 s.
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i < 0 ? dflt : argv[i + 1]; };
const [url, png] = argv;
if (!url || !png || url.startsWith("--") || png.startsWith("--")) {
  console.error("usage: fresh-open.mjs <url> <png> [--width 1600] [--scheme light|dark]");
  process.exit(2);
}
const timer = setTimeout(() => { console.error("fresh-open: past 30 s, stopped; is the instance up?"); process.exit(4); }, 30_000);
const req = createRequire(join(process.cwd(), "noop.js"));
let pw;
for (const id of ["playwright", "@playwright/test"]) { try { pw = req(id); break; } catch {} }
if (!pw) { console.error("fresh-open: Playwright not found; run from the repository root after `bun install`"); process.exit(3); }

const browser = await pw.chromium.launch({ headless: !process.env.HEADED }); // its own Chromium, headed with HEADED=1
try {
  const ctx = await browser.newContext({ viewport: { width: Number(opt("width", "1600")), height: 900 }, colorScheme: opt("scheme", "light") });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
  const resp = await page.goto(url, { waitUntil: "load", timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: resolve(png) });
  console.log(JSON.stringify({ status: resp?.status() ?? null, finalUrl: page.url(), title: await page.title(), text: (await page.locator("body").innerText()).slice(0, 400), errors }));
} finally {
  await browser.close();
  clearTimeout(timer);
}
