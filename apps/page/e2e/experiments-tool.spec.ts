import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// An experiment on research_js (experiments US4, US5, D24, D25, D27): agreed, two rounds with verdicts, read on the
// Experiments screen; the person's Pause stops the agent's next send (exit 7) until Continue.
// Needs research_js served against the examples' stand-in (GBENCH_EXAMPLE_JS) and the bench's own client pointed at a
// loopback stand-in (GBENCH_STUB, the stand-in's URL; the key is the placeholder): no real model call.
const url = process.env.GBENCH_EXAMPLE_JS;
const stub = process.env.GBENCH_STUB;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const WAITING_ON_THE_PERSON = 7;

test("research_js: an agreed experiment's rounds, verdicts and peers read; Pause stops the next send until Continue", async ({
	page,
}) => {
	test.skip(
		!url || !stub,
		"research_js or the stand-in is not served: set GBENCH_EXAMPLE_JS and GBENCH_STUB",
	);
	expect(new URL(stub as string).hostname).toBe("127.0.0.1");
	test.setTimeout(120_000);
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
		// A keep holds only with the person's yes (D16).
		const waits = gbench("verdict", "v:warm-2", "keep", "keeps every fact");
		expect(waits.exit, waits.said).toBe(WAITING_ON_THE_PERSON);
		const held = gbench(
			"verdict",
			"v:warm-2",
			"keep",
			"keeps every fact",
			"--agreed",
			"yes, keep it",
		);
		expect(held.exit, held.said).toBe(0);
		const dropped = gbench("verdict", "v:warm", "drop", "too long");
		expect(dropped.exit, dropped.said).toBe(0);
		const peer = gbench(
			"verdict",
			"v:warm-2",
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
		await expect(page.getByTestId("experiment-mandate")).toContainText(
			"involve: on [keep]",
		);
		await expect(
			page.locator('[data-testid="round-row"][data-round="warm-2#1"]'),
		).toHaveAttribute("data-dot", "kept");
		await expect(
			page.locator('[data-testid="round-row"][data-round="warm#1"]'),
		).toHaveAttribute("data-dot", "dropped");
		await page
			.locator('[data-testid="round-row"][data-round="warm-2#1"]')
			.click();
		await expect(page.getByTestId("round-decided-by")).toHaveText(
			"decided by the agent and you",
		);
		// A disagreement names its parties (experience-fixes#D16).
		await expect(page.getByTestId("round-peers")).toContainText("editor drops");

		// Pause: the next send waits on the person (exit 7) until Continue (D5, D25).
		await page.getByTestId("pause-toggle").click();
		await expect(page.getByTestId("experiment-state")).toHaveText(
			"paused by you",
		);
		await expect(page.getByTestId("pause-toggle")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		const refused = gbench("resend", "warm", "--n", "1");
		expect(refused.exit, refused.said).toBe(WAITING_ON_THE_PERSON);
		expect(refused.said).toContain("paused by the person");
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
			"paused by you",
		);
		await page.getByTestId("pause-toggle").click();
		await expect(page.getByTestId("experiment-state")).toHaveText("running");
		const goes = gbench("resend", "warm", "--n", "1");
		expect(goes.exit, goes.said).toBe(0);
	} finally {
		gbench("--stop");
	}
});
