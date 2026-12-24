// A project's experiments, one flat list: each line its state, its number, its goal, what it came to, its size and when.
import { expect, test } from "bun:test";
import type { ExperimentSetup } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, setupAt } from "./experiment.fixture";
import { Experiments } from "./experiments-screen";
import { ProjectList } from "./project-list";
import { lastWordsOf } from "./verdict-figures";
import { casesWordsOf, VersionsPanel } from "./version-list";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
const NOW = Date.parse(experiment.at) + 12 * 60_000;
const listed = (
	experiments: (typeof experiment)[],
	setups?: ExperimentSetup[],
) =>
	renderToStaticMarkup(
		<ProjectList
			experiments={experiments}
			setups={setups}
			onExperiment={() => {}}
			onDraft={() => {}}
			now={NOW}
		/>,
	);
const { best, doing: _, ended: __, ...atRest } = experiment;
const SIZE = `${casesWordsOf(experiment)} · ${experiment.questions.length} questions`;

test("each experiment in a line: its state, its number, its goal, on how many questions it is better and worse, its size, when; no version named", () => {
	const html = listed([{ ...atRest, best }]);
	expect(textOf(html)).toBe(
		`State Experiment Outcome Size Last idle exp:1 Is the reply warmer? ▲ better on 1 of ${experiment.questions.length} questions, ▼ worse on 1 ${SIZE} 12 min`,
	);
	// which questions, by pointing at it
	expect(html).toContain('title="better: tone, worse: length"');
	expect(textOf(html)).not.toMatch(/\bv\d/);
});

test("the states: draft, running while something is under way on it, idle with nothing at work, also once another took its place, finished", () => {
	const wordsOf = (html: string) =>
		[...html.matchAll(/class="pl-state (\w+)"/g)].map(([, word]) => word);
	const doing = { doing: "replaying", done: 24, of: 36, on: "v3" } as const;
	const html = listed(
		[
			{ ...atRest, n: 4, doing },
			{ ...atRest, n: 3 },
			{ ...atRest, n: 2, phase: "ended", ended: "stopped" },
			{ ...atRest, n: 1, phase: "ended", ended: "finished" },
		],
		[setupAt(3)],
	);
	expect(wordsOf(html)).toEqual([
		"draft",
		"running",
		"idle",
		"idle",
		"finished",
	]);
	// how far it is stands on its own page: nothing here to follow live
	expect(textOf(html)).not.toContain("24 of 36");
	expect(html).not.toContain("StageTrack");
});

test("what it came to: nothing better, yet while it goes on; confirmed where no question reads better or worse", () => {
	expect(textOf(listed([atRest]))).toContain("nothing better yet");
	const ended = { ...atRest, phase: "ended", ended: "finished" } as const;
	expect(textOf(listed([ended]))).not.toContain("yet");
	expect(textOf(listed([ended]))).toContain("nothing better");
	const confirmed = { ...ended, best: { version: "v2", results: [] } };
	expect(textOf(listed([confirmed]))).toContain("▲ confirmed");
	// a confirmed one says so in place of its count, what it is worse on after it
	const [better, worse] = best?.results ?? [];
	const held = (results: unknown[]) =>
		textOf(
			listed([
				{
					...ended,
					best: { version: "v3", confirmed: true, results } as typeof best,
				},
			]),
		);
	expect(held([better])).toContain("▲ confirmed 6 of 6 cases");
	expect(held([better, worse])).toContain("▲ confirmed, ▼ worse on 1");
	expect(held([better])).not.toContain("better on");
});

test("before any conversation is recorded: no case yet, no question yet; finished with none, no case", () => {
	const bare = { ...atRest, cases: 0, recorded: 0 };
	expect(textOf(listed([{ ...bare, questions: [] }]))).toContain(
		"no question yet no case yet 12 min",
	);
	expect(textOf(listed([bare]))).toContain(
		"nothing better yet no case yet · 2 questions",
	);
	const over = { ...bare, phase: "ended", ended: "finished" } as const;
	expect(textOf(listed([over]))).toContain(
		"nothing better no case · 2 questions",
	);
	expect(textOf(listed([{ ...over, questions: [] }]))).toContain(
		"no question no case 12 min",
	);
});

test("V1-46: no version ran on the conversations there are: they are counted, and no question is said once", () => {
	const there = { ...atRest, cases: 0, recorded: 1 };
	const over = { ...there, phase: "ended", ended: "finished" } as const;
	expect(textOf(listed([{ ...over, questions: [] }]))).toContain(
		"no question 1 case 12 min",
	);
	expect(textOf(listed([over]))).toContain(
		"nothing better 1 case · 2 questions",
	);
	expect(textOf(listed([{ ...there, recorded: 3, questions: [] }]))).toContain(
		"no question yet 0 of 3 cases 12 min",
	);
});

test("an experiment's cases are counted in the list as at its head", () => {
	for (const count of [
		{ cases: 0, recorded: 3 },
		{ cases: 2, recorded: 3 },
		{ cases: 3, recorded: 3 },
		{ cases: 0, recorded: 3, phase: "ended", ended: "finished" },
		{ cases: 0, recorded: 0 },
	] as const) {
		const counted = { ...atRest, ...count };
		const words = casesWordsOf(counted);
		expect(textOf(listed([counted]))).toContain(`${words} · 2 questions`);
		expect(
			textOf(
				renderToStaticMarkup(
					<VersionsPanel
						experiment={counted}
						onAnswers={() => {}}
						onPlace={() => {}}
						onShown={() => {}}
						onAddress={() => {}}
					/>,
				),
			),
		).toContain(` ${words} $`);
	}
});

test("every line opens, none unfolds; two asking the same are told apart by their number (W-12)", () => {
	const html = listed(
		[
			{ ...experiment, n: 3 },
			{ ...experiment, n: 2 },
		],
		[setupAt(1)],
	);
	expect(html).not.toContain("aria-expanded");
	expect(
		html.match(/<button[^>]*data-component="ExperimentLine"/g),
	).toHaveLength(3);
	expect(html).toContain('data-line="setup:experiments/intake.yaml"');
	expect(textOf(html)).toContain("exp:3 Is the reply warmer?");
	expect(textOf(html)).toContain("exp:2 Is the reply warmer?");
});

test("with none, what to do next", () => {
	const shown = renderToStaticMarkup(
		<Experiments overview={{ experiments: [] }} onLab={() => {}} />,
	);
	expect(textOf(shown)).toBe(
		"Experiments No experiments yet Tell your agent what you want to see get better.",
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
