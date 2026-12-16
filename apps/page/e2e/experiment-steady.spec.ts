import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// What the human reads stays put while the agent works (field, 2026-12-14): an experiment open, an idea of it opened and
// scrolled, a call folded; thirty labs are imported for it at about one per second, then sent. Watched from inside the
// page, ten times a second: the address, the idea, the open calls and the place read never change.
// Needs the examples' stand-in only (GBENCH_STUB; the key is the placeholder): no real model call.
const stub = process.env.GBENCH_STUB;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const IMPORTS = 30;
const WHY =
	"a shorter summary, with every name, every date and every figure kept as written (six)";

const requestOf = (text: string) =>
	JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 60,
		system: [{ type: "text", text: "You write a short summary." }],
		messages: [{ role: "user", content: text }],
	});

test("labs imported and sent for the open experiment never move what the human reads", async ({
	page,
}) => {
	test.skip(!stub, "the stand-in is not served: set GBENCH_STUB");
	expect(new URL(stub as string).hostname).toBe("127.0.0.1");
	test.setTimeout(240_000);
	const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-steady-"));
	const gbench = (...args: string[]) =>
		new Promise<{ exit: number | null; said: string }>((done) => {
			const ran = spawn("bun", [entry, ...args], {
				cwd: scratch,
				windowsHide: true,
				env: {
					...process.env,
					HOME: scratch,
					USERPROFILE: scratch,
					GBENCH_NO_HUB: "1",
					GBENCH_ANTHROPIC_BASE_URL: stub,
					GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
				},
			});
			let said = "";
			for (const out of [ran.stdout, ran.stderr])
				out.on("data", (words) => {
					said += words;
				});
			ran.on("close", (exit) => done({ exit, said }));
		});
	const ok = async (...args: string[]) => {
		const { exit, said } = await gbench(...args);
		expect(exit, said).toBe(0);
		return said;
	};
	const imported = async (name: string, tag: string) => {
		writeFileSync(join(scratch, `${name}.json`), requestOf(`case ${name}`));
		await ok(
			"lab",
			"--from-request",
			`${name}.json`,
			"--as",
			name,
			"--tag",
			tag,
		);
	};
	try {
		const said = await ok("--json");
		const { data } = JSON.parse(said) as { data: { url: string } };
		const cases = ["rome", "oslo", "lima", "kyoto", "porto", "cairo"];
		for (const name of cases) await imported(name, "cases");
		writeFileSync(
			join(scratch, "mandate.json"),
			JSON.stringify({
				good: "every fact kept",
				read: ["response.content[0].text"],
				budget: 5,
				baseline: "w",
				cases: 1,
				self_check: false,
				involve: "at-end",
			}),
		);
		await ok(
			"experiment",
			"Does a shorter summary keep every fact?",
			"--mandate",
			"mandate.json",
			"--agreed",
			"go",
		);
		await ok("resend", "--tag", "cases", "--n", "2");
		for (const name of cases)
			await ok(
				"resend",
				name,
				"--set",
				"params.json:max_tokens=40",
				"--why",
				WHY,
				"--n",
				"2",
			);

		await page.setViewportSize({ width: 1440, height: 700 });
		await page.goto(data.url);
		const idea = page.getByTestId("version-row").filter({ hasText: /^v1/ });
		await idea.click();
		const calls = page.getByTestId("opened-idea").getByTestId("idea-call");
		await expect(calls).toHaveCount(cases.length);
		// the third call opened, read from its middle
		await calls.nth(2).locator(".cs-head").click();
		await expect(calls.nth(2).getByTestId("reply").first()).toBeVisible();
		await calls.nth(2).getByTestId("reply").first().scrollIntoViewIfNeeded();
		await page.evaluate(() => {
			const seen: string[] = [];
			const look = () => {
				const pane = document.querySelector('[data-testid="opened-idea"]');
				const open = pane?.querySelector(".callsec.open");
				seen.push(
					JSON.stringify({
						hash: location.hash,
						title: document.querySelector(".insp-head span")?.textContent,
						open: [...(pane?.querySelectorAll(".callsec.open") ?? [])].map(
							(each) => each.querySelector(".cs-name")?.textContent,
						),
						at: Math.round(open?.getBoundingClientRect().top ?? -1),
					}),
				);
			};
			look();
			setInterval(look, 100);
			(globalThis as unknown as { seen: string[] }).seen = seen;
		});

		// the agent quiet, its dot is still; each act leaves a ring, at most one a second
		const beat = async () =>
			Number(
				await page
					.getByTestId("activity")
					.getByTestId("pulse")
					.getAttribute("data-beat"),
			);
		await page.waitForTimeout(1_500);
		const still = await beat();
		await page.waitForTimeout(3_000);
		expect(await beat()).toBe(still);

		for (let made = 0; made < IMPORTS; made++) {
			await Promise.all([
				imported(`judge_${made}`, "judge"),
				page.waitForTimeout(1_000),
			]);
		}
		const rings = (await beat()) - still;
		expect(rings).toBeGreaterThan(IMPORTS / 2);
		expect(rings).toBeLessThanOrEqual(IMPORTS * 2);
		await expect(page.getByTestId("activity-last")).toContainText(
			`exp:1 ×${IMPORTS}`,
		);
		await ok("resend", "--tag", "judge", "--n", "1");
		await expect(page.getByTestId("experiments-screen")).toContainText(
			`${cases.length * 4 + IMPORTS}`,
		);
		const seen = await page.evaluate(() => [
			...new Set((globalThis as unknown as { seen: string[] }).seen),
		]);
		expect(seen).toHaveLength(1);

		// the version that is read is sent again on each of its calls, each in turn its newest: the pane stays the one it
		// was, its call open, and what was changed is not read again
		const contexts: string[] = [];
		page.on("request", (request) => {
			if (request.url().includes("/context")) contexts.push(request.url());
		});
		const reading = calls.nth(2).getByTestId("reply").first();
		const readAt = async () =>
			Math.round((await reading.boundingBox())?.y ?? Number.NaN);
		const before = [await readAt(), await reading.innerText()];
		await ok("resend", "--tag", "cases", "--n", "1");
		await expect(page.getByTestId("experiments-screen")).toContainText(
			`${cases.length * 5 + IMPORTS}`,
		);
		// the answer read stays where it is; the new one of the same case says that it is there, and comes when asked
		const open = page.getByTestId("opened-idea").locator(".callsec.open");
		const news = open.getByTestId("new-answers").first();
		await expect(news).toHaveText("1 new sample");
		const kept = open.getByTestId("reply").first();
		expect([
			Math.round((await kept.boundingBox())?.y ?? Number.NaN),
			await kept.innerText(),
		]).toEqual(before);
		const drawn = await open.getByTestId("reply").count();
		await news.click();
		await expect(open.getByTestId("reply")).toHaveCount(drawn + 1);
		await expect(news).toBeHidden();
		// another case, sent alone, comes in above the one read: still nothing under the human's eyes moves
		const stands = async () =>
			Math.round((await kept.boundingBox())?.y ?? Number.NaN);
		const stood = await stands();
		const named = page.getByTestId("opened-idea").locator(".cs-name");
		const last = (await named.last().innerText()).trim();
		await ok("resend", last, "--n", "1");
		await expect(named.first()).toHaveText(last);
		expect(await stands()).toBe(stood);
		await expect(
			page.getByTestId("opened-idea").locator(".callsec.open .cs-name"),
		).toContainText("kyoto");
		// the open call's own is, for that call was sent
		expect(contexts.filter((url) => !url.includes("kyoto"))).toEqual([]);

		// the human elsewhere: the page stays there as the agent works, and its line leads to the agent
		await page.evaluate(() => {
			location.hash = encodeURIComponent('{"address":{"lab":"rome"}}');
		});
		await expect(page.getByTestId("lab-head")).toBeVisible();
		await imported("judge_more", "judge");
		await expect(page.getByTestId("activity-last")).toContainText("judge_more");
		await expect(page.getByTestId("lab-head")).toBeVisible();
		await page.keyboard.press("n");
		await expect(page.getByTestId("experiment-head")).toBeVisible();

		// an address that names a call shows it: its section open, in view, however many calls stand before it
		const old = page.locator(
			'[data-testid="idea-call"][data-variant="judge_2"]',
		);
		await page.evaluate(() => {
			location.hash = encodeURIComponent(
				'{"address":{"lab":"","experiment":"exp:1","round":{"variant":"judge_2","round":1}}}',
			);
		});
		await expect(old.locator(".cs-head")).toHaveAttribute(
			"aria-expanded",
			"true",
		);
		await expect(old.locator(".cs-head")).toBeInViewport();
		await idea.click();
		// the browser's own entry is written a moment after the page shows the place
		await page.waitForFunction(() => !location.hash.includes("judge_2"));
		await page.goBack();
		await expect(old.locator(".cs-head")).toBeInViewport();

		// a page opened now lands on the experiment, not on the last lab made
		await imported("judge_last", "judge");
		const second = await page.context().newPage();
		await second.goto(data.url);
		await expect(second.getByTestId("experiment-head")).toBeVisible();
		await expect(second.getByTestId("lab-head")).toHaveCount(0);
		// one brought in with a reason of its own is a version with no recorded change: behind the list's last line, counted
		await imported("grader", "grader");
		await ok("resend", "grader", "--n", "2", "--why", "a grader reads them");
		await page.evaluate(() => {
			location.hash = "exp%3A1";
		});
		await page.getByRole("button", { name: /^Versions/ }).click();
		const line = page.getByTestId("unchanged-line");
		await expect(line).toContainText("1 with no recorded change");
		await expect(line).toContainText("2 samples");
		const listed = await page.getByTestId("version-row").count();
		await line.click();
		await expect(page.getByTestId("version-row")).toHaveCount(listed + 1);
		// its address opens it, with the line folded before
		await line.click();
		await expect(page.getByTestId("version-row")).toHaveCount(listed);
		await page.evaluate(() => {
			location.hash = encodeURIComponent("exp:1/v:grader/r:1");
		});
		await expect(page.locator(".cp-item.open")).toBeInViewport();
		await expect(page.getByTestId("opened-idea")).toBeVisible();
	} finally {
		await gbench("--stop");
	}
});
