// `gbench start <graph>` from a shell (store-capture §15 step 3, CLI decision 4): main.ts hands the first word over as an
// absolute path, a bare graph name too, and it is drafted, never refused as a missing file; a mistyped path, in sh's
// slashes or PowerShell's backslashes, gets the file it meant. No server and no model: the pool is kept beforehand.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Calls } from "../../apps/gbench/src/calls";
import { callLines } from "../../apps/gbench/src/calls/capture-fixture-files";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { Records } from "../../apps/gbench/src/records";
import { Runs } from "../../apps/gbench/src/runs";
import { gbenchSession } from "../calls-flow/gbench-session";

/** One invocation of intake kept by the app's hook in this bench home: its input, and one model call. */
function keptInvocation(folder: string, benchHome: string, at: number): void {
	const line = (fields: object) => JSON.stringify({ t: at, pid: 5, ...fields });
	const clock = () => new Date();
	const homeBefore = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = benchHome;
	const records = Records.open(folder, { clock });
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
	const capture = records.project.captureFolder;
	mkdirSync(capture, { recursive: true });
	records.recordings.start();
	writeFileSync(
		join(capture, "5.jsonl"),
		`${[
			line({
				type: "invoke",
				entry: "e1",
				root_run_id: "e1",
				graph: "intake",
				input: { userId: "u1" },
				configurable: {},
			}),
			...callLines(
				5,
				1,
				at,
				{ root_run_id: "e1", entry: "e1", node: "read", graph_id: "intake" },
				{ request: '{"model":"claude-haiku-5-5"}' },
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		folder: capture,
		clock,
		isGone: () => true,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(records, folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(records, closings),
		keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(records, folder, invoke),
	});
	records.close();
}

test("start <graph> from the shell drafts experiments/<graph>.yaml with the goal typed after it; a mistyped path gets did-you-mean", async () => {
	const { folder, benchHome, gbench, stop } = gbenchSession();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./intake.ts:graph" } }),
	);
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(
		folder,
		"-c",
		"user.name=t",
		"-c",
		"user.email=t@t",
		"commit",
		"-qm",
		"app",
	);
	keptInvocation(folder, benchHome, Date.now() - 60_000);
	try {
		const near = await gbench("start", "experiments/intak.yaml");
		expect(near.out).toContain(
			"no file experiments/intak.yaml; gbench start intake drafts experiments/intake.yaml",
		);
		expect(near.out).toContain("next: gbench start intake");
		const drafted = await gbench(
			"start",
			"intake",
			"Profiles true to documents",
		);
		expect(drafted.out).toContain(
			"drafted experiments/intake.yaml, untracked, in your checkout: graph intake (1 recorded)",
		);
		expect(drafted.out).toContain("next: gbench start experiments/intake.yaml");
		expect(
			readFileSync(join(folder, "experiments", "intake.yaml"), "utf8"),
		).toContain('see: "Profiles true to documents"');
		// as PowerShell passes it
		const typo = await gbench("start", "experiments\\intak.yaml");
		expect(typo.out).toContain(
			"no file experiments\\intak.yaml: did you mean experiments/intake.yaml?",
		);
		expect(typo.out).toContain("next: gbench start experiments/intake.yaml");
	} finally {
		await stop();
	}
}, 240_000);
