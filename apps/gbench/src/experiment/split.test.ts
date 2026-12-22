// The held-back third takes whole groups: a group never sits on both sides.
import { expect, test } from "bun:test";
import type { CaseRecord, Records } from "../records";
import { splitOf } from "./split";

const caseOf = (n: number): CaseRecord => ({
	name: `c${n}`,
	graph: "app",
	node: "app",
	namespace: "",
	sourceRun: `r${n}`,
	thread: `t${n}`,
	taskId: `task-${n}`,
	step: 0,
	input: { question: n },
	asNode: "__start__",
	configurable: {},
	startedAt: "2026-12-19T10:00:00.000Z",
	calls: 1,
	added: "2026-12-19T10:00:00.000Z",
	group: `person:${n % 12}`,
});

test("T14: 24 cases of 12 people split by person: 6 worked on, 6 held back, none on both sides", () => {
	const cases = Array.from({ length: 24 }, (_, n) => caseOf(n));
	const records = {
		experiments: { list: () => [] },
		cases: { get: () => undefined },
	} as unknown as Records;
	const split = splitOf(records, cases);
	expect(split).toMatchObject({ conversations: 12, heldBack: 6, workedOn: 6 });
	const groupOf = (name: string) =>
		cases.find((each) => each.name === name)?.group;
	const held = new Set((split.test ?? []).map(groupOf));
	expect(held.size).toBe(6);
	expect(split.tuning.filter((name) => held.has(groupOf(name)))).toEqual([]);
});
