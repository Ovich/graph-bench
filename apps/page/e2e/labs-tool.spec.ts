import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { needsExampleGraph } from "./example-graph";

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
	await needsExampleGraph(url, "research_js");
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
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
		expect(gbench("record", "on").exit).toBe(0);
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
			data: { url: string };
		};
		await page.goto(link.data.url);
		await expect(page.getByTestId("experiments-count")).toHaveText("0");
		await page.getByTestId("experiments-entry").click();
		await expect(page.getByTestId("experiment-picker")).toContainText("warm");
		await expect(page.getByTestId("address-bar")).toContainText("lab:warm");
		await expect(page.getByTestId("lab-match")).not.toHaveText("not sent yet");

		// A lab outside any experiment sends only the original context: one row; opened beside it, its two replies.
		const rows = page.getByTestId("version-row");
		await expect(rows).toHaveCount(1);
		await expect(rows.first()).toContainText("original");
		await rows.first().click();
		const idea = page.getByTestId("opened-idea");
		await expect(idea).toBeVisible();
		await expect(page.getByTestId("reply")).toHaveCount(2);
		// the original's pane has the context as sent, as an idea's has
		await idea.getByTestId("round-context").locator("summary").first().click();
		await expect(
			idea.getByTestId("round-context").getByTestId("call-block").first(),
		).toBeVisible();

		await idea.getByRole("button", { name: "open the recorded call" }).click();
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

		// Back returns to the call; Forward goes to the lab again (D36).
		await page.goBack();
		await expect(page.getByTestId("call-view")).toBeVisible();
		await expect(page.getByTestId("address-bar")).toContainText(`${run}/0004`);
		await page.goForward();
		await expect(page.getByTestId("experiment-picker")).toContainText("warm");
	} finally {
		gbench("--stop");
	}
});
