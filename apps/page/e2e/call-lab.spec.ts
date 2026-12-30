import type { LabColumn, LabPage } from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { COLUMN, EDITED, LABS } from "../src/lab/lab.fixture";
import { openedOn, pictureOf, VIEWPORTS } from "./moments-page";

// The call labs (prototype `call-lab`): the list and one lab, one column or two, at the two sizes that decide and a
// phone's width, light and dark. The lab's reads and its Run are stood in for with made-up labs.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const PHONE = { width: 390, height: 844 };
const THEMES = ["light", "dark"] as const;

/** What the bench answers, changed by the test as it goes. */
function benchOfLabs() {
	const bench = {
		page: { name: "lighthouse", columns: [COLUMN] } as LabPage,
		asked: [] as { of: string; n: number }[],
		copied: [] as string[],
		refused: undefined as string | undefined,
	};
	const routes = async (page: Page) => {
		await page.route("**/api/labs", (route) => route.fulfill({ json: LABS }));
		await page.route("**/api/labs/*", (route) =>
			route.request().url().endsWith("/gone")
				? route.fulfill({ status: 404, body: "no lab gone" })
				: route.fulfill({ json: bench.page }),
		);
		await page.route("**/api/labs/*/copy?*", (route) => {
			bench.copied.push(new URL(route.request().url()).search);
			return route.fulfill({
				json: { sendable: true, headers: {}, body: {}, added: [] },
			});
		});
		await page.route("**/api/labs/*/run", (route) => {
			if (bench.refused)
				return route.fulfill({ status: 409, json: { stop: bench.refused } });
			const ask = route.request().postDataJSON() as { of: string; n: number };
			bench.asked.push(ask);
			return route.fulfill({ json: { started: ask.n } });
		});
	};
	return { bench, routes };
}

const withAnswers = (column: LabColumn, answers: LabColumn["answers"]) => ({
	...column,
	answers: [...column.answers, ...answers],
});

/** Parts that scroll sideways. */
const sideways = (page: Page) =>
	page.evaluate(() =>
		[
			document.scrollingElement as Element,
			...document.querySelectorAll(
				".main, .clab, .clab-context, .clab-answers, .clab-context .xb, .clab-ans, .xpcard, .clab .jv-tree",
			),
		]
			.filter((each) => each.scrollWidth > each.clientWidth + 1)
			.map(
				(each) =>
					`${each.className}: ${each.scrollWidth} > ${each.clientWidth}`,
			),
	);

/** Where each row of the first and the second column starts. */
const rows = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll(".clab-one")].map((one) =>
			[...one.children].map((part) =>
				Math.round(part.getBoundingClientRect().top),
			),
		),
	);

const heightOfContext = async (page: Page) =>
	(await page.locator(".clab-context").first().boundingBox())?.height ?? 0;

test("the list by day, one lab, and two columns that stay level; the divider; a Run; what is open stays", async ({
	page,
}) => {
	test.setTimeout(180_000);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(String(error)));
	page.on("console", (said) => {
		// the 404 and the 409 asked for below are the browser's own lines
		if (said.type() === "error" && !/status of (404|409)/.test(said.text()))
			errors.push(said.text());
	});
	const { bench, routes } = benchOfLabs();
	await openedOn(page, async (url) => {
		await routes(page);
		const open = async (hash: string) => {
			await page.goto("about:blank");
			await page.goto(`${url}#${hash}`);
		};
		const pictures = async (state: string) => {
			for (const viewport of [...VIEWPORTS, PHONE])
				for (const colorScheme of THEMES) {
					await page.setViewportSize(viewport);
					await page.emulateMedia({ colorScheme });
					await page.waitForTimeout(150);
					const at = `${state} ${viewport.width} ${colorScheme}`;
					expect(await sideways(page), at).toEqual([]);
					await page.screenshot({
						path: pictureOf(`lab-${state}-${viewport.width}-${colorScheme}`),
					});
				}
			await page.setViewportSize(VIEWPORTS[1] as (typeof VIEWPORTS)[number]);
		};
		await page.setViewportSize(VIEWPORTS[1] as (typeof VIEWPORTS)[number]);

		await open("labs:");
		const list = page.locator('[data-component="LabsList"]');
		await expect(list).toContainText("Today");
		await expect(list).toContainText("answer_reader, write_title");
		await pictures("list");
		await list.getByText("lighthouse", { exact: true }).click();

		const blocks = page.getByTestId("call-block");
		await expect(blocks).toHaveCount(COLUMN.blocks.length);
		await expect(page.locator("details.xb[open]")).toHaveCount(1);
		await expect(page.locator('[data-component="OneCall"]')).toHaveCount(1);
		await pictures("one");

		// Copy ↑ from a tool's block asks for this column's body
		await blocks.first().getByTestId("copy-up-to").click();
		await expect
			.poll(() => bench.copied)
			.toEqual(["?of=recorded&block=tools%5B0%5D"]);

		// the edit comes beside by itself, the first column as it was
		await blocks.nth(1).locator("summary").first().click();
		bench.page = { name: "lighthouse", columns: [COLUMN, EDITED] };
		const columns = page.locator('[data-component="OneCall"]');
		await expect(columns).toHaveCount(2, { timeout: 10_000 });
		await expect(columns.first().locator("details.xb[open]")).toHaveCount(2);
		await expect(columns.nth(1)).toContainText("edited · v:lighthouse-2");

		const level = async (state: string) => {
			const [left, right] = await rows(page);
			expect(left, state).toEqual(right);
		};
		await level("as it opens");
		const closed = columns
			.first()
			.locator('[data-component="ContextBlocks"] details.xb:not([open])');
		while (await closed.count())
			await closed.first().locator("summary").first().click();
		await level("blocks open on one side");
		await columns.first().locator(".clab-set summary").click();
		await level("settings open on one side");
		await columns.first().getByRole("button", { name: "open all" }).click();
		await level("answers open on one side");
		await pictures("two-open");
		await columns.first().locator(".clab-set summary").click();

		// the divider, by the keyboard, and back
		const divider = page.getByRole("separator", {
			name: "between the context and the answers",
		});
		const before = await heightOfContext(page);
		await divider.focus();
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("ArrowDown");
		expect(await heightOfContext(page)).toBeCloseTo(before + 80, -1);
		await level("divider moved");
		await divider.dblclick();
		expect(await heightOfContext(page)).toBeCloseTo(before, 0);

		// a Run: asked of this column alone, its answers shown as they land; what was scrolled stays
		const context = columns.first().locator(".clab-context");
		await context.evaluate((each) => {
			each.scrollTop = 120;
		});
		const run = columns.first().locator(".go");
		await run.click();
		await expect.poll(() => bench.asked).toEqual([{ of: "recorded", n: 3 }]);
		await expect(run).toHaveText("Running…");
		bench.page = {
			name: "lighthouse",
			columns: [
				withAnswers(COLUMN, [{ name: "run 2", status: "sending", parts: [] }]),
				EDITED,
			],
		};
		await expect(columns.first()).toContainText("answering…", {
			timeout: 10_000,
		});
		bench.page = {
			name: "lighthouse",
			columns: [
				withAnswers(COLUMN, [
					{
						name: "run 2",
						status: "failed",
						parts: [],
						error: "status 529 · overloaded",
					},
					{
						name: "run 3",
						status: "answered",
						parts: [
							{
								type: "tool_use",
								name: "find_book",
								input: { title: "the lighthouse" },
							},
						],
					},
				]),
				EDITED,
			],
		};
		await expect(columns.first()).toContainText("tool_use · find_book", {
			timeout: 10_000,
		});
		await expect(run).toHaveText("Run 3 times");
		expect(await context.evaluate((each) => each.scrollTop)).toBe(120);
		await expect(columns.first().locator("details.xb[open]")).toHaveCount(
			COLUMN.blocks.length,
		);

		// refused, in the bench's words, where the price stood
		bench.refused =
			"3 runs could pass today's budget: $0.01 left of $30.00. Tell your agent how much more it may spend today.";
		await columns.nth(1).locator(".go").click();
		await expect(columns.nth(1).getByRole("status")).toContainText(
			"could pass today's budget",
		);
		await pictures("two-ran");

		// raw, over the context and over the answers
		await columns.first().getByRole("button", { name: "raw" }).first().click();
		await columns
			.first()
			.locator('[data-component="RunLine"]')
			.getByRole("button", { name: "raw" })
			.click();
		await pictures("raw");

		await open("lab:gone");
		await expect(page.getByTestId("lab-missing")).toContainText("No lab gone");
		expect(errors).toEqual([]);
	});
});

const BUDGET_WORDS =
	"3 runs could pass today's budget: $0.01 left of $30.00. Tell your agent how much more it may spend today.";
const SENDING = { name: "run 2", status: "sending" as const, parts: [] };

test("a long context: the title of the block being read stays in sight, shaded; closed from there, the reader stays at that block", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const { bench, routes } = benchOfLabs();
	const blocks = COLUMN.blocks.map((each) =>
		each.address === "system[0]"
			? { ...each, text: "A rule of the library.\n".repeat(200) }
			: each,
	);
	bench.page = { name: "lighthouse", columns: [{ ...COLUMN, blocks }] };
	await openedOn(page, async (url) => {
		await routes(page);
		for (const viewport of [...VIEWPORTS, PHONE]) {
			await page.setViewportSize(viewport);
			await page.goto("about:blank");
			await page.goto(`${url}#lab:lighthouse`);
			const block = page.locator(".clab-context .xb", {
				hasText: "system[0]",
			});
			const title = block.locator("summary");
			await title.locator("b").click();
			await block.locator("pre").evaluate((text) => {
				let box = text.parentElement as HTMLElement;
				while (
					box.scrollHeight <= box.clientHeight + 1 ||
					getComputedStyle(box).overflowY !== "auto"
				)
					box = box.parentElement as HTMLElement;
				box.scrollTop +=
					text.getBoundingClientRect().top -
					box.getBoundingClientRect().top +
					900;
			});
			await expect(title).toBeInViewport({ ratio: 0.9 });
			// what is under the pointer there is the title, not the text or a bar over it
			expect(
				await title.evaluate((each) => {
					const { left, top, height } = each.getBoundingClientRect();
					return each.contains(
						document.elementFromPoint(left + 20, top + height / 2),
					);
				}),
			).toBe(true);
			const shades = await block.evaluate((each) => [
				getComputedStyle(each.querySelector("summary") as Element)
					.backgroundColor,
				getComputedStyle(each.closest(".xc") as Element).backgroundColor,
			]);
			expect(shades[0]).not.toBe(shades[1]);
			await title.locator("b").click();
			await expect(block).not.toHaveAttribute("open");
			await expect(title).toBeInViewport({ ratio: 0.9 });
		}
	});
});

test("the run count is what was typed; a Run's line never moves the answers; the keyboard keeps its place", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const { bench, routes } = benchOfLabs();
	await openedOn(page, async (url) => {
		await routes(page);
		await page.setViewportSize(VIEWPORTS[1] as (typeof VIEWPORTS)[number]);
		await page.goto(`${url}#labs:`);

		// from the list to the lab and back, by the keyboard
		const row = page.getByTestId("lab-row-lighthouse");
		await row.focus();
		await page.keyboard.press("Enter");
		await expect(page.locator(".lab-crumbs .lab-link")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(row).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.locator(".lab-crumbs .lab-link")).toBeFocused();

		// the count: cleared and typed again, it is what was typed
		const field = page.getByLabel("how many times");
		const go = page.locator(".go");
		await field.focus();
		await page.keyboard.press("Control+a");
		await page.keyboard.press("Backspace");
		await expect(field).toHaveValue("");
		await expect(go).toBeDisabled();
		await page.keyboard.type("12");
		await expect(field).toHaveValue("12");
		await expect(go).toHaveText("Run 12 times");
		await page.keyboard.press("Control+a");
		await page.keyboard.type("60");
		await expect(field).toHaveValue("60");
		await expect(go).toBeDisabled();
		await expect(go).toHaveText("Run");
		await page.keyboard.press("Control+a");
		await page.keyboard.press("Backspace");
		await field.blur();
		await expect(field).toHaveValue("6");

		// a pair: what the line says never moves the answers, and a Run under way says only that
		const pair = (stop?: string, answers: LabColumn["answers"] = []) => ({
			name: "lighthouse",
			columns: [COLUMN, { ...withAnswers(EDITED, answers), stop }],
		});
		bench.page = pair();
		const columns = page.locator('[data-component="OneCall"]');
		await expect(columns).toHaveCount(2, { timeout: 10_000 });
		const tops = () =>
			page
				.locator(".clab-answers")
				.evaluateAll((all) =>
					all.map((each) => Math.round(each.getBoundingClientRect().top)),
				);
		const before = await tops();
		expect(before[0]).toBe(before[1]);
		bench.page = pair(BUDGET_WORDS);
		const said = columns.nth(1).getByRole("status");
		await expect(said).toHaveText(BUDGET_WORDS, { timeout: 10_000 });
		expect(await tops()).toEqual(before);
		expect(
			await said.evaluate((each) => each.scrollWidth <= each.clientWidth),
		).toBe(true);
		await page.screenshot({ path: pictureOf("lab-stopped-1536") });
		bench.page = pair(BUDGET_WORDS, [SENDING]);
		await expect(columns.nth(1).locator(".go")).toHaveText("Running…", {
			timeout: 10_000,
		});
		await expect(said).toHaveCount(0);
		await expect(columns.nth(1).locator(".clab-run")).not.toContainText(
			"about $",
		);
		expect(await tops()).toEqual(before);
		await page.screenshot({ path: pictureOf("lab-running-1536") });
	});
});
