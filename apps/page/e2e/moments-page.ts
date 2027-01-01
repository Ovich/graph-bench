// The page over an instance under a scratch HOME, its experiments answers stood in for by a fixture's; and what it cuts.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Locator, type Page, test } from "@playwright/test";
import type { ExperimentsWhole } from "../src/experiment/experiment.fixture";
import { momentAnswerOf } from "./experiment-moments";

const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

export const VIEWPORTS = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
];

/** Where a picture goes: the folder asked for, else the test's own. */
export const pictureOf = (name: string): string =>
	join(process.env.GBENCH_PICTURES ?? test.info().outputPath(), `${name}.png`);

/** One of the experiments an answer lists. */
const experimentIn = (
	listed: string | undefined,
	n: number,
): string | undefined => {
	if (!listed) return undefined;
	const { experiments } = JSON.parse(listed) as ExperimentsWhole;
	const found = experiments.find((each) => each.n === n);
	return found && JSON.stringify(found);
};

export async function openedOn(
	page: Page,
	visit: (url: string) => Promise<void>,
	/** The fixture's answer, as the test needs it. */
	asAnswered = (answer: string) => answer,
	/** What an experiments path answers; none for any other. */
	answerOf: (path: string) => unknown = momentAnswerOf,
) {
	const home = mkdtempSync(join(tmpdir(), "gbench-moments-"));
	const project = join(home, "project");
	mkdirSync(project);
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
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
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await page.route("**/api/live", (route) =>
			route.fulfill({
				contentType: "text/event-stream",
				body: 'retry: 600000\ndata: {"seq":1}\n\n',
			}),
		);
		await page.route("**/api/activity*", (route) =>
			route.fulfill({ json: [] }),
		);
		await page.route(/\/api\/(experiments|comparisons)/, (route) => {
			const { pathname } = new URL(route.request().url());
			const [, opened] = /^\/api\/experiments\/(\d+)$/.exec(pathname) ?? [];
			// one opened is the one its list draws, whole: a fixture says them once
			const answer = answerOf(opened ? "/api/experiments-listed" : pathname);
			const said = answer ? asAnswered(JSON.stringify(answer)) : undefined;
			const body = opened ? experimentIn(said, Number(opened)) : said;
			return body
				? route.fulfill({ contentType: "application/json", body })
				: route.fulfill({ status: 404, json: { error: "not found" } });
		});
		await visit(opened.data.url);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
}

/** Letters as wide as Linux draws them, on every machine: what fits there fits everywhere. Before the page is opened. */
export const drawnWide = async (page: Page) => {
	if (process.platform === "linux") return;
	await page.addInitScript(() => {
		const wider = new CSSStyleSheet();
		wider.replaceSync("* { letter-spacing: 0.25px; }");
		document.adoptedStyleSheets = [wider];
	});
};

/** What the page cuts or scrolls sideways: its boxes that scroll, and its words wider than their cell with no way to read them whole. */
export const overOf = (page: Page) =>
	page.evaluate(() => {
		const nameOf = (box: Element) =>
			`${box.closest("[data-component]")?.getAttribute("data-component")}: ${box.className} ${box.textContent?.slice(0, 40)}`;
		const over = (box: Element) => box.scrollWidth > box.clientWidth + 1;
		return [
			...(over(document.documentElement) ? ["the page"] : []),
			...[...document.querySelectorAll(".dg, .plist, [data-pane], .xp-list")]
				.filter(over)
				.map(nameOf),
			...[
				...document.querySelectorAll(
					'[data-component="VersionList"] .dg-row > *, [data-component="CriterionGrid"] .dg-row > *',
				),
			]
				.filter(over)
				.map(nameOf),
		];
	});

/** Over how many lines its words stand. */
export const linesOf = (words: Locator) =>
	words.evaluate((each) => {
		const range = document.createRange();
		range.selectNodeContents(each);
		const middles = [...range.getClientRects()].map(
			({ top, bottom }) => (top + bottom) / 2,
		);
		return Math.round((Math.max(...middles) - Math.min(...middles)) / 14) + 1;
	});
