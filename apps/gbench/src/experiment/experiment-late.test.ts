// Late peer verdicts, the end's roster, a try's asks and a variant's children in the brief (exp-reading-2#1250).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { Experiment, experimentVerb } from ".";
import { briefOf } from "./experiment-reads";
import { decideJudged } from "./judged.test-support";

async function opened(peers: string[] = ["p", "q"]) {
	let now = Date.parse("2026-12-11T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const home = mkdtempSync(join(tmpdir(), "gbench-late-"));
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
	const verb = (
		args: string[],
		flags: Record<string, string | boolean>,
		inputText?: string,
	) =>
		experimentVerb(context, {
			verb: "experiment",
			args,
			flags,
			folder: ".",
			...(inputText ? { inputText } : {}),
		});
	const mandate = (question: string) =>
		verb(
			[question],
			{ agreed: "yes" },
			JSON.stringify({
				good: "g",
				read: ["response.text"],
				budget: 5,
				cases: "w",
				self_check: false,
				involve: "together",
				peers: peers.map((name) => ({ name, looks_for: "r" })),
			}),
		);
	await mandate("q");
	const tried = (
		variant: string,
		n: number,
		kind: "try" | "ask" = "try",
		text = "same",
		round = 1,
	) => {
		const gated = Experiment.gate(context, {
			lab: "w",
			variant,
			kind: "counted",
		});
		records.tries.add({
			variant,
			round,
			n,
			kind,
			status: "answered",
			cost: 0,
			sentMs: n,
			response: { content: [{ type: "text", text }] },
			...(gated.go && gated.experiment !== undefined
				? { experiment: gated.experiment }
				: {}),
		});
	};
	const verdict = (variant: string, kind: string, what: string, by?: string) =>
		decideJudged(context, {
			verb: "verdict",
			args: [`v:${variant}`, kind, what],
			flags: by ? { by } : {},
			folder: ".",
		});
	return { context, records, tried, verdict, verb, mandate };
}

test("a peer's verdict after --end is filed late, even while another experiment is open", async () => {
	const { context, tried, verdict, verb, mandate } = await opened();
	tried("w", 1);
	await verb([], { end: true });
	await mandate("another question");
	const late = await verdict("w", "next", "seen after the end", "p");
	expect(late.exit).toBe(EXIT.done);
	expect(late.text).toContain("filed late, exp:1 ended");
	expect(late.next).toContain("gbench show exp:1 --by p");
	expect(briefOf(context, "v:w", undefined).text).toMatch(
		/seen after the end.*late/,
	);
	expect((await Experiment.show(context, "exp:1", undefined)).text).toMatch(
		/seen after the end.*late/,
	);
});

test("after --end the agent's own verdict and a peer outside the mandate stay refused; kept is unchanged", async () => {
	const { context, tried, verdict, verb } = await opened();
	tried("w", 1);
	const ended = await verb([], { end: true });
	expect(ended.text).toContain("kept: none");
	expect((await verdict("w", "keep", "mine")).exit).toBe(EXIT.refused);
	expect((await verdict("w", "next", "who", "stranger")).exit).toBe(
		EXIT.refused,
	);
	await verdict("w", "keep", "late keep", "p");
	expect(
		(await Experiment.show(context, "exp:1", undefined)).text,
	).not.toContain("kept: v:w");
});

test("--end names the peers not filed on the last try round, nothing when all filed or the last round is an ask", async () => {
	const first = await opened();
	first.tried("w", 1);
	await first.verdict("w", "next", "fine", "p");
	const ended = await first.verb([], { end: true });
	expect(ended.text).toContain("peers not filed on round 1: q");
	expect(ended.next).toContain("gbench show v:w --brief --by q");

	const all = await opened();
	all.tried("w", 1);
	await all.verdict("w", "next", "a", "p");
	await all.verdict("w", "next", "b", "q");
	all.tried("w", 1, "ask", "because", 2);
	expect((await all.verb([], { end: true })).text).not.toContain(
		"peers not filed",
	);
});

test("the brief shows each ask under its try and the variant's children across labs", async () => {
	const { context, records, tried } = await opened([]);
	tried("w", 1);
	tried("w", 1, "ask", "the profile does not back it\nmore", 2);
	tried("w", 1, "ask", "second reason", 3);
	records.labs.create({
		name: "other",
		source: { from: "variant", variant: "w" },
		folder: "x",
	});
	records.variants.add({
		name: "child",
		lab: "other",
		snapshot: "s",
		parent: "w",
		changes: [],
	});
	const brief = briefOf(context, "v:w", undefined);
	expect(brief.text).toContain(
		"v:w/t:1 asked why: the profile does not back it",
	);
	expect(brief.text).toContain("v:w/t:1 asked why: second reason");
	expect(brief.text).toContain("child: v:child");
	expect(brief.next).toContain("gbench show v:child --brief");
});
