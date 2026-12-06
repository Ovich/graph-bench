// The cache legend's "tools not in the stream" belongs only to a run with a call the hook did not see (US3, v2-F8).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CacheLegend } from "./cache-tool";

test("the legend says tools are not in the stream only when some call lacks them", () => {
	expect(renderToStaticMarkup(<CacheLegend toolsMissing />)).toContain(
		"tools not in the stream",
	);
	expect(
		renderToStaticMarkup(<CacheLegend toolsMissing={false} />),
	).not.toContain("tools not in the stream");
});

test("the legend is the cache-legend component", () => {
	expect(renderToStaticMarkup(<CacheLegend toolsMissing={false} />)).toContain(
		'data-component="cache-legend"',
	);
});
