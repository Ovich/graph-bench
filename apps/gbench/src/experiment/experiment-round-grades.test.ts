// A round's try grades in show '@exp' and exp:<n> (exp-reading-3#1253): per grader, newest per target, counted
// over that round's tries only; none on ask rounds and none under any --by reader, in text and JSON.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { Experiment, experimentVerb } from ".";

async function graded() {
	let now = Date.parse("2026-12-11T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const home = mkdtempSync(join(tmpdir(), "gbench-rgrades-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	await experimentVerb(context, {
		verb: "experiment",
		args: ["q"],
		flags: { agreed: "yes" },
		folder: ".",
		inputText: JSON.stringify({
			good: "g",
			read: ["response.text"],
			budget: 5,
			involve: "together",
			peers: [{ name: "p", looks_for: "r" }],
		}),
	});
	const tried = (round: number, n: number, kind: "try" | "ask" = "try") => {
		records.tries.add({
			variant: "w",
			round,
			n,
			kind,
			status: "answered",
			cost: 0,
			sentMs: round * 10 + n,
			response: { content: [{ type: "text", text: `a${n}` }] },
			experiment: 1,
		});
	};
	const grade = (n: number, ok: boolean, by: string) =>
		records.grades.add({
			target: { kind: "try", variant: "w", n },
			ok,
			why: "w",
			by,
		});
	return { context, tried, grade };
}

type Rounds = {
	calls: { rounds: { round: number; kind: string; grades?: unknown[] }[] }[];
};

test("each try round shows its grades per grader after the peers line; ask rounds and ungraded rounds none", async () => {
	const { context, tried, grade } = await graded();
	tried(1, 1);
	tried(1, 2);
	tried(2, 3);
	tried(2, 4);
	tried(3, 3, "ask");
	grade(3, true, "ids");
	grade(4, false, "ids");
	grade(4, true, "ids"); // a regrade: the newest counts
	grade(3, true, "scope");
	const shown = await Experiment.show(context, "@exp", undefined);
	const lines = shown.text.split("\n");
	const round2 = lines.findIndex((line) => line.includes("round 2"));
	const peers = lines.findIndex(
		(line, i) => i > round2 && line.includes("peers:"),
	);
	expect(lines[peers + 1]).toBe(
		"    grades: 2 pass / 2 graded (by ids, 1 judged again)",
	);
	expect(lines[peers + 2]).toBe("    grades: 1 pass / 1 graded (by scope)");
	const round1 = lines.findIndex((line) => line.includes("round 1"));
	expect(
		lines.slice(round1, round2).some((line) => line.includes("grades:")),
	).toBe(false);
	const rounds = (shown.data as Rounds).calls[0]?.rounds ?? [];
	expect(rounds.find((each) => each.round === 2)?.grades).toEqual([
		{ by: "ids", pass: 2, graded: 2, regraded: 1 },
		{ by: "scope", pass: 1, graded: 1 },
	]);
	expect(rounds.find((each) => each.round === 1)?.grades).toBeUndefined();
	expect(rounds.find((each) => each.kind === "ask")?.grades).toBeUndefined();
	// exp:<n> shares the code
	expect((await Experiment.show(context, "exp:1", undefined)).text).toContain(
		"grades: 2 pass / 2 graded (by ids, 1 judged again)",
	);
});

test("under any --by reader no grades show, in text or JSON", async () => {
	const { context, tried, grade } = await graded();
	tried(1, 1);
	grade(1, true, "ids");
	const shown = await Experiment.show(context, "@exp", "p");
	expect(shown.text).not.toContain("grades:");
	const rounds = (shown.data as Rounds).calls[0]?.rounds ?? [];
	expect(rounds.every((each) => each.grades === undefined)).toBe(true);
});
