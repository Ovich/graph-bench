// One run of 200 model calls, one task each, with the checkpoints around them and a custom event every tenth step.
import type { Records } from "../../apps/gbench/src/records";

export const LARGE_RUN = { graphId: "large_records", name: "r1" } as const;
export const LARGE_RUN_CALLS = 200;
const NODES = ["plan", "research", "write"];

export function writeLargeRun(records: Records, server: string): void {
	const run = LARGE_RUN;
	const startedAt = "2026-12-06T12:00:00.000Z";
	records.runs.create({
		...run,
		threadId: "large-records-thread",
		runId: "fixture-large-records-r1",
		startedBy: "graph-bench",
		byBench: true,
		input: { question: "a long run" },
		worktree: "",
		commit: "",
		status: "success",
		startedAt,
	});
	records.state.addCheckpoint(run, {
		namespace: "",
		checkpointId: "cp-input",
		step: -1,
		source: "input",
		next: ["__start__"],
		values: { question: "a long run", notes: [] },
		createdAt: startedAt,
	});
	for (let call = 1; call <= LARGE_RUN_CALLS; call++) {
		const node = NODES[call % NODES.length] ?? "plan";
		const step = call;
		const taskId = `task-${call}`;
		const sentMs = call * 2000;
		records.state.addTaskInput(run, {
			taskId,
			namespace: "",
			node,
			step,
			input: { question: "a long run", notes: Array(call).fill("note") },
		});
		records.state.setTaskResult(run, {
			taskId,
			namespace: "",
			node,
			step,
			result: { notes: [`note ${call}`] },
		});
		records.state.addCheckpoint(run, {
			namespace: "",
			checkpointId: `cp-${call}`,
			parentId: call === 1 ? "cp-input" : `cp-${call - 1}`,
			step,
			source: "loop",
			next: [NODES[(call + 1) % NODES.length] ?? "plan"],
			values: { question: "a long run", notes: Array(call).fill("note") },
			createdAt: startedAt,
		});
		if (call % 10 === 0)
			records.state.addCustomEvent(run, {
				namespace: "",
				step,
				value: { progress: call / LARGE_RUN_CALLS },
			});
		records.calls.add(run, {
			kind: "model",
			n: call,
			lcRunId: `fixture-large-records-call-${call}`,
			node,
			path: [node],
			step,
			model: "claude-sonnet-4-5",
			provider: "anthropic",
			params: { model: "claude-sonnet-4-5", max_tokens: 2048 },
			context: [
				{
					role: "system",
					parts: [{ type: "text", text: "Answer from the notes given." }],
				},
				{
					role: "user",
					parts: [{ type: "text", text: `Question ${call}: what follows?` }],
				},
			],
			response: {
				role: "assistant",
				parts: [{ type: "text", text: `Answer ${call}.` }],
				stopReason: "end_turn",
			},
			usage: {
				input_tokens: 1000 + call,
				output_tokens: 100 + (call % 50),
				total_tokens: 1100 + call + (call % 50),
				input_token_details: { cache_read: 0, cache_creation: 800 },
			},
			sentMs,
			firstContentMs: sentMs + 300,
			lastChunkMs: sentMs + 1200,
			endedMs: sentMs + 1300,
			state: "ended",
			source: "live",
		});
	}
	records.runs.update(run, { endedAt: "2026-12-06T12:08:00.000Z" });
	records.graphs.upsert({
		graphId: run.graphId,
		url: server,
		language: "python",
		state: "cant-reach",
	});
}
