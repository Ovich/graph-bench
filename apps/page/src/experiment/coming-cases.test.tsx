// Before an experiment's first version (runs-cases-waves#D1, #D8): no grid of versions, its conversations as they come in,
// the original's answers a press away.
import { expect, test } from "bun:test";
import type { OverviewExperiment } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAnyVersion, questions } from "./experiment.fixture";
import { VersionsPanel } from "./version-list";

const panelOf = (
	more: Partial<OverviewExperiment> = {},
	conversation?: string,
) =>
	renderToStaticMarkup(
		<VersionsPanel
			experiment={{ ...beforeAnyVersion, ...more }}
			conversation={conversation}
			onAnswers={() => {}}
			onPlace={() => {}}
			onShown={() => {}}
			onAddress={() => {}}
		/>,
	);
const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();

test("nothing recorded, nothing asked: no case yet, no question yet, no grid; finished so, no case", () => {
	const html = panelOf({ recorded: 0, conversations: [] });
	expect(textOf(html)).toBe(
		"The reply says when they can start write 0 versions no case yet $0.090 no question yet Cases no case yet",
	);
	expect(html).not.toContain("VersionList");
	expect(
		textOf(
			panelOf({
				recorded: 0,
				conversations: [],
				phase: "ended",
				ended: "finished",
			}),
		),
	).toBe(
		"The reply says when they can start finished write 0 versions no case $0.090 no question Cases no case",
	);
});

test("V1-46: finished with no version: the cases there are, none of them to come", () => {
	const [one] = beforeAnyVersion.conversations ?? [];
	const html = panelOf({
		cases: 0,
		recorded: 1,
		conversations: [one!],
		phase: "ended",
		ended: "finished",
	});
	expect(textOf(html)).toContain(
		"0 versions 1 case $0.090 no question Cases 1 case",
	);
});

test("runs came in and none is a case: why, and what comes next", () => {
	const html = panelOf({
		recorded: 0,
		conversations: [],
		noCase: {
			why: "2 runs came in without their model calls",
			next: "gbench capture on, then play the app",
		},
	});
	expect(textOf(html)).toEndWith(
		"Cases no case yet 2 runs came in without their model calls next: gbench capture on , then play the app",
	);
	expect(html).toContain("<code>gbench capture on</code>, then play the app");
});

test("the conversations as they come in: first words, runs, the original's replays where it ran, a press opening them", () => {
	const html = panelOf({ questions });
	expect(textOf(html)).toEndWith(
		"0 of 3 cases $0.090 Questions Cases 3 cases " +
			"“I ran the night shift for two years and now I want days” 9 runs 3 replays " +
			"“Can you help me with my application?” 4 runs 2 of 3 replays " +
			"“Hello” 1 run",
	);
	expect(html.match(/title="Open what the original answered"/g)).toHaveLength(
		2,
	);
	expect(panelOf({}, "t2")).toMatch(/aria-pressed="true" data-line="t2"/);
});

test("where the project groups its conversations, who each is stands before its first words", () => {
	const [first, ...others] = beforeAnyVersion.conversations ?? [];
	const html = panelOf({
		conversations: [{ ...first!, title: "nurse-12" }, ...others],
	});
	expect(textOf(html)).toContain("Cases 3 cases nurse-12 “I ran the night");
});

test("the first version brings the grid, the original's row with it", () => {
	const versions = [
		...beforeAnyVersion.versions,
		{ name: "v1", original: false, commit: "c0ffee00", why: "says the day" },
	];
	const html = panelOf({ versions });
	expect(html).toContain("VersionList");
	expect(html).not.toContain("CasesIn");
	expect(textOf(html)).toContain("original the code as it was");
});
