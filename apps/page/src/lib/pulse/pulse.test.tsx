// The one live mark (the person's rule, 0.3.0: two motions only): what runs now rings again and again, in the accent;
// still under reduced motion, the dot alone saying it.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Live } from "./pulse";

test("what runs now: the live dot, its ring repeating", () => {
	expect(renderToStaticMarkup(<Live title="running now" />)).toBe(
		'<span class="pulse live" title="running now" data-testid="pulse" data-beat="0"><i></i></span>',
	);
});

const sheet = await Bun.file(new URL("./pulse.css", import.meta.url)).text();

test("its ring repeats in the accent, and stops under reduced motion", () => {
	expect(sheet).toMatch(
		/\.pulse\.live > i \{[^}]*animation: pulse-ring [^;]*infinite/,
	);
	const still = sheet.slice(sheet.indexOf("@media (prefers-reduced-motion"));
	expect(still).toMatch(/\.pulse\.live > i[^{]*\{\s*display: none/);
});
