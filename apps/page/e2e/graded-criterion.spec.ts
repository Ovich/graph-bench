import { expect, type Locator, test } from "@playwright/test";
import {
	drawnWide,
	openedOn,
	overOf,
	pictureOf,
	VIEWPORTS,
} from "./moments-page";
import { numberOf, partAnswerOf } from "./part-of-the-cases";

// A graded criterion beside the others: in a part of its own, on the scale it was graded on, at the two sizes that decide,
// light and dark. The answers are stood in for, one criterion of theirs copied as a graded one.
type Answer = Record<string, unknown>;

const NAME = "answers it well";
const ASKED = {
	name: NAME,
	grader: "single",
	asks: "How well does the reply answer?",
	scale: [
		"says nothing",
		"says little",
		"answers",
		"answers whole",
		"nothing left to ask",
	],
};
const JUDGED = {
	reading: NAME,
	grader: "single",
	standing: "better",
	sides: { a: 3.41, b: 4.02 },
	difference: { value: 0.61, low: 0.33, high: 0.89 },
};

/** Every list of criteria, or of their verdicts, with the graded one after its first. */
function withGrade(answer: unknown): unknown {
	if (Array.isArray(answer)) {
		const all = answer.map(withGrade);
		const first = all[0] as Answer | undefined;
		if (!first || typeof first !== "object" || !("grader" in first)) return all;
		const { winRate, guardrail, spread, ...its } = first;
		return [
			first,
			{
				...its,
				...("reading" in first ? JUDGED : ASKED),
				...(spread ? { spread: { low: -0.25, high: 0.25 } } : {}),
			},
			...all.slice(1),
		];
	}
	if (!answer || typeof answer !== "object") return answer;
	return Object.fromEntries(
		Object.entries(answer).map(([key, value]) => [
			key,
			key === "answers" && value && typeof value === "object"
				? { ...(value as Answer), [NAME]: { mean: 3.41, of: 48 } }
				: withGrade(value),
		]),
	);
}

/** In pixels, how far a mark stands from its grade, the farthest of them. */
const offIn = (grid: Locator) =>
	grid.evaluate((box) => {
		const middlesOf = (which: string) =>
			[...box.querySelectorAll(which)].map((each) => {
				const { left, width } = each.getBoundingClientRect();
				return left + width / 2;
			});
		const scale = middlesOf(".grade-scale > span");
		return Math.max(
			...middlesOf(".grade-plot u").map((mark, n) =>
				Math.abs(mark - (scale[n % scale.length] ?? 0)),
			),
		);
	});

test("a graded criterion stands apart, its grades on a line from 1 to 5; nothing cut", async ({
	page,
}) => {
	test.setTimeout(60_000);
	await drawnWide(page);
	await openedOn(
		page,
		async (url) => {
			for (const viewport of VIEWPORTS) {
				await page.setViewportSize(viewport);
				await page.goto(`${url}#exp:${numberOf("eight")}/v1`);
				const at = `${viewport.width}`;
				const grid = page
					.getByTestId("panel-version")
					.locator('[data-component="CriterionGrid"]');
				const row = grid.locator(`[data-line="${NAME}"]`);
				await expect(row, at).toContainText("clearly better");
				await expect(row, at).toContainText("+0.60");
				await expect(grid.locator(".dg-heads"), at).toHaveText(
					"Graded 1 to 512345",
				);
				await expect(page.locator('[data-component="GradeHint"]')).toHaveCount(
					0,
				);
				await expect.poll(() => offIn(grid), { message: at }).toBeLessThan(1);
				await expect.poll(() => overOf(page), { message: at }).toEqual([]);
				for (const colorScheme of ["light", "dark"] as const) {
					await page.emulateMedia({ colorScheme });
					await page.screenshot({
						path: pictureOf(`graded-${viewport.width}-${colorScheme}`),
					});
				}
				await row.locator(".interval-cell").hover();
				await expect(
					page.locator('[data-component="IntervalTip"]'),
				).toContainText("3.40 → 4.00 of 5, +0.60 clearly better");
				await page.screenshot({
					path: pictureOf(`graded-tip-${viewport.width}`),
				});
				await page.mouse.move(0, 0);
				// the list of versions, that criterion chosen over its chart
				const list = page.locator('[data-component="VersionList"]');
				await list.getByLabel("Criterion the chart shows").selectOption(NAME);
				await expect(
					page.getByTestId("version-v1").locator(".version-chart"),
				).toHaveAttribute("title", /3\.40 → 4\.00 of 5, clearly better/);
				await expect.poll(() => offIn(list), { message: at }).toBeLessThan(1);
				await page.screenshot({
					path: pictureOf(`graded-list-${viewport.width}`),
				});
			}
		},
		(answer) => JSON.stringify(withGrade(JSON.parse(answer))),
		partAnswerOf,
	);
});

test("the original's own grade: its average of 5, on the same scale, with how far chance alone moves it", async ({
	page,
}) => {
	test.setTimeout(60_000);
	await drawnWide(page);
	await openedOn(
		page,
		async (url) => {
			for (const viewport of VIEWPORTS) {
				await page.setViewportSize(viewport);
				await page.goto(`${url}#exp:1/original`);
				const at = `${viewport.width}`;
				const grid = page
					.getByTestId("panel-version")
					.locator('[data-component="CriterionGrid"]');
				const row = grid.locator(`[data-line="${NAME}"]`);
				await expect(row, at).toContainText("3.40 of 5");
				await expect(
					row.locator('[data-component="GradePlot"] em'),
				).toHaveCount(1);
				await expect(row.locator('[data-component="NoiseBand"]')).toHaveCount(
					1,
				);
				await expect.poll(() => offIn(grid), { message: at }).toBeLessThan(1);
				await expect.poll(() => overOf(page), { message: at }).toEqual([]);
				await row.locator(".interval-cell").hover();
				await expect(
					page.locator('[data-component="IntervalTip"]'),
				).toContainText(/3\.40 of 5 on average.*−0\.25 to \+0\.25 of a grade/);
				await page.screenshot({
					path: pictureOf(`graded-original-${viewport.width}`),
				});
				await page.mouse.move(0, 0);
			}
		},
		(answer) => JSON.stringify(withGrade(JSON.parse(answer))),
	);
});
