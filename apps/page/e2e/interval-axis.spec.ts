import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { seededExperiment } from "./seeded-experiment";

// The interval graphs are read down their column: on every row no change and both ends of the track stand at one x;
// in a version's criteria and in the list of versions. The interval's two numbers stay over the graph and apart, wherever it is. GBENCH_AXIS_PICTURES names a folder the pictures of both are kept in.
const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");
const SIZES = [
	{ width: 1536, height: 730 },
	{ width: 1920, height: 950 },
];
/** Where an interval can end, in % of the scale: a narrow one in the middle, at either end, the whole of it. */
const ENDS = [
	[49, 50],
	[0, 2],
	[98, 100],
	[0, 100],
] as const;

/** Four questions more than the seeded two, v1 better on the first and worse on others, v2 worse; the original against itself. */
const severalQuestions = seededExperiment
	// a conversation a case: six are what an interval takes
	.replace(
		'taskId: "t-" + name,',
		'taskId: "t-" + name, thread: "talk-" + name,',
	)
	.replace(
		'const asked = [{ name: "clear"',
		`const pairwise = (name, more = {}) => ({ name, asks: "Which is more " + name + "?", grader: "pairwise", nodes: ["callModel"], ...more });
const asked = [{ name: "clear"`,
	)
	.replace(
		'{ name: "short", asks',
		'pairwise("exact"), pairwise("friendly"), pairwise("complete", { guardrail: true }), pairwise("polite", { guardrail: true }), { name: "short", asks',
	)
	.replace("better: [asked[0]]", "better: asked.slice(0, 3)")
	.replace("mustNotWorsen: [asked[1]]", "mustNotWorsen: asked.slice(3)")
	.replace(
		"const read = {",
		`records.versions.put({ name: "v2", ref: "longer", commit: committed("say it at length"), worktree: process.cwd(), why: "a longer answer", original: false });
const read = {`,
	)
	.replace(
		"asked: { v1: { waves: [{ at, cases, replays: 4 }] } }",
		"asked: { v1: { waves: [{ at, cases, replays: 4 }] }, v2: { waves: [{ at, cases, replays: 4 }] } }",
	)
	.replace(
		'versions: ["original", "v1"], original',
		'versions: ["original", "v1", "v2"], original',
	)
	.replace(
		'["v1", "Six words."]]',
		'["v1", "Six words."], ["v2", "Counting them one after the other there are six words in this one, all told."]]',
	)
	.replace(
		/const drawn = [\s\S]*?Compare\.readJudgesNow\(records\);/,
		`const drawnFor = (a, b, pickOf) => {
	const drawn = Compare.drawn({ records }, judgedOf(records, experiment), { a, b });
	for (const { path, answers } of drawn.setup.files) {
		const text = readFileSync(path, "utf8");
		const name = /^criterion: (\\w+)/m.exec(text)[1];
		const pairs = [...new Set(text.match(/\\bp-[0-9a-f]{8}\\b/g))];
		// which side is the version's is drawn: read back from what it wrote
		const sideOf = (pair) => {
			const said = text.slice(text.lastIndexOf(pair + "\\n"));
			return /output A:\\n\\s+[^\\n]*(Six words\\.|Counting them)/.test(said.slice(0, said.indexOf("output B:"))) ? "A" : "B";
		};
		writeFileSync(answers, pairs.map((pair, n) => JSON.stringify({ pair, read: "whole", why: "as asked", pick: pickOf(name, sideOf(pair), n) })).join("\\n"));
	}
	Compare.readJudgesNow(records);
	return drawn;
};
const other = (side) => (side === "A" ? "B" : "A");
drawnFor("original", "original", (_, __, n) => (n % 3 ? "A" : "B"));
drawnFor("original", "v2", (_, side) => other(side));
const drawn = drawnFor("original", "v1", (name, side, n) => name === "clear" ? side : name === "friendly" ? "tie" : name === "complete" ? (n % 3 ? side : other(side)) : other(side));`,
	);

interface RowPlaces {
	row: string;
	zero: number;
	start: number;
	end: number;
}

/** In the page: where each row's graph stands. */
const placesIn = (grid: Locator): Promise<RowPlaces[]> =>
	grid.evaluate((element) =>
		[...element.querySelectorAll('[data-component="IntervalPlot"]')].map(
			(track) => {
				const { left, right } = track.getBoundingClientRect();
				const row = track.closest("[data-line]") as HTMLElement | null;
				const round = (x: number) => Math.round(x * 10) / 10;
				return {
					row: row?.dataset.line ?? "",
					zero: round((left + right) / 2),
					start: round(left),
					end: round(right),
				};
			},
		),
	);

/** Each edge at one x down the rows, within what a browser rounds. */
function expectOneAxis(places: RowPlaces[], where: string) {
	for (const edge of ["zero", "start", "end"] as const) {
		const at = places.map((each) => each[edge]);
		if (!at.length) continue;
		expect
			.soft(
				Math.max(...at) - Math.min(...at),
				`${where}: ${edge} at ${[...new Set(at)].join(", ")}`,
			)
			.toBeLessThanOrEqual(0.2);
	}
}

/** The numbers of the rows, the interval set to go from one place of the scale to another, that leave the graph or stand
 * on one another. */
const numbersOut = (grid: Locator, from: number, to: number) =>
	grid.evaluate(
		(element, [low, high]) =>
			[...element.querySelectorAll<HTMLElement>(".interval-graph")].flatMap(
				(graph) => {
					const [one, other] = [
						...graph.querySelectorAll<HTMLElement>(".interval-end"),
					];
					if (!one || !other) return ["no numbers"];
					one.textContent = "−100";
					other.textContent = "+100";
					one.style.setProperty("--at", `${low}%`);
					other.style.setProperty("--at", `${high}%`);
					/** No box around the graph, up to its row, cuts what stands over it. */
					const isWhole = (within: HTMLElement, box: DOMRect): boolean => {
						const isRow = within.matches(".dg-row");
						const cuts =
							isRow || getComputedStyle(within).overflowY !== "visible";
						if (cuts && box.top < within.getBoundingClientRect().top)
							return false;
						return (
							isRow ||
							!within.parentElement ||
							isWhole(within.parentElement, box)
						);
					};
					const [a, b, all] = [one, other, graph].map((each) =>
						each.getBoundingClientRect(),
					) as [DOMRect, DOMRect, DOMRect];
					return a.left >= all.left - 0.5 &&
						b.right <= all.right + 0.5 &&
						a.right <= b.left &&
						isWhole(graph, a)
						? []
						: [
								`${a.left}–${a.right}, ${b.left}–${b.right} in ${all.left}–${all.right}`,
							];
				},
			),
		[from, to],
	);

async function pictured(page: Page, part: Locator, name: string) {
	const folder = process.env.GBENCH_AXIS_PICTURES;
	if (!folder) return;
	for (const theme of ["dark", "light"] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.evaluate((each) => {
			document.documentElement.dataset.theme = each;
		}, theme);
		await part.screenshot({ path: join(folder, `${name}-${theme}.png`) });
	}
}

test("every interval graph stands on one axis: a version's criteria and the list of versions; its numbers over it, apart", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const home = mkdtempSync(join(tmpdir(), "gbench-axis-"));
	const project = join(home, "project");
	mkdirSync(project);
	const ran = (...args: string[]) =>
		spawnSync("bun", args, {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_HOME: join(home, "bench-home"),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	const seeded = ran(
		"-e",
		`const { Records } = await import(${JSON.stringify(join(root, "apps/gbench/src/records"))});
const records = Records.open(process.cwd(), { clock: () => new Date() });
${severalQuestions}
records.close();`,
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	try {
		const opened = JSON.parse(ran(entry, "--json").stdout) as {
			data: { url: string };
		};
		const criteria = page.locator('[data-component="CriterionGrid"]');
		const versions = page.locator('[data-component="VersionList"]');
		for (const size of SIZES) {
			const at = `${size.width}x${size.height}`;
			await page.setViewportSize(size);
			await page.goto(opened.data.url);
			await page.getByTestId("experiments-entry").click();
			await page.getByTestId("experiment-line-1").click();
			await page.getByTestId("version-v1").click();
			const tracks = criteria.locator('[data-component="IntervalPlot"]');
			await expect(tracks).toHaveCount(6);
			await expect(
				versions.locator('[data-component="IntervalPlot"]'),
			).toHaveCount(3);
			await pictured(page, criteria, `criteria-${at}`);
			await pictured(page, versions, `versions-${at}`);
			expectOneAxis(await placesIn(versions), `versions ${at}`);
			expectOneAxis(await placesIn(criteria), `criteria ${at}, as judged`);
			for (const [low, high] of ENDS)
				expect
					.soft(
						await numbersOut(criteria, low, high),
						`criteria ${at}, from ${low} to ${high} %`,
					)
					.toEqual([]);
		}
	} finally {
		ran(entry, "--stop");
	}
});
