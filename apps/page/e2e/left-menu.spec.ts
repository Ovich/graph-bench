import type { GraphState, InstanceState } from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { openedOn, pictureOf, VIEWPORTS } from "./moments-page";

// The left menu as drawn (runs-cases-waves#D21), at its least and its most, light and dark: its edge drags, keeps where it
// is let go, and pressed twice fits the longest name; no name, count or line is cut.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const graph = (
	name: string,
	runCount: number,
	more: Partial<GraphState> = {},
): GraphState => ({
	graph_id: name,
	assistant_id: name,
	name,
	state: "up",
	runCount,
	...more,
});
const calledByOrders = (count: number) => ({
	nestedRunCounts: { orders: count },
});

const stateOf = (state: InstanceState): InstanceState => ({
	...state,
	project: { ...state.project, name: "shop-bot" },
	recording: {
		on: true,
		since: new Date(Date.now() - 68 * 3_600_000).toISOString(),
		hookErrorsEarlier: { count: 910, last: "", before: "" },
	},
	servers: [
		{
			url: "app:",
			language: "js",
			up: true,
			state: "up",
			graphs: [
				graph("orders", 563),
				graph("intake", 69),
				graph("customer_reading_documents", 35),
				graph("offer", 452, calledByOrders(452)),
				graph("customer_reading", 288, {
					...calledByOrders(280),
					lastRunFailed: true,
				}),
			],
		},
		{
			url: "http://localhost:2024",
			language: "js",
			up: false,
			state: "cant-reach",
			graphs: [graph("settle_rows", 208, { state: "cant-reach" })],
		},
	],
	notAttached: [],
});

const widthOf = async (page: Page) =>
	(await page.locator(".rail").boundingBox())?.width;
/** The menu's boxes whose own words are wider than they are, and those that cut or scroll what they hold. */
const cutIn = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll(".rail *")]
			.filter((box) => box.scrollWidth > box.clientWidth + 1)
			.filter((box) => {
				const { display, overflowX } = getComputedStyle(box);
				const hasWords = [...box.childNodes].some(
					(each) =>
						each.nodeType === Node.TEXT_NODE && each.textContent?.trim(),
				);
				return display !== "inline" && (hasWords || overflowX !== "visible");
			})
			.map((box) => box.className),
	);

test("the menu's edge drags from 208 to 420 px and stays, pressed twice it fits the longest name; nothing in it is cut", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.route("**/api/state", async (route) => {
			const answer = await route.fetch();
			await route.fulfill({ json: stateOf(await answer.json()) });
		});
		await page.goto(`${url}#experiments`);
		const edge = page.locator('[data-component="MenuEdge"]');
		const dragTo = async (x: number) => {
			const box = await edge.boundingBox();
			if (!box) throw new Error("no edge");
			await page.mouse.move(box.x + box.width / 2, 300);
			await page.mouse.down();
			await page.mouse.move(x, 300, { steps: 4 });
			await page.mouse.up();
		};
		await expect(page.getByTestId("sources")).toHaveText(
			"the app · 1 server stopped",
		);
		for (const colorScheme of ["light", "dark"] as const)
			for (const viewport of VIEWPORTS) {
				await page.emulateMedia({ colorScheme });
				await page.setViewportSize(viewport);
				for (const [to, width] of [
					[100, 208],
					[900, 420],
				] as const) {
					await dragTo(to);
					expect(await widthOf(page)).toBe(width);
					expect(await cutIn(page)).toEqual([]);
					// on a line of its own, wide or narrow: nothing goes down as recording starts
					const heading = await page
						.locator(".rail-graphs-head h2")
						.boundingBox();
					const toggle = await page.getByTestId("record-toggle").boundingBox();
					expect(toggle?.y).toBeGreaterThan(
						(heading?.y ?? 0) + (heading?.height ?? 0),
					);
					await page.mouse.move(viewport.width / 2, 20);
					await page.screenshot({
						path: pictureOf(
							`menu-${width}-${viewport.width}x${viewport.height}-${colorScheme}`,
						),
					});
				}
			}
		await dragTo(300);
		await page.reload();
		await expect(edge).toHaveAttribute("aria-valuenow", "300");
		await dragTo(100);
		await edge.dblclick();
		const fitted = (await widthOf(page)) ?? 0;
		expect(fitted).toBeGreaterThan(208);
		expect(fitted).toBeLessThan(420);
		const longest = page
			.getByTestId("sidebar-graph-customer_reading_documents")
			.locator(".gname");
		const inTwoLines = (await longest.boundingBox())?.height ?? 99;
		expect(inTwoLines).toBeLessThan(24);
		await edge.press("ArrowRight");
		expect(await widthOf(page)).toBe(fitted + 16);
	});
});
