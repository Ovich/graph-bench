// The steps of a run by the app, end to end: LangGraph's loop under the hook, its lines through the intake, against the
// events LangGraph itself streams of the same run (examples/js-graph/scripts/steps-app.ts).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Calls } from "../src/calls";
import { folderWith } from "../src/calls/capture-fixture-files";
import { Recording } from "../src/recording";
import { Records } from "../src/records";
import { Runs } from "../src/runs";
import { State } from "../src/state";
import { runIntakeApp, type StandIn, startStandIn } from "./capture-harness";
import { stepsOf } from "./node/loop-steps.mjs";

let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

/** The app run under the hook, its file read by the intake in `reads` parts, the bench started again between two. */
async function recorded(args: string[], reads = 1) {
	const run = await runIntakeApp(standIn.url, args, {
		script: "scripts/steps-app.ts",
		isVersionServer: false,
		hookSettings: { servedGraphs: ["steps_js"] },
	});
	const { records, folder, intake, file } = folderWith();
	const lines = run.lines.map((line) => `${JSON.stringify(line)}\n`);
	for (let part = 1; part <= reads; part++) {
		Records.forgetMemory(records, "app steps");
		const upTo = Math.ceil((lines.length * part) / reads);
		writeFileSync(file(5), lines.slice(0, upTo).join(""));
		Calls.captured.readNow(records, {
			...intake,
			clock: () => new Date(),
			keptEntry: (line) => Runs.keepEntry(records, folder, line),
			keptOutput: (line) => Runs.keepEntryOutput(records, line),
			keptStep: (line) => Runs.keepEntryStep(records, line),
			rootsClosed: (closings) => Runs.closeEntryRuns(records, closings),
		});
	}
	const [row] = records.runs.list({ graphId: "steps_js", limit: 1 });
	if (!row) throw new Error("no run of steps_js recorded");
	const state = await State.ofRuns({ records })(row, async () => {});
	return { records, row, state, output: run.output };
}

// biome-ignore lint/suspicious/noExplicitAny: LangGraph's own events
type Payload = any;

/** As the hook keeps the id that reads like a key. */
const redacted = (value: unknown) =>
	JSON.parse(JSON.stringify(value).replaceAll(/[\da-f]{32}/g, "<redacted>"));

for (const args of [[], ["fail=yes"]])
	test(`an app run's steps are what LangGraph streams of them, inner graphs' too, the bench started again on the way ${args}`, async () => {
		const { records, row, state, output } = await recorded(args, 7);
		const { events } = output as unknown as { events: Payload[] };
		const of = (type: string) =>
			events.flatMap(({ namespace, event }: Payload) =>
				event.type === type
					? [{ ...event.payload, namespace: namespace.join("|") }]
					: [],
			);
		expect(
			records.state
				.checkpointsOf(row)
				.map(({ checkpointId, parentId, createdAt, ...each }) => each),
		).toEqual(
			of("checkpoint").map(
				({ namespace, metadata, next, values }: Payload) => ({
					...{ namespace, next, values: redacted(values) },
					...{ step: metadata.step, source: metadata.source },
				}),
			),
		);
		const tasks = records.state.tasksOf(row);
		expect(tasks.map(({ taskId, node }) => [taskId, node])).toEqual(
			of("task").map(({ id, name }: Payload) => [id, name]),
		);
		for (const { id, result, error } of of("task_result"))
			expect(tasks.find(({ taskId }) => taskId === id)).toMatchObject({
				result: redacted(result),
				...(error ? { error: "Error: it broke" } : {}),
			});
		expect(records.state.customEventsOf(row).map(({ value }) => value)).toEqual(
			[{ progress: 1 }],
		);
		// the redacted id: given with the input, the inner graph's too, no change where `plan` writes it again
		expect(state?.stepsRecorded).toBe(true);
		expect(
			state?.steps.flatMap(({ step, changes }) =>
				changes.some(({ channel }) => channel === "file") ? [step] : [],
			),
		).toEqual([0, 0]);
		// what the app gave is the graph's entry's
		expect(
			state?.steps
				.find(({ step, namespace }) => step === 0 && !namespace)
				?.changes.map(({ writer }) => writer),
		).toEqual(["__start__", "__start__"]);
	}, 60_000);

test("a run past the cap is kept as with no steps, and says why, in doctor too", async () => {
	const { records, row, state } = await recorded(["text=900000"]);
	expect(records.state.checkpointsOf(row)).toEqual([]);
	expect(records.tasks.list(row)).toEqual([]);
	const stepsOut = "over 20 MB, the most kept of a run's";
	expect(state).toMatchObject({
		...{ stepsRecorded: false, endRecorded: true, stepsOut },
	});
	expect(Recording.hookErrorsLines(records)).toEqual([
		`steps not recorded for 1 run of the app: ${stepsOut}`,
	]);
}, 60_000);

test("a loop without LangGraph's methods is left alone, once said with the version", () => {
	const lines: object[] = [];
	const steps = stepsOf((line) => lines.push(line), "9.9.9", console.error);
	const loop = Object.freeze({ step: 0, channels: {}, streamKeys: [] });
	steps.follow(loop);
	steps.ended();
	expect(lines).toEqual([
		{ stepsOut: "LangGraph 9.9.9 does not show them to the hook" },
	]);
});
