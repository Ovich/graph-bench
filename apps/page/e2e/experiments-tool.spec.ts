import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { needsExampleGraph } from "./example-graph";

// An experiment on research_js (experiments US4, US5, D24, D25, D27): agreed, two versions decided on, read on the
// Experiments screen; the human's Pause stops the agent's next send (exit 7) until Continue.
// Needs research_js served against the examples' stand-in (GBENCH_EXAMPLE_JS) and the bench's own client pointed at a
// loopback stand-in (GBENCH_STUB, the stand-in's URL; the key is the placeholder): no real model call.
const url = process.env.GBENCH_EXAMPLE_JS;
const stub = process.env.GBENCH_STUB;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const WAITING_ON_THE_HUMAN = 7;

test("research_js: an agreed experiment's versions, decisions and peers read; Pause stops the next send until Continue", async ({
	page,
}) => {
	test.skip(
		!url || !stub,
		"research_js or the stand-in is not served: set GBENCH_EXAMPLE_JS and GBENCH_STUB",
	);
	expect(new URL(stub as string).hostname).toBe("127.0.0.1");
	test.setTimeout(120_000);
	await needsExampleGraph(url, "research_js");
	const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-"));
	const environment = {
		...process.env,
		HOME: scratch,
		USERPROFILE: scratch,
		GBENCH_NO_HUB: "1",
		GBENCH_ANTHROPIC_BASE_URL: stub,
		GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
	};
	const gbench = (...args: string[]) => {
		const ran = spawnSync("bun", [entry, ...args], {
			cwd: scratch,
			windowsHide: true,
			env: environment,
			encoding: "utf8",
			timeout: 90_000,
		});
		return { exit: ran.status, said: ran.stdout + ran.stderr };
	};
	try {
		// The records hold our server before the bench starts, so it never reaches out to localhost:2024 (D40 (4)).
		const recordsEntry = resolve(
			import.meta.dirname,
			"../../gbench/src/records",
		);
		const seeded = spawnSync(
			"bun",
			[
				"-e",
				`const { Records } = await import(${JSON.stringify(recordsEntry)}); const records = Records.open(process.cwd(), { home: process.cwd(), clock: () => new Date() }); records.servers.upsert({ url: ${JSON.stringify(url)}, language: "js", state: "up" }); records.close();`,
			],
			{ cwd: scratch, encoding: "utf8", timeout: 30_000, windowsHide: true },
		);
		expect(seeded.status, seeded.stderr).toBe(0);
		expect(gbench("attach", url as string).exit).toBe(0);
		expect(gbench("record", "on").exit).toBe(0);
		const ran = JSON.parse(
			spawnSync(
				"bun",
				[entry, "run", "research_js", "--input", "@example", "--json"],
				{
					cwd: scratch,
					windowsHide: true,
					env: environment,
					encoding: "utf8",
					timeout: 90_000,
				},
			).stdout,
		) as { address: string };
		const run = ran.address.split("/").pop() as string;
		const opened = gbench("lab", `research_js/${run}/0004`, "--as", "warm");
		expect(opened.exit, opened.said).toBe(0);

		const question = "Can write give a shorter report that keeps every fact?";
		const mandate = join(scratch, "mandate.json");
		writeFileSync(
			mandate,
			JSON.stringify({
				good: "every fact kept, the report shorter",
				read: ["response.content[0].text"],
				budget: 0.05,
				baseline: "w",
				cases: 1,
				self_check: false,
				involve: "on [keep]",
				peers: [{ name: "editor", looks_for: "a terse editor" }],
			}),
		);
		const agreed = gbench(
			"experiment",
			question,
			"--mandate",
			mandate,
			"--agreed",
			"yes, go",
		);
		expect(agreed.exit, agreed.said).toBe(0);
		const baseline = gbench("resend", "warm", "--n", "1");
		expect(baseline.exit, baseline.said).toBe(0);
		const shorter = gbench(
			"resend",
			"warm",
			"--set",
			"params.json:max_tokens=123",
			"--why",
			"a shorter report",
			"--n",
			"1",
		);
		expect(shorter.exit, shorter.said).toBe(0);
		// nobody but its author has judged it: no keep, until the human decides it themselves
		const unjudged = gbench("decide", "v1", "keep", "keeps every fact");
		expect(unjudged.exit, unjudged.said).toBe(2);
		const held = gbench(
			"decide",
			"v1",
			"keep",
			"keeps every fact",
			"--on",
			"human",
			"--agreed",
			"yes, keep it",
		);
		expect(held.exit, held.said).toBe(0);
		const peer = gbench(
			"decide",
			"v1",
			"drop",
			"drops the date",
			"--by",
			"editor",
		);
		expect(peer.exit, peer.said).toBe(0);

		const link = JSON.parse(
			spawnSync("bun", [entry, "--json"], {
				cwd: scratch,
				windowsHide: true,
				env: environment,
				encoding: "utf8",
				timeout: 30_000,
			}).stdout,
		) as { data: { url: string } };
		await page.goto(link.data.url);
		await expect(page.getByTestId("experiments-count")).toHaveText("1");
		await page.getByTestId("experiments-entry").click();
		await expect(page.getByTestId("experiment-picker")).toContainText(question);
		await expect(page.getByTestId("experiment-state")).toHaveText("running");
		await page.getByTestId("experiment-mandate").locator("summary").click();
		await expect(page.getByTestId("experiment-mandate")).toContainText(
			"the agent asks you before a version is kept",
		);
		await page.getByTestId("experiment-mandate").locator("summary").click();
		// nothing was compared: the decisions stand alone, and the version kept is the one to beat
		await expect(page.getByTestId("baseline")).toContainText(
			"a shorter report",
		);
		// no comparison: the decision is said once, and read in its version
		await page.getByRole("button", { name: "Comparisons 0" }).click();
		await expect(page.getByTestId("comparison-row")).toHaveCount(0);
		await expect(page.getByTestId("earlier-decisions")).toContainText(
			"1 earlier decision without comparison",
		);
		await page.getByRole("button", { name: "Versions 1" }).click();
		// kept, it is the baseline: its row says so
		await expect(
			page.getByTestId("version-row").first().locator(".c-did"),
		).toHaveText("baseline");
		const rows = page.getByTestId("version-row");
		await expect(rows).toHaveCount(2);
		await expect(rows.first()).toContainText("v1");
		await expect(rows.last()).toContainText("original");
		await rows.first().click();
		const idea = page.getByTestId("opened-idea");
		await expect(idea).toContainText("yes, keep it");
		// the peer's opinion in its own words
		await expect(idea).toContainText("drops the date");
		// the baseline: what is known of it first, its samples a press away
		await expect(page.getByTestId("baseline-view")).toBeVisible();
		await idea.getByTestId("samples-fold").click();
		await idea.getByTestId("idea-call").locator(".cs-head").waitFor();
		// its one sample, and no other version's beside it
		await expect(page.getByTestId("reply")).toHaveCount(1);
		// a long one, alone on its case, comes whole; folded, it says so, and a press anywhere on it shows it whole again
		const text = JSON.stringify({
			summary: "Every fact is kept. ".repeat(120),
			facts: ["the date", "the place"],
			last: "nothing left out",
		});
		const labReads = /\/api\/labs\/[^/]+$/;
		await page.route(labReads, async (route) => {
			const lab = await (await route.fetch()).json();
			for (const round of lab.rounds)
				for (const tried of round.tries)
					Object.assign(tried, {
						reply: text,
						response: { content: [{ type: "text", text }] },
					});
			await route.fulfill({ json: lab });
		});
		const call = idea.getByTestId("idea-call").locator(".cs-head");
		await call.click();
		await call.click();
		const reply = page.getByTestId("reply").first();
		await expect(reply).not.toHaveClass(/\bcut\b/);
		await reply.getByText("fold", { exact: true }).click();
		await expect(reply.getByText("show all")).toBeVisible();
		await expect(reply).toHaveClass(/\bcut\b/);
		await reply.locator(".jv-str").first().click();
		await expect(reply).not.toHaveClass(/\bcut\b/);
		await expect(reply.locator(".jv-str").last()).toHaveText(
			'"nothing left out"',
		);
		await reply.getByText("fold", { exact: true }).press("Enter");
		await expect(reply).toHaveClass(/\bcut\b/);
		await page.unroute(labReads);
		await idea.getByTestId("round-context").locator("summary").first().click();
		// the edit is a parameter: the blocks show in whole
		await idea
			.getByTestId("context-mode")
			.getByRole("button", { name: "whole" })
			.click();
		await expect(
			idea.getByTestId("round-context").getByTestId("call-block").first(),
		).toBeVisible();
		// raw is the body as it was sent (D26, D10): the API's keys, never the bench's block list.
		await idea
			.getByTestId("context-mode")
			.getByRole("button", { name: "raw" })
			.click();
		// read in the page's JSON viewer; copy gives the request exactly as sent
		await expect(
			idea.getByTestId("context-raw").locator(".jv-tree"),
		).toContainText("messages");
		await page
			.context()
			.grantPermissions(["clipboard-read", "clipboard-write"]);
		await idea
			.getByTestId("round-context")
			.getByRole("button", { name: "copy" })
			.click();
		const raw = JSON.parse(
			await page.evaluate(() => navigator.clipboard.readText()),
		) as Record<string, unknown>;
		expect(raw.stream).toBe(true);
		expect(raw).toHaveProperty("messages");
		expect(raw).not.toHaveProperty("blocks");
		// A later act of the same experiment leaves the human on the version they opened.
		const more = gbench("human", "--answer", "look at the long reports");
		expect(more.exit, more.said).toBe(0);
		await expect(idea).toBeVisible();
		await page.getByTestId("experiment-mandate").locator("summary").click();
		await expect(page.getByTestId("experiment-mandate")).toContainText(
			"look at the long reports",
		);
		await page.getByTestId("experiment-mandate").locator("summary").click();

		// Pause: the next send waits on the human (exit 7) until Continue (D5, D25).
		await page.getByTestId("pause-toggle").click();
		await expect(page.getByTestId("experiment-state")).toHaveText(
			"paused by human",
		);
		await expect(page.getByTestId("pause-toggle")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		const refused = gbench("resend", "warm", "--n", "1");
		expect(refused.exit, refused.said).toBe(WAITING_ON_THE_HUMAN);
		expect(refused.said).toContain("paused by the human");
		// A Continue from the CLI shows on the page as the records report it (D5, R2).
		const continued = gbench("experiment", "--continue");
		expect(continued.exit, continued.said).toBe(0);
		await expect(page.getByTestId("experiment-state")).toHaveText("running");
		await expect(page.getByTestId("pause-toggle")).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		await page.getByTestId("pause-toggle").click();
		await expect(page.getByTestId("experiment-state")).toHaveText(
			"paused by human",
		);
		await page.getByTestId("pause-toggle").click();
		await expect(page.getByTestId("experiment-state")).toHaveText("running");
		const goes = gbench("resend", "warm", "--n", "1");
		expect(goes.exit, goes.said).toBe(0);
	} finally {
		gbench("--stop");
	}
});
