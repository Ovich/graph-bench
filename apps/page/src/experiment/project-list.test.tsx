// Projects with their experiments: a band each with its budget, a line an experiment with its best version and what got
// better or worse on it; when something last came in.
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment } from "./experiment.fixture";
import { Experiments } from "./experiments-screen";
import { ExperimentsInstance } from "./instance-context";
import { ProjectList } from "./project-list";
import { lastWordsOf } from "./verdict-figures";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
const NOW = Date.parse(experiment.at) + 12 * 60_000;

test("each project in a band with its budget; each experiment its best version, what got better and what worse, when", () => {
	const html = renderToStaticMarkup(
		<ProjectList
			now={NOW}
			projects={[
				{
					key: "shop",
					name: "support-desk",
					budget: { spent: 1.84, dollars: 5 },
					experiments: [
						experiment,
						{
							n: 0,
							question: "Shorter refunds?",
							phase: "ended",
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
		"Experiment Best Results Last support-desk $1.84 of $5.00 Is the reply warmer? v3 ▲ tone ▼ length 12 min Shorter refunds? nothing better 12 min docs-search",
	);
	expect(html).toContain('style="width:36.8%"');
	expect(html).toContain('href="/open/shop#exp:1"');
	expect(html.match(/title="running"/g)).toHaveLength(1);
});

test("one under way with nothing better yet says nothing of it", () => {
	const { best: _, ...underway } = experiment;
	expect(
		renderToStaticMarkup(
			<ProjectList
				projects={[{ key: "", name: "shop", experiments: [underway] }]}
				rowOf={() => ({})}
			/>,
		),
	).not.toContain("nothing better");
});

test("a project's own page: its experiments alone, under its name and its budget; with none, what to do next", () => {
	const shown = (experiments: (typeof experiment)[]) =>
		renderToStaticMarkup(
			<ExperimentsInstance.Provider
				value={
					{
						project: { name: "support-desk" },
						spending: { spent: { total: 1.84 }, cap: { dollars: 5 } },
					} as InstanceState
				}
			>
				<Experiments overview={{ experiments }} onLab={() => {}} />
			</ExperimentsInstance.Provider>,
		);
	expect(textOf(shown([experiment]))).toContain(
		"support-desk $1.84 of $5.00 Is the reply warmer?",
	);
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
