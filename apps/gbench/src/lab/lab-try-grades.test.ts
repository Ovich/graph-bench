// The marks on each try of a lab (D10): a try sent under an experiment carries only the marks that experiment counts
// (filed from its agreement), a try sent under none carries every one, newest per grader and check.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { experimentVerb } from "../experiment";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { labDetail } from "./lab-reads";

test("a try sent under the experiment counts its marks only; one sent under none counts all", async () => {
	let now = Date.parse("2026-12-11T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const home = mkdtempSync(join(tmpdir(), "gbench-trygrades-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: RECORDED,
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	const sent = (n: number, experiment?: number, kind: "try" | "ask" = "try") =>
		records.tries.add({
			variant: "w",
			round: kind === "ask" ? 2 : 1,
			n,
			kind,
			status: "answered",
			cost: 0,
			sentMs: n,
			response: { content: [{ type: "text", text: "a" }] },
			...(experiment ? { experiment } : {}),
		});
	const mark = (n: number, ok: boolean, by: string, check?: string) =>
		records.grades.add({
			target: { kind: "try", variant: "w", n },
			ok,
			why: "w",
			by,
			...(check ? { check } : {}),
		});

	mark(1, false, "early"); // before the agreement: the experiment does not count it
	mark(2, false, "early");
	await experimentVerb(context, {
		verb: "experiment",
		args: ["q"],
		flags: { agreed: "yes" },
		folder: ".",
		inputText: JSON.stringify({
			good: "g",
			read: ["response.text"],
			cases: "w",
			self_check: false,
			budget: 5,
			involve: "on [keep]",
			peers: [],
		}),
	});
	sent(1, 1);
	sent(2, 1);
	sent(3); // under no experiment
	sent(1, 1, "ask");
	mark(1, true, "ids", "short");
	mark(1, false, "ids", "short"); // regraded: the newest counts
	mark(3, true, "ids");
	mark(3, true, "early");

	const marks = Object.fromEntries(
		(labDetail(context, "w")?.rounds ?? [])
			.flatMap((round) => round.tries)
			.filter((each) => each.kind === "try")
			.map((each) => [each.n, each.grades]),
	);
	expect(marks[1]).toEqual([{ by: "ids", check: "short", pass: false }]);
	expect(marks[2]).toBeUndefined();
	expect(marks[3]).toEqual([
		{ by: "ids", pass: true },
		{ by: "early", pass: true },
	]);
	const asks = (labDetail(context, "w")?.rounds ?? [])
		.flatMap((round) => round.tries)
		.filter((each) => each.kind === "ask");
	expect(asks.every((each) => each.grades === undefined)).toBe(true);
});
