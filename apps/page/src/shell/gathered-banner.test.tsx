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

test("T66: each line a start said is its own line in the banner", () => {
	const removed =
		"removed 1 empty project home at the bench's start (no run, experiment, lab, spend or capture): app (C:/work/app)";
	const freed =
		"freed 391 KB at the bench's start: the replays' store seeds older than 14 days (391 KB)";
	const html = renderToStaticMarkup(
		<GatheredBanner polled={`${removed}\n${freed}`} />,
	);
	const escaped = (line: string) => line.replaceAll("'", "&#x27;");
	expect(html).toContain(
		`<div>${escaped(removed)}</div><div>${escaped(freed)}</div>`,
	);
});
