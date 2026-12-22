import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GatheredBanner } from "./gathered-banner";

test("T56: the gather a poll carried is said in a banner that closes; none without one", () => {
	const line =
		"records of 2 checkouts gathered into this project on 2026-12-22 04:41: one kept, two dropped (their spend counted on it); copies in C:/copies";
	const html = renderToStaticMarkup(<GatheredBanner polled={line} />);
	expect(html).toContain(line);
	expect(html).toContain('data-testid="close-gathered"');
	expect(renderToStaticMarkup(<GatheredBanner polled={undefined} />)).toBe("");
});
