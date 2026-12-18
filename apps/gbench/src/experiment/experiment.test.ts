// The experiment's rules (experiments#D27): the gate's order, each involve mode's stop, the question's spend across
// its experiments, the keep and the human's yes, the peers' blindness. Rounds are written to the records as the lab
// writes them; nothing is sent.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { Experiment, experimentVerb } from ".";
import { decideJudged } from "./judged.test-support";

const clock = () => new Date("2026-12-05T10:00:00Z");
const QUESTION = "Can write give a shorter report that keeps every fact?";

function projectWith(involve: string, budget = 0.05) {
	const home = mkdtempSync(join(tmpdir(), "gbench-exp-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: RECORDED,
		folder: join(folder, "w"),
	});
	for (const name of ["w", "w-2", "w-3", "w-4"])
		records.variants.add({ name, lab: "w", snapshot: "s", changes: [] });
	const mandate = JSON.stringify({
		good: "every fact kept, shorter",
		read: ["response.content[0].text"],
		cases: "w",
		self_check: false,
		budget,
		involve,
		peers: [{ name: "editor", looks_for: "a terse editor" }],
	});
	return { context, records, mandate };
}

const request = (
	verb: VerbRequest["verb"],
	args: string[],
	flags: Record<string, string | boolean> = {},
	inputText?: string,
): VerbRequest => ({
	verb,
	args,
	flags,
	folder: ".",
	...(inputText ? { inputText } : {}),
});

type Project = ReturnType<typeof projectWith>;

async function openAgreed(project: Project, question = QUESTION) {
	const opened = await experimentVerb(
		project.context,
		request("experiment", [question], { agreed: "yes, go" }, project.mandate),
	);
	expect(opened.exit).toBe(EXIT.done);
}

/** One round as the lab records it, under the experiment the gate let it go in. */
function sendRound(project: Project, variant: string, cost = 0.001) {
	const gated = Experiment.gate(project.context, {
		lab: "w",
		variant,
		kind: "counted",
	});
	if (!gated.go) return gated;
	const round = project.records.tries.lastRoundOf(variant) + 1;
	project.records.tries.add({
		variant,
		round,
		n: 1,
		kind: "try",
		status: "answered",
		cost,
		sentMs: 1,
		...(gated.experiment === undefined ? {} : { experiment: gated.experiment }),
	});
	return gated;
}

const exitOf = (gated: ReturnType<typeof sendRound>) =>
	gated.go ? EXIT.done : gated.exit;

test("without an experiment the baseline's free tries and asks go; a counted send is refused, exit 2", () => {
	const project = projectWith("together");
	const free = Experiment.gate(project.context, {
		lab: "w",
		variant: "w",
		kind: "free",
	});
	expect(free.go).toBe(true);
	expect(exitOf(sendRound(project, "w-2"))).toBe(EXIT.refused);
});

test("the gate's order: paused, then not agreed, then a due stop, then the budget", async () => {
	const project = projectWith("every 1 rounds", 0.0015);
	await experimentVerb(
		project.context,
		request("experiment", [QUESTION], {}, project.mandate),
	);
	Experiment.pause(project.context);
	const paused = sendRound(project, "w-2");
	expect(!paused.go && paused.why).toContain("paused by the human");
	await Experiment.continue(project.context, "page");
	const proposed = sendRound(project, "w-2");
	expect(!proposed.go && proposed.why).toContain("the mandate is not agreed");
	expect(exitOf(proposed)).toBe(EXIT.waitingOnHuman);
	await experimentVerb(
		project.context,
		request("experiment", [], { ok: "go" }),
	);
	expect(exitOf(sendRound(project, "w-2", 0.001))).toBe(EXIT.done);
	const stopped = sendRound(project, "w-3");
	expect(exitOf(stopped)).toBe(EXIT.waitingOnHuman);
	await experimentVerb(
		project.context,
		request("experiment", [], { asked: "go on?", answer: "yes" }),
	);
	expect(exitOf(sendRound(project, "w-3", 0.001))).toBe(EXIT.done);
	await experimentVerb(
		project.context,
		request("experiment", [], { asked: "again?", answer: "yes" }),
	);
	// $0.002 spent of $0.0015: refused, exit 2, whatever the send
	const reached = Experiment.gate(project.context, {
		lab: "w",
		variant: "w",
		kind: "free",
	});
	expect(!reached.go && reached.exit).toBe(EXIT.refused);
});

test("each involve mode stops where it says", async () => {
	const after = async (involve: string, rounds: number) => {
		const project = projectWith(involve, 1);
		await openAgreed(project);
		for (let at = 0; at < rounds; at++)
			expect(exitOf(sendRound(project, "w-2", 0.004))).toBe(EXIT.done);
		return { project, next: exitOf(sendRound(project, "w-3", 0.004)) };
	};
	// ideas-and-judge#1265: another idea waits for the agent's verdict first, then for the human
	expect((await after("together", 1)).next).toBe(EXIT.refused);
	expect((await after("at-end", 5)).next).toBe(EXIT.done);
	expect((await after("every 2 rounds", 1)).next).toBe(EXIT.done);
	expect((await after("every 2 rounds", 2)).next).toBe(EXIT.waitingOnHuman);
	expect((await after("every $0.01", 2)).next).toBe(EXIT.done);
	expect((await after("every $0.01", 3)).next).toBe(EXIT.waitingOnHuman);
	expect((await after("on [budget 0.5]", 100)).next).toBe(EXIT.done);
	const share = projectWith("on [budget 0.5]", 0.01);
	await openAgreed(share);
	sendRound(share, "w-2", 0.006);
	expect(exitOf(sendRound(share, "w-3"))).toBe(EXIT.waitingOnHuman);
	const flags = await after("on [against-good]", 1);
	await experimentVerb(
		flags.project.context,
		request("experiment", [], { flag: "against-good", why: "drops a date" }),
	);
	expect(exitOf(sendRound(flags.project, "w-3"))).toBe(EXIT.waitingOnHuman);
	const unnamed = await after("on [keep]", 1);
	await experimentVerb(
		unnamed.project.context,
		request("experiment", [], { flag: "against-good", why: "drops a date" }),
	);
	expect(exitOf(sendRound(unnamed.project, "w-3"))).toBe(EXIT.done);
});

test("the budget is the question's, across its experiments", async () => {
	const project = projectWith("at-end", 0.01);
	await openAgreed(project);
	sendRound(project, "w-2", 0.004);
	await experimentVerb(
		project.context,
		request("experiment", [], { end: true }),
	);
	const second = {
		...project,
		mandate: project.mandate.replace("0.01", "0.003"),
	};
	await openAgreed(second);
	const refused = sendRound(second, "w-3");
	expect(exitOf(refused)).toBe(EXIT.refused);
	expect(!refused.go && refused.why).toContain("$0.0040 of $0.0030");
});

test("a keep waits for the human's yes, stops sends meanwhile, and holds with it; an answer alone never holds it", async () => {
	const project = projectWith("on [keep]");
	await openAgreed(project);
	sendRound(project, "w-2");
	const waiting = await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "keeps every fact"]),
	);
	expect(waiting.exit).toBe(EXIT.waitingOnHuman);
	expect(exitOf(sendRound(project, "w-3"))).toBe(EXIT.waitingOnHuman);
	await experimentVerb(
		project.context,
		request("experiment", [], { asked: "keep it?", answer: "let me look" }),
	);
	const kept = () =>
		project.records.verdicts
			.ofVariant("w-2")
			.some((each) => each.kind === "keep" && each.state === "held");
	expect(kept()).toBe(false);
	const held = await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "keeps every fact"], {
			agreed: "yes, keep it",
		}),
	);
	expect(held.exit).toBe(EXIT.done);
	expect(kept()).toBe(true);
});

test("a peer reads --by blind until it files, then sees every verdict", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	sendRound(project, "w-2");
	await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "drop", "loses a fact"]),
	);
	const before = Experiment.brief(project.context, "v:w-2", "editor");
	expect(before.text).not.toContain("loses a fact");
	const stranger = await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "drop", "too long"], { by: "nobody" }),
	);
	expect(stranger.exit).toBe(EXIT.refused);
	const filed = await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "terse enough"], { by: "editor" }),
	);
	expect(filed.text).toContain("loses a fact");
	expect(Experiment.brief(project.context, "v:w-2", "editor").text).toContain(
		"loses a fact",
	);
});

test("show v:<variant>'s verdicts are hidden --by a peer until it files, then shown", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	sendRound(project, "w-2");
	await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "drop", "loses a fact"]),
	);
	const section = () =>
		Experiment.verdicts(project.context, "w-2", "editor").join("\n");
	expect(section()).not.toContain("loses a fact");
	expect(
		Experiment.verdicts(project.context, "w-2", undefined).join("\n"),
	).toContain("loses a fact");
	await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "terse enough"], { by: "editor" }),
	);
	expect(section()).toContain("loses a fact");
});

test("show '@exp' --by a peer before it filed shows no verdict and no yes on one, in its text and its --json", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	sendRound(project, "w-2");
	await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "thirty percent shorter"], {
			agreed: "yes keep it",
		}),
	);
	const blind = Experiment.show(project.context, "@exp", "editor");
	const read = `${blind.text}\n${JSON.stringify(blind.data)}`;
	expect(read).not.toContain("thirty percent shorter");
	expect(read).not.toContain("yes keep it");
	const whole = Experiment.show(project.context, "@exp", undefined);
	expect(JSON.stringify(whole.data)).toContain("yes keep it");
	expect((whole.data as { question?: string }).question).toBe(QUESTION);
});

test("the human's yes on a keep carries its own time, not the keep's first filing", async () => {
	let now = new Date("2026-12-05T10:00:00Z");
	const project = projectWith("at-end");
	const records = Records.open(project.context.folder, {
		home: join(project.context.folder, ".."),
		clock: () => now,
	});
	const context = { ...project.context, records, clock: () => now };
	await openAgreed({ ...project, context, records });
	sendRound({ ...project, context, records }, "w-2");
	await decideJudged(context, request("verdict", ["v:w-2", "keep", "terse"]));
	now = new Date("2026-12-05T10:05:00Z");
	await decideJudged(
		context,
		request("verdict", ["v:w-2", "keep", "terse"], { agreed: "yes" }),
	);
	const yes = Experiment.detail(context, "exp:1")?.humanWords.find(
		(words) => words.on === "verdict",
	);
	expect(yes?.at).toBe("2026-12-05T10:05:00.000Z");
});

test("a peer's verdict prints no next: line without its --by", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	sendRound(project, "w-2");
	const filed = await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "drop", "too long"], { by: "editor" }),
	);
	expect(filed.next.length).toBeGreaterThan(0);
	for (const line of filed.next) expect(line).toContain("--by editor");
});

test("a failed call's changed round is no baseline and compares with nothing (call-labs#D14)", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	project.records.labs.create({
		name: "f",
		source: RECORDED,
		folder: join(project.context.folder, "f"),
		error: "refused",
	});
	project.records.variants.add({
		name: "f",
		lab: "f",
		snapshot: "s",
		changes: [],
		match: { verdict: "nothing to compare", why: "the call failed" },
	});
	const gated = Experiment.gate(project.context, {
		lab: "f",
		variant: "f",
		kind: "counted",
	});
	expect(gated.go).toBe(true);
	project.records.tries.add({
		variant: "f",
		round: 1,
		n: 1,
		kind: "try",
		status: "failed",
		sentMs: 1,
		...(gated.go && gated.experiment !== undefined
			? { experiment: gated.experiment }
			: {}),
	});
	const detail = Experiment.detail(project.context, "1");
	const group = detail?.calls.find((each) => each.lab === "f");
	expect(group?.rounds[0]?.dot).toBe("open");
	expect(group?.rounds[0]?.match?.verdict).toBe("nothing to compare");
});

test("each round says its peers filed or not; a peer reads only its own, and no next line (exp-reading#1249)", async () => {
	const project = projectWith("at-end");
	await openAgreed(project);
	sendRound(project, "w-2");
	const agent = Experiment.show(project.context, "@exp", undefined);
	expect(agent.text).toContain("peers: editor not filed");
	expect(agent.next.join("\n")).toContain("--by editor");
	expect(Experiment.brief(project.context, "v:w-2", undefined).text).toContain(
		"peers: editor not filed",
	);
	expect(Experiment.brief(project.context, "v:w-2", "editor").text).toContain(
		"you: not filed",
	);
	const blind = Experiment.show(project.context, "@exp", "editor");
	expect(blind.next.join("\n")).not.toContain("--by editor");
	await decideJudged(
		project.context,
		request("verdict", ["v:w-2", "keep", "terse enough"], { by: "editor" }),
	);
	expect(Experiment.show(project.context, "@exp", undefined).text).toContain(
		"peers: editor filed",
	);
});

test("a proposal agreed at once says its state once, agreed; one not agreed says not agreed (F12)", async () => {
	const both = projectWith("together");
	const agreedAtOnce = await experimentVerb(
		both.context,
		request("experiment", [QUESTION], { agreed: "yes, go" }, both.mandate),
	);
	expect(agreedAtOnce.text).toContain("exp:1 (draft) created");
	expect(agreedAtOnce.text).toContain("running, agreed");
	expect(agreedAtOnce.text).not.toContain("not agreed");
	expect(agreedAtOnce.text).not.toContain("once they agree");
	expect(agreedAtOnce.text.match(/^exp:1 {2}/gm)).toHaveLength(1);

	const alone = projectWith("together");
	const proposedOnly = await experimentVerb(
		alone.context,
		request("experiment", [QUESTION], {}, alone.mandate),
	);
	expect(proposedOnly.text).toContain("exp:1 (draft) created");
	expect(proposedOnly.text).toContain("step 4 start is on the page");
	expect(proposedOnly.next).toEqual(["gbench experiment --ok '<their words>'"]);
});
