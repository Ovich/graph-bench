// Projects with their experiments: a heading each, a line an experiment with its best version and what got
// better or worse on it; when something last came in.
import { expect, test } from "bun:test";
import type { ExperimentLine } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment } from "./experiment.fixture";
import { Experiments } from "./experiments-screen";
import { ProjectList } from "./project-list";
import { lastWordsOf } from "./verdict-figures";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
const NOW = Date.parse(experiment.at) + 12 * 60_000;

test("each project named over its experiments (its budget is the frame's corner, sequential-testing#D16); each experiment its best version, what got better and what worse, when", () => {
	const html = renderToStaticMarkup(
		<ProjectList
			now={NOW}
			projects={[
				{
					key: "shop",
					name: "support-desk",
					experiments: [
						experiment,
						{
							n: 0,
							question: "Shorter refunds?",
							phase: "ended",
							ended: "stopped",
							at: experiment.at,
						},
					],
				},
				{ key: "docs", name: "docs-search", experiments: [] },
			]}
			rowOf={(project, n) => ({ href: `/open/${project}#exp:${n}` })}
		/>,
	);
	expect(textOf(html)).toBe(
		"Experiment Best Confidence interval Results Last support-desk exp:1 Is the reply warmer? v3 no result yet ▲ tone ▼ length 12 min exp:0 Shorter refunds? no result yet nothing better 12 min stopped docs-search",
	);
	expect(html).not.toContain("$5.00");
	expect(html).toContain('href="/open/shop#exp:1"');
	// nothing says of one at rest that it runs; one that ended says how
	expect(html).not.toContain("running");
});

test("one under way says what it does while nothing is better yet, and on what by pointing at it", () => {
	const { best: _, ...underway } = experiment;
	const shown = (more: object) =>
		renderToStaticMarkup(
			<ProjectList
				projects={[{ key: "", experiments: [{ ...underway, ...more }] }]}
				rowOf={() => ({})}
			/>,
		);
	expect(shown({})).toContain("nothing better yet");
	const doing = { doing: "replaying", done: 24, of: 36, on: "the day first" };
	// T50: where it stands, in the instance's words, the same the CLI prints
	const stage = {
		kind: "version-replays",
		at: 2,
		done: 24,
		of: 36,
		unit: "replays",
		words: "replaying v3 · 24 of 36 replays",
	};
	expect(shown({ doing, stage })).toContain('data-component="StageTrack"');
	// alone, whatever the best is so far: the result takes its place at the end
	expect(textOf(shown({ doing, stage, best: experiment.best }))).toEndWith(
		"Is the reply warmer? v3 no result yet replaying v3 · 24 of 36 replays 18 Dec",
	);
	// a halt stays with its short cause, the whole in its tooltip
	const halt = {
		cause: "the v3 server stopped after 7 of 36 replays: exit 1",
		who: "agent",
	};
	const halted = shown({ stage: { ...stage, halt } });
	expect(textOf(halted)).toContain(
		"stopped · the v3 server stopped after 7 of 36 replays",
	);
	expect(halted).toContain(`title="${halt.cause}"`);
});

test("a project's own page: its experiments alone, its name left to the menu, its budget to the frame's corner; with none, what to do next", () => {
	const shown = (experiments: (typeof experiment)[]) =>
		renderToStaticMarkup(
			<Experiments overview={{ experiments }} onLab={() => {}} />,
		);
	expect(textOf(shown([experiment]))).toStartWith(
		"Experiment Best Confidence interval Results Last exp:1 Is the reply warmer?",
	);
	expect(shown([experiment])).not.toContain("dg-group");
	expect(textOf(shown([]))).toBe(
		"No experiments yet Tell your agent what you want to see get better.",
	);
});

test("when something last came in: now, minutes, hours, yesterday, then the day", () => {
	const at = "2026-12-18T11:00:00.000Z";
	const after = (minutes: number) =>
		lastWordsOf(at, Date.parse(at) + minutes * 60_000);
	expect([0, 5, 180, 30 * 60, 5 * 24 * 60].map(after)).toEqual([
		"now",
		"5 min",
		"3 h",
		"yesterday",
		"18 Dec",
	]);
});

test("SH3-2: a running experiment's stage line in the list goes whole over two lines held in the row's 36 px, never cut, the row never grows", async () => {
	const sheet = await Bun.file(
		new URL("./project-list.css", import.meta.url),
	).text();
	const ruleOf = (selector: string) =>
		new RegExp(
			`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`,
		).exec(sheet)?.[1] ?? "";
	const cell = ruleOf(
		'[data-component="ProjectList"] .dg-row > :has(> .stage)',
	);
	expect(cell).toContain("white-space: normal");
	expect(cell).toContain("overflow: visible");
	// the track stands at the row's middle on one line as on two: its bars never move (nothing-moves, CI 51168301673)
	expect(cell).toContain("display: flex");
	expect(cell).toContain("align-items: center");
	// no padding over or under it: the row keeps its height (nothing-moves)
	expect(cell).not.toContain("padding-block");
	const words = /line-height: (\d+)px/.exec(
		ruleOf('[data-component="ProjectList"] .stage-words'),
	)?.[1];
	expect(2 * Number(words)).toBeLessThanOrEqual(36);
});

test("V5-9: one whose start gave up on its judge files still says them waiting, as bare gbench and its page say it", () => {
	const { best: _, ...underway } = experiment;
	const stage = {
		kind: "original-replays",
		at: 1,
		words: "original replayed",
		waiting: "2 judge files waiting: gbench judge",
	} as const;
	const html = renderToStaticMarkup(
		<ProjectList
			projects={[{ key: "", experiments: [{ ...underway, stage }] }]}
			rowOf={() => ({})}
		/>,
	);
	expect(html).toContain('data-component="StageTrack"');
	expect(textOf(html)).toContain(
		"original replayed · 2 judge files waiting: gbench judge",
	);
	expect(html).not.toContain("nothing better yet");
});

test("W-6: at its least, the Results column holds a running stage's widest words over two lines beside its track, never a third", () => {
	const html = renderToStaticMarkup(
		<ProjectList
			projects={[{ key: "", experiments: [experiment] }]}
			rowOf={() => ({})}
		/>,
	);
	// the tracks in the columns' order: Experiment, Best, Confidence interval, Results…
	const least = Number(
		/--dg-tracks:minmax\(\d+px, max-content\) max-content minmax\(240px, max-content\) minmax\((\d+)px/.exec(
			html,
		)?.[1],
	);
	// a count under way at its widest: replays stalled on a version's server, named with the line that helps (W-3)
	const widest =
		"replaying v12 · 23 of 57 replays · stalled 99 min on v12's server: gbench doctor";
	// Inter at 12 px: 5.6 px a character (459.7 px for 83, measured in Chromium); a line breaks at a word, so 15 %
	// more; the track's five 16 px segments, their gaps and the gap after it (97 px), the cell's padding (20 px)
	const words = least - 97 - 20;
	expect(2 * words).toBeGreaterThanOrEqual(widest.length * 5.6 * 1.15);
});

test("W-12: two experiments asking the same are told apart by their number, as the CLI names them", () => {
	const html = renderToStaticMarkup(
		<ProjectList
			projects={[
				{
					key: "",
					experiments: [
						{ ...experiment, n: 2 },
						{ ...experiment, n: 3 },
					],
				},
			]}
			rowOf={() => ({})}
		/>,
	);
	expect(textOf(html)).toContain("exp:2 Is the reply warmer?");
	expect(textOf(html)).toContain("exp:3 Is the reply warmer?");
});

test("SQ10: a running line's stage without its time left, two lines beside its track whatever the wave says; the whole in its tip", () => {
	const { best: _, ...underway } = experiment;
	const words =
		"judging v1 · quick look · 11 of 36 judgments, about 31 min left";
	const stage = {
		kind: "judging",
		at: 3,
		done: 11,
		of: 36,
		unit: "judgments",
		words,
		times: [{ kind: "judging", left: { words: "about 31 min left" } }],
	} as unknown as NonNullable<ExperimentLine["stage"]>;
	const html = renderToStaticMarkup(
		<ProjectList
			projects={[
				{
					key: "",
					experiments: [
						{
							...underway,
							stage,
							doing: { doing: "judging", done: 11, of: 36, on: "v1" },
						},
					],
				},
			]}
			rowOf={() => ({})}
		/>,
	);
	expect(textOf(html)).toContain(
		"judging v1 · quick look · 11 of 36 judgments",
	);
	expect(textOf(html)).not.toContain("min left judging");
	expect(html).toContain(`title="${words}"`);
});
