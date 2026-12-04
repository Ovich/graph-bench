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

test("a thread not interrupted waits on nothing, whatever its tasks say", () => {
	expect(
		pendingInterruptOf({ status: "idle" }, { next: ["approve"], tasks: [] }),
	).toBeUndefined();
});
