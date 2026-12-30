import { expect, test } from "bun:test";
import type { ActivityRow, AgentCommand } from "@graph-bench/contracts";
import { commandWords, shownRowsOf } from "./command-rows";

const at = (second: number) =>
	new Date(Date.UTC(2026, 11, 30, 10, 0, second)).toISOString();
const verb = (seq: number, command: string): ActivityRow => ({
	seq,
	at: at(seq),
	kind: "verb",
	act: true,
	graphId: "support",
	run: `r${seq}`,
	command,
	text: `support/r${seq} success`,
});
const typed = (second: number, command: string): AgentCommand => ({
	id: `c${second}`,
	at: at(second),
	command,
	exit: 0,
	act: false,
	tokens: 10,
});
const said = (rows: ActivityRow[], commands: AgentCommand[]) =>
	shownRowsOf(rows, commands).map((row) =>
		"line" in row
			? `bench: ${row.line.row.text}`
			: `${row.command.kept ? "" : "of before: "}${commandWords(row.command)}`,
	);

test("each command typed is a row, a repeat too, in time with what the bench did on its own", () => {
	const bench: ActivityRow = {
		seq: 5,
		at: at(5),
		kind: "event",
		act: false,
		text: "server gone",
	};
	expect(
		said(
			[bench],
			[typed(2, "gbench show"), typed(3, "gbench show"), typed(8, "gbench")],
		),
	).toEqual(["show", "show", "bench: server gone", "gbench"]);
});

test("what the records say of a command kept, its run's start and end among it, is said by that command alone", () => {
	const started: ActivityRow = {
		...verb(4, ""),
		kind: "event",
		run: "r6",
		command: undefined,
		text: "support/r6 running",
	};
	expect(
		said(
			[started, verb(6, "gbench run support")],
			[typed(6, "gbench run support")],
		),
	).toEqual(["run support"]);
});

test("a command of before its answers were kept stands, with the line the records say of it", () => {
	const rows = [verb(1, "gbench run support"), verb(40, "gbench run support")];
	expect(said(rows, [typed(41, "gbench run support")])).toEqual([
		"of before: run support",
		"run support",
	]);
});

test("one typed with --json is a row of its own alone, though the bench notes it without", () => {
	expect(said([verb(2, "gbench")], [typed(3, "gbench --json")])).toEqual([
		"--json",
	]);
	expect(
		said([verb(2, "gbench show")], [typed(3, "gbench show --json --pretty")]),
	).toEqual(["show --json --pretty"]);
});
