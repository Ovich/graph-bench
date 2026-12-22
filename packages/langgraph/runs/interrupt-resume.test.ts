// The interrupt's kind, read from the thread, decides the resume's form (#1128, see-graph#D2, #D36).
import { expect, test } from "bun:test";
import { pendingInterruptOf, resumeStartOf } from ".";

test("a task holding an interrupt is dynamic, resumed by a Command carrying the answer", () => {
	const interrupt = pendingInterruptOf(
		{ status: "interrupted" },
		{
			next: ["approve"],
			tasks: [
				{
					id: "t",
					name: "approve",
					interrupts: [{ value: { question: "Publish this draft?" } }],
				},
			],
		},
	);
	expect(interrupt).toEqual({
		kind: "dynamic",
		node: "approve",
		value: { question: "Publish this draft?" },
	});
	expect(interrupt && resumeStartOf(interrupt, "yes")).toEqual({
		command: { resume: "yes" },
	});
});

test("no interrupt in the tasks and a next node is static, resumed by input null", () => {
	const interrupt = pendingInterruptOf(
		{ status: "interrupted" },
		{
			next: ["approve"],
			tasks: [{ id: "t", name: "approve", interrupts: [] }],
		},
	);
	expect(interrupt).toEqual({ kind: "static", node: "approve" });
	expect(interrupt && resumeStartOf(interrupt)).toEqual({ input: null });
});

test("a goto's Send that asked on a written thread (LangGraph Python: no task in the state) is dynamic at the goto's node", () => {
	const thread = {
		status: "interrupted" as const,
		interrupts: {
			task: [{ id: "i", value: { question: "Publish this draft?" } }],
		},
	};
	const state = { next: [], tasks: [] };
	expect(pendingInterruptOf(thread, state, "approve")).toEqual({
		kind: "dynamic",
		node: "approve",
		value: { question: "Publish this draft?" },
	});
	// with no goto known, the thread's interrupt names no node: nothing is read as waiting
	expect(pendingInterruptOf(thread, state)).toBeUndefined();
});

test("a thread not interrupted waits on nothing, whatever its tasks say", () => {
	expect(
		pendingInterruptOf({ status: "idle" }, { next: ["approve"], tasks: [] }),
	).toBeUndefined();
});
