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

let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

const TIMEOUT_MS = 60_000;
const FILE_ID = "0123456789abcdef0123456789abcdef";

interface Streamed {
	namespace: string[];
	mode: string;
	event: { type: string; payload: Record<string, unknown> };
}

/** The app run under the hook, its file read by the intake in `reads` parts, the bench started again between two. */
async function recorded(args: string[], reads = 1) {
	const run = await runIntakeApp(standIn.url, args, {
		script: "scripts/steps-app.ts",
		isVersionServer: false,
		hookSettings: { servedGraphs: ["steps_js"] },
	});
	const { records, folder, intake, file } = folderWith();
	const lines = run.lines.map((line) => JSON.stringify(line));
	for (let part = 1; part <= reads; part++) {
		Records.forgetMemory(records, "app steps");
		const upTo = Math.ceil((lines.length * part) / reads);
		writeFileSync(file(5), `${lines.slice(0, upTo).join("\n")}\n`);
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
	return {
		records,
		row,
		lines: run.lines,
		streamed: (run.output as unknown as { events: Streamed[] }).events,
		state: () => State.ofRun({ records }, row, async () => {}),
	};
}

for (const args of [[], ["fail=yes"]])
	test(
		`an app run's steps are what LangGraph streams of them, inner graphs' too${args.length ? ", when a node fails" : ""}, the bench started again on the way`,
		async () => {
			const { records, row, streamed } = await recorded(args, 7);
			const of = (type: string) =>
				streamed
					.filter(({ event }) => event.type === type)
					.map(({ namespace, event }) => ({
						namespace: namespace.join("|"),
						// biome-ignore lint/suspicious/noExplicitAny: LangGraph's own payload
						...(event.payload as any),
					}));
			expect(
				records.state
					.checkpointsOf(row)
					.map(({ namespace, step, source, next, values }) => ({
						namespace,
						step,
						source,
						next,
						values,
					})),
			).toEqual(
				of("checkpoint").map(({ namespace, metadata, next, values }) => ({
					namespace,
					step: metadata.step,
					source: metadata.source,
					next,
					values: values.file ? { ...values, file: "<redacted>" } : values,
				})),
			);
			const tasks = records.state.tasksOf(row);
			expect(tasks.map(({ taskId, node }) => [taskId, node])).toEqual(
				of("task").map(({ id, name }) => [id, name]),
			);
			for (const { id, result, error } of of("task_result")) {
				const task = tasks.find(({ taskId }) => taskId === id);
				expect(task?.result).toEqual(
					result.file ? { ...result, file: "<redacted>" } : result,
				);
				expect(task?.error).toBe(error ? "Error: it broke" : undefined);
			}
			expect(
				records.state.customEventsOf(row).map(({ value }) => value),
			).toEqual([{ progress: 1 }]);
		},
		TIMEOUT_MS,
	);

test(
	"State reads an app run's steps; an id the hook redacts is no change",
	async () => {
		const { state, lines } = await recorded([]);
		const steps = JSON.stringify(lines.filter(({ type }) => type === "step"));
		expect(steps.includes(FILE_ID)).toBe(false);
		const read = await state();
		expect(read).toMatchObject({ stepsRecorded: true, endRecorded: true });
		// given with the input, the inner graph's too, then written again as it was by `plan`
		expect(
			read?.steps.flatMap(({ step, changes }) =>
				changes.some(({ channel }) => channel === "file") ? [step] : [],
			),
		).toEqual([0, 0]);
	},
	TIMEOUT_MS,
);

for (const [args, why] of [
	[["loop=bare"], /^LangGraph 1\.\d+\.\d+ does not show them to the hook$/],
	[["text=900000"], /^over 20 MB, the most kept of a run's$/],
] as const)
	test(
		`${args}: the run is kept as with no steps, and says why`,
		async () => {
			const { records, row, state } = await recorded([...args]);
			expect(records.state.checkpointsOf(row)).toEqual([]);
			expect(records.tasks.list(row)).toEqual([]);
			const read = await state();
			expect(read).toMatchObject({ stepsRecorded: false, endRecorded: true });
			expect(read?.stepsOut).toMatch(why);
			expect(Recording.hookErrorsLines(records)).toEqual([
				`steps not recorded for 1 run of the app: ${read?.stepsOut}`,
			]);
		},
		TIMEOUT_MS,
	);
