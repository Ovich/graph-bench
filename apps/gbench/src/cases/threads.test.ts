// What cases count as: the turns of one thread, or cases of one recorded input, as one.
import { expect, test } from "bun:test";
import type { CaseRecord } from "../records";
import { Cases } from "./index";

const caseOf = (n: number, more: Partial<CaseRecord> = {}): CaseRecord => ({
	name: `c${n}`,
	graph: "app",
	node: "write",
	namespace: "",
	sourceRun: `r${n}`,
	taskId: `task-${n}`,
	step: 1,
	input: { messages: [{ content: `question ${n}` }] },
	asNode: "plan",
	configurable: {},
	startedAt: "2026-12-19T10:00:00.000Z",
	calls: 1,
	added: "2026-12-19T10:00:00.000Z",
	...more,
});
const nine = (of: (n: number) => Partial<CaseRecord>) =>
	Array.from({ length: 9 }, (_, n) => caseOf(n, of(n)));
const threadsIn = (cases: CaseRecord[]) => Cases.countedOf(cases).threads;

test("9 cases, 9 runs, 2 threads, every input another: 2, as each later turn carries the earlier ones", () => {
	const cases = nine((n) => ({ thread: n < 4 ? "one" : "two" }));
	expect(new Set(cases.map(Cases.inputOf)).size).toBe(9);
	expect(Cases.countedOf(cases)).toEqual({ count: 9, threads: 2 });
});

test("one input recorded nine times is 1, whatever ids its runs were given; joined through a thread or an input alike", () => {
	const id = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
	const same = nine((n) => ({
		thread: id(n),
		input: { messages: [{ id: id(n), content: "where is it?" }] },
		configurable: {
			thread_id: id(n),
			run_id: id(n),
			__request: n,
			tone: "warm",
		},
	}));
	expect(threadsIn(same)).toBe(1);
	// another config is another question, so is another node
	expect(
		threadsIn([
			caseOf(1, { input: { a: 1 }, configurable: { job: 1 } }),
			caseOf(2, { input: { a: 1 }, configurable: { job: 2 } }),
		]),
	).toBe(2);
	expect(
		threadsIn([
			caseOf(1, { input: { a: 1 } }),
			caseOf(2, { input: { a: 1 }, node: "plan" }),
		]),
	).toBe(2);
	// 1 and 2 share a thread, 2 and 3 an input: one
	expect(
		threadsIn([
			caseOf(1, { thread: "x" }),
			caseOf(2, { thread: "x", input: { q: "same" } }),
			caseOf(3, { thread: "y", input: { q: "same" } }),
			caseOf(4, { thread: "z" }),
		]),
	).toBe(2);
});

test("with no thread a run stands for itself, and an empty state joins nothing", () => {
	expect(threadsIn(nine(() => ({})))).toBe(9);
	expect(threadsIn(nine(() => ({ input: {} })))).toBe(9);
	expect(threadsIn(nine(() => ({ sourceRun: "r1" })))).toBe(1);
});

test("T14: a group (a person, a source) counts once, whatever threads its cases are from", () => {
	const cases = Array.from({ length: 24 }, (_, n) =>
		caseOf(n, { group: `person:${n % 12}`, thread: `t${n}` }),
	);
	expect(Cases.countedOf(cases)).toEqual({ count: 24, threads: 12 });
});

test("T131: a whole graph's cases are joined by input only on the same seed: 12 app conversations, ids in their inputs, are 12", () => {
	const id = (n: number) =>
		`0000000${n % 10}-aaaa-4bbb-8ccc-${String(n).padStart(12, "0")}`;
	// 132 cases: 11 an application thread, each application its id in the input and its own items in its seed
	const cases = Array.from({ length: 132 }, (_, n) => {
		const app = Math.floor(n / 11);
		return caseOf(n, {
			node: "app",
			thread: `thread-${app}`,
			input: { userId: `u${app % 4}`, applicationId: id(app) },
			seed: {
				namespaces: [["applications", id(app)]],
				items: [{ namespace: ["applications", id(app)], key: "cv", value: n }],
			},
		});
	});
	expect(threadsIn(cases)).toBe(12);
	// one input on one seed, recorded on two threads: two conversations, each its root's thread (T131 reopened)
	const seed = { namespaces: [["a"]], items: [] };
	expect(
		threadsIn([
			caseOf(1, { thread: "t1", input: { a: 1 }, seed }),
			caseOf(2, { thread: "t2", input: { a: 1 }, seed }),
		]),
	).toBe(2);
});

test("a tag never splits a thread: its turns are one conversation whichever of them are tagged, under the first group named", () => {
	const at = (minute: number) => `2026-12-19T10:0${minute}:00.000Z`;
	const turns = [
		caseOf(1, { thread: "ana", startedAt: at(1), group: "ana" }),
		caseOf(2, { thread: "ana", startedAt: at(2) }),
		caseOf(3, { thread: "ana", startedAt: at(3), group: "somebody else" }),
		// the same person on another thread (T14)
		caseOf(4, { thread: "ana again", startedAt: at(4), group: "ana" }),
		caseOf(5, { thread: "ben", startedAt: at(5) }),
	];
	expect(threadsIn(turns)).toBe(2);
	expect(threadsIn(turns.toReversed())).toBe(2);
	expect(Cases.threadsOf(turns.toReversed()).get("c3")).toBe("ana");
});
