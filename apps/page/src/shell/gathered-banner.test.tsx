import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GatheredBanner, unseenNotices } from "./gathered-banner";

const AT = "2026-12-22T04:41:00.000Z";
const said = (...texts: string[]) => texts.map((text) => ({ at: AT, text }));

test("T56: the gather a poll carried is said in a banner that closes; none without one", () => {
	const line =
		"records of 2 checkouts gathered into this project on 2026-12-22 04:41: one kept, two dropped (their spend counted on it); copies in C:/copies";
	const html = renderToStaticMarkup(<GatheredBanner polled={said(line)} />);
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
		<GatheredBanner polled={said(removed, freed)} />,
	);
	const escaped = (line: string) => line.replaceAll("'", "&#x27;");
	expect(html).toContain(
		`<div>${escaped(removed)}</div><div>${escaped(freed)}</div>`,
	);
});

test("V2-29: the index's address in the earlier-records line is a link, its words around it kept", () => {
	const line =
		"earlier records of this repository are in C:/home/shared: open http://localhost:47861/open/ab12cd";
	const html = renderToStaticMarkup(<GatheredBanner polled={said(line)} />);
	expect(html).toContain(
		'<div>earlier records of this repository are in C:/home/shared: open <a href="http://localhost:47861/open/ab12cd">http://localhost:47861/open/ab12cd</a></div>',
	);
});

test("T151b: a notice closed on the page is not shown again; the same words said later are", () => {
	const freed = "freed 1 KB at the bench's start";
	const closed = [`${AT} ${freed}`];
	expect(unseenNotices(said(freed), closed)).toEqual([]);
	const later = { at: "2026-12-23T04:41:00.000Z", text: freed };
	expect(unseenNotices([...said(freed), later], closed)).toEqual([later]);
});
