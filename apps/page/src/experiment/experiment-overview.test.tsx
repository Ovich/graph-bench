// The Overview and the navigation (ideas-and-judge#1265): what waits for the person first, then by time, every word kept;
// the left panel holds no sentence.
import { expect, test } from "bun:test";
import type { ExperimentDetail, ExperimentIdea } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ExperimentNav } from "./experiment-nav";
import { ExperimentOverview } from "./experiment-overview";
import { ideaTitleOf, sentenceOf } from "./idea-parts";

const at = (minute: number) =>
	`2026-12-12T10:${String(minute).padStart(2, "0")}:00.000Z`;

const idea = (
	variant: string,
	minute: number,
	rest: Partial<ExperimentIdea>,
): ExperimentIdea => ({
	why: `why ${variant}`,
	at: at(minute),
	cases: [{ variant, lab: variant, rounds: [] }],
	...rest,
});

const ideas = [
	idea("sent-2", 50, { status: "sending" }),
	idea("call-2", 40, {
		standing: "your call",
		found: "right on 10 of 10",
		proposed: "keep",
		nextMove: "the long thread",
	}),
	idea("mine-2", 20, {
		standing: "dropped",
		found: "warmest of the four",
		proposed: "keep",
		words: { words: "too slow to read", at: at(21) },
	}),
	idea("own-2", 10, {
		standing: "next",
		found: "8 of 10",
		judged: "self-judged",
		asked: [{ question: "Names too?", words: "yes, all", at: at(12) }],
	}),
];

const experiment = {
	personWords: [
		{ on: "answer", words: "look at long threads", at: at(15) },
		{ on: "answer", words: "yes", asked: "go on?", at: at(16) },
	],
} as unknown as ExperimentDetail;

test("the Overview: the person's call first, then newest first, steering where it came, an answer to a question left out", () => {
	const html = renderToStaticMarkup(
		<ExperimentOverview
			experiment={experiment}
			ideas={ideas}
			onOpen={() => {}}
		/>,
	);
	const order = [
		"why call-2",
		"why sent-2",
		"why mine-2",
		"look at long threads",
		"why own-2",
	].map((words) => html.indexOf(words));
	expect(order.every((each) => each >= 0)).toBe(true);
	expect(order).toEqual([...order].sort((a, b) => a - b));
	expect(html).not.toContain("go on?");
	expect(html).toContain("asked: Names too? you: “yes, all”");
	expect(html).toContain(
		"The agent proposes <b>keep</b>. Then: the long thread.",
	);
	expect(html).toContain("<em>agent proposed keep</em>");
	expect(html).toContain(">sending</span>");
	expect(html.match(/self-judged<\/span>/g)).toHaveLength(1);
	// no variant name: an entry opens its idea
	expect(html).not.toContain(">call-2<");
});

test("the navigation: one line per idea, no sentence, a dot for an idea with no verdict, the opened one marked", () => {
	const html = renderToStaticMarkup(
		<ExperimentNav
			ideas={ideas}
			opened={ideas[1]}
			onOverview={() => {}}
			onOpen={() => {}}
		/>,
	);
	for (const words of ["why ", "10 of 10", "too slow"])
		expect(html).not.toContain(words);
	expect(html).toContain('class="xdot live" role="img" aria-label="sending"');
	expect(html.match(/aria-current="true"/g)).toHaveLength(1);
	expect(html).toContain(">call-2<");
});

test("a baseline is named by its lab; a stop is added only where the agent's words have none", () => {
	const baseline = idea("kickoff", 5, { standing: "baseline", why: undefined });
	baseline.cases[0]?.rounds.push({ baseline: true } as never);
	expect(ideaTitleOf(baseline)).toBe("The recorded call · kickoff");
	expect(sentenceOf("8 of 10")).toBe("8 of 10.");
	expect(sentenceOf("8 of 10.")).toBe("8 of 10.");
});
