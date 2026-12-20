#!/usr/bin/env node
// what-is-cut.mjs <url> [<url>…] [--press "<css>"]: each page at the two sizes that decide (AGENTS.md rule 0c), the words cut
// on it, by the component they stand in, and what scrolls sideways. One JSON line a page and size; nothing is written.
// --press: clicked once each page is open, for what only a press shows. Run from the repository root.
import { createRequire } from "node:module";
import { join } from "node:path";

const SIZES = [[1920, 950], [1536, 730]];
const SETTLE_MS = 900;
const argv = process.argv.slice(2);
const at = argv.indexOf("--press");
const press = at < 0 ? undefined : argv[at + 1];
const urls = argv.filter((each, n) => /^https?:/.test(each) && (at < 0 || n !== at + 1));
if (!urls.length) {
  console.error('usage: what-is-cut.mjs <url> [<url>…] [--press "<css>"]');
  process.exit(2);
}
const { chromium } = createRequire(join(process.cwd(), "apps/page/package.json"))("@playwright/test");

/** In the page. */
function cutNow() {
  const cut = {};
  const isCutBy = (box, up) => {
    const { overflowX } = getComputedStyle(up);
    return /hidden|clip/.test(overflowX) && box.right > up.getBoundingClientRect().right + 1.5;
  };
  for (const each of document.querySelectorAll("body *")) {
    const hasWords = [...each.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
    if (!hasWords || each.closest("svg, pre, select, script, style")) continue;
    if (!each.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const { overflowX, display } = getComputedStyle(each);
    let isCut = overflowX !== "visible" && display !== "inline" && each.scrollWidth > each.clientWidth + 1;
    const box = each.getBoundingClientRect();
    for (let up = each.parentElement; !isCut && up && up !== document.body; up = up.parentElement) isCut = isCutBy(box, up);
    if (!isCut) continue;
    const where = each.closest("[data-component]")?.dataset.component ?? "elsewhere";
    cut[where] = [...new Set([...(cut[where] ?? []), each.textContent.trim().slice(0, 60)])];
  }
  const sideways = [...document.querySelectorAll("body, body *")]
    .filter((each) => /auto|scroll/.test(getComputedStyle(each).overflowX) && each.checkVisibility() && each.scrollWidth > each.clientWidth + 1)
    .map((each) => `${each.dataset.testid ?? each.dataset.component ?? each.className}: ${each.scrollWidth - each.clientWidth} px`);
  return { cut, sideways };
}

const browser = await chromium.launch({ headless: !process.env.HEADED });
for (const url of urls)
  for (const [width, height] of SIZES) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(url, { timeout: 15_000 });
    await page.waitForTimeout(SETTLE_MS);
    if (press) await page.click(press, { timeout: 5_000 });
    await page.waitForTimeout(press ? SETTLE_MS : 0);
    console.log(JSON.stringify({ url, size: `${width}x${height}`, ...(await page.evaluate(cutNow)) }));
    await page.close();
  }
await browser.close();
