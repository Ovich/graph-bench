import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The labs on research_js (call-labs US4, D26, D27): a call's lab opened and sent by the agent, then read on the
// Experiments screen, its round's panel opened; the call view links to it and copies its context up to a block.
// Needs research_js served against the examples' stand-in (GBENCH_EXAMPLE_JS) and the bench's own client pointed at a
// loopback stand-in (GBENCH_STUB, the stand-in's URL; the key is the placeholder): no real model call.
const url = process.env.GBENCH_EXAMPLE_JS;
const stub = process.env.GBENCH_STUB;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

test("research_js: a lab is listed, its round opens, the call links to it and copies its context", async ({
	page,
	context,
}) => {
	test.skip(
		!url || !stub,
		"research_js or the stand-in is not served: set GBENCH_EXAMPLE_JS and GBENCH_STUB",
	);
	expect(new URL(stub as string).hostname).toBe("127.0.0.1");
	test.setTimeout(90_000);
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-"));
	const environment = {
		...process.env,
		HOME: scratch,
		USERPROFILE: scratch,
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
		return { exit: ran.status, out: ran.stdout, err: ran.stderr };
	};
	try {
		// A bench with nothing attached tries localhost:2024 at its start (D40 (4)), which may be another's server:
		// the records hold our server before the bench starts, so it never reaches out there.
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
		const attached = gbench("attach", url as string);
		expect(attached.exit, attached.out + attached.err).toBe(0);
		const ran = JSON.parse(
			gbench("run", "research_js", "--input", "@example", "--json").out,
		) as { address: string };
		const run = ran.address.split("/").pop() as string;
		const call = `research_js/${run}/0004`;
		const opened = gbench("lab", call, "--as", "warm");
		expect(opened.exit, opened.out + opened.err).toBe(0);
		const sent = gbench("resend", "warm", "--n", "2");
		expect(sent.exit, sent.out + sent.err).toBe(0);

		const link = JSON.parse(gbench("--json").out) as {
			data: { link: string };
		};
		await page.goto(link.data.link);
		await expect(page.getByTestId("experiments-count")).toHaveText("0");
		await page.getByTestId("experiments-entry").click();
		await expect(page.getByTestId("experiment-picker")).toContainText("warm");
		await expect(page.getByTestId("address-bar")).toContainText("lab:warm");
		await expect(page.getByTestId("lab-match")).not.toHaveText("not sent yet");

		const round = page.locator(
			'[data-testid="round-row"][data-round="warm#1"]',
		);
		await round.click();
		await expect(page.getByTestId("round-panel")).toHaveAttribute(
			"data-round",
			"warm#1",
		);
		await expect(page.getByTestId("reply")).toHaveCount(2);
		await page.getByTestId("round-context").locator("summary").first().click();
		await expect(
			page.getByTestId("round-context").getByTestId("call-block").first(),
		).toBeVisible();
		// raw is the body as it was sent (D26, D10): the API's keys, never the bench's block list.
		await page
			.getByTestId("context-mode")
			.getByRole("button", { name: "raw" })
			.click();
		const raw = JSON.parse(
			(await page.getByTestId("context-raw").textContent()) ?? "null",
		) as Record<string, unknown>;
		expect(raw.stream).toBe(true);
		expect(raw).toHaveProperty("messages");
		expect(raw).not.toHaveProperty("blocks");

		await page.getByTestId("lab-call").first().click();
		await expect(page.getByTestId("call-view")).toBeVisible();
		await expect(page.getByTestId("call-lab-link")).toContainText("warm");
		await page.getByTestId("call-context").locator("summary").first().click();
		await page.getByTestId("copy-up-to").first().click();
		await expect(page.getByTestId("copy-said")).toContainText("copied");
		const copied = JSON.parse(
			await page.evaluate(() => navigator.clipboard.readText()),
		) as { headers: Record<string, string>; body: unknown };
		expect(Object.keys(copied.headers)).not.toContain("x-api-key");

		await page.getByTestId("call-lab-link").click();
		await expect(page.getByTestId("experiment-picker")).toContainText("warm");

		// Back returns to the call, paused; Forward goes to the lab again (D36).
		await page.goBack();
		await expect(page.getByTestId("call-view")).toBeVisible();
		await expect(page.getByTestId("address-bar")).toContainText(`${run}/0004`);
		await expect(page.getByTestId("follow-state")).toContainText("view held");
		await page.goForward();
		await expect(page.getByTestId("experiment-picker")).toContainText("warm");
	} finally {
		gbench("--stop");
	}
});
