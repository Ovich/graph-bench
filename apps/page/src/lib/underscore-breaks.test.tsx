// An identifier goes over lines after an underscore only, never at a hyphen inside it (T127 round 2, V2-12; D1-7).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { UnderscoreBreaks } from "./underscore-breaks";

test("a name breaks after its underscores only, as it always did", () => {
	expect(
		renderToStaticMarkup(<UnderscoreBreaks name="profile_reading_js" />),
	).toBe("profile_<wbr/>reading_<wbr/>js");
});

test("D1-7: a part with a hyphen is held whole, never `v5-` over `hand`", () => {
	expect(renderToStaticMarkup(<UnderscoreBreaks name="dev_v5-hand" />)).toBe(
		'dev_<wbr/><span class="whole-word">v5-hand</span>',
	);
});

test("the held part keeps to one line", async () => {
	const sheet = await Bun.file(
		new URL("./underscore-breaks.css", import.meta.url),
	).text();
	expect(sheet).toMatch(/\.whole-word \{[^}]*white-space: nowrap/);
});
