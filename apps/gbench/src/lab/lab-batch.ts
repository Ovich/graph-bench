// `gbench resend --tag <t>` (lab-tags#1256 §4.2): each tagged lab's current variant, as it was stored, resent as one
// batch, gated and priced once before any send, one round per lab; one row per lab, counted from the records.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Cost } from "../cost";
import { Experiment, type GateAnswer } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { refused } from "../lib/verb-answers";
import type { LabRecord } from "../records";
import { benchKeyMissing } from "./anthropic-endpoint";
import { NEW_LAB_USER_FILE, TRIES_DEFAULT } from "./consts";
import type { LabContext } from "./lab-context";
import { readBody, readIndex } from "./lab-folder";
import {
	boundOf,
	gatedSendOf,
	gateRefusal,
	keyRefusal,
	labAnswer,
	launchedPlan,
	modelOf,
	nRefusal,
	type PlannedVariant,
	type PreparedSend,
	prepared,
	requiredMissingIn,
	sentAnswer,
} from "./lab-sending";

/** A lab's current variant: its index's base, else its recorded baseline (named as the lab, never sent). */
export const currentVariantOf = (lab: LabRecord): string =>
	readIndex(lab.folder).base ?? lab.name;

/** The tagged labs, oldest first, or the refusal naming the tags held. */
export function taggedLabs(
	context: LabContext,
	tag: string,
	kind: string,
): LabRecord[] | VerbAnswer {
	const labs = context.records.labs.tagged(tag);
	if (labs.length) return labs;
	const held = [
		...new Set(context.records.labs.list().flatMap((lab) => lab.tags)),
	];
	return refused(
		context,
		kind,
		held.length
			? `no lab tagged ${tag}; tags held: ${held.join(", ")}`
			: `no lab tagged ${tag}; no lab has a tag`,
		["gbench lab --help"],
	);
}

interface Planned {
	send: PreparedSend;
	plan: PlannedVariant;
}

/** What the batch sends of one lab, built from what the lab stored, never from its folder's files; else why not. */
function plannedOf(context: LabContext, lab: LabRecord): Planned | string {
	const index = readIndex(lab.folder);
	if (index.base) {
		const send = prepared(context, `v:${index.base}`, {});
		if ("exit" in send) return send.text.split("\n")[0] ?? "";
		const plan = send.plans[0];
		return plan ? { send, plan } : `v:${index.base} has nothing to send`;
	}
	if (lab.error || lab.source.from === "variant")
		return `never sent; send it once with ${gbenchLine("resend", lab.name)}`;
	const recorded = readBody(lab.folder, null);
	if (!recorded) return "the lab's recorded body is missing";
	const missing = requiredMissingIn(recorded.files);
	if (missing) return `${missing} is missing: the API requires it`;
	if (lab.source.from === "new" && !recorded.files[NEW_LAB_USER_FILE]?.trim())
		return `write ${NEW_LAB_USER_FILE} first`;
	const plan: PlannedVariant = {
		name: lab.name,
		isNew: true,
		written: recorded,
		changes: [],
		checks: lab.source.from !== "request",
		free: true,
	};
	const send: PreparedSend = {
		lab,
		index,
		files: recorded.files,
		edits: {},
		ignored: [],
		without: [],
		direct: false,
		plans: [plan],
	};
	return { send, plan };
}

/** An upper-leaning price of n tries: the body's bytes / 4 in, max_tokens out (default 4096); null when unpriced. */
function estimateOf(
	context: LabContext,
	plan: PlannedVariant,
	n: number,
): number | null {
	const body = plan.written.body;
	const input = Math.ceil(body.length / 4);
	const maxTokens = (
		JSON.parse(body.toString("utf8")) as { max_tokens?: unknown }
	).max_tokens;
	const priced = Cost.ofUsage(context, modelOf(plan.written), {
		input,
		plain: input,
		read: 0,
		written: 0,
		output: typeof maxTokens === "number" ? maxTokens : 4096,
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
	});
	return priced.cost === null ? null : priced.cost * n;
}

const NONE = { answered: 0, failed: 0, sending: 0, notSent: 0 };

interface Row {
	lab: string;
	variant?: string;
	round?: number;
	why?: string;
	answered: number;
	failed: number;
	sending: number;
	notSent: number;
	/** The round's try 1 failed: the others were never sent. */
	firstFailed?: boolean;
	/** The first failed try's status, type and message. */
	error?: string;
	cost?: number;
}

/** A sent lab's row, its counts read from the records (a round still sending reads the same). */
function sentRow(
	context: LabContext,
	lab: string,
	variant: string,
	round: number,
	n: number,
): Row {
	const tries = context.records.tries
		.ofVariant(variant)
		.filter((each) => each.round === round && each.kind === "try");
	const count = (status: string) =>
		tries.filter((each) => each.status === status).length;
	return {
		lab,
		variant,
		round,
		answered: count("answered"),
		failed: count("failed"),
		sending: count("sending"),
		notSent: n - tries.length,
		firstFailed: tries[0]?.status === "failed",
		error: tries.find((each) => each.status === "failed")?.error,
		cost: tries.reduce((sum, each) => sum + (each.cost ?? 0), 0),
	};
}

function rowLine(row: Row, n: number): string {
	if (!row.variant) return `${row.lab}  ${row.why}`;
	const parts = [
		row.answered ? `${row.answered} answered` : "",
		row.failed ? `${row.failed} failed` : "",
		row.sending ? `${row.sending} sending` : "",
		row.notSent
			? `${row.notSent} ${row.firstFailed ? "not sent (try 1 failed)" : "not started"}`
			: "",
	].filter(Boolean);
	return `${row.lab}  v:${row.variant}  round ${row.round}  ${n} tries: ${parts.join(", ")}${row.error ? `  ${row.error}` : ""}`;
}

/** `gbench resend --tag <t> [--n N] [--why '…']`; the why is recorded on a variant never sent before. */
export async function sentTagged(
	context: LabContext,
	tag: string,
	given: number | undefined,
	why: string | undefined,
): Promise<VerbAnswer> {
	const nRefused = nRefusal(context, `--tag ${tag}`, given);
	if (nRefused) return nRefused;
	const n = given ?? TRIES_DEFAULT;
	const labs = taggedLabs(context, tag, "resend");
	if (!Array.isArray(labs)) return labs;
	const keyMissing = benchKeyMissing(context.send);
	if (keyMissing) {
		const { why, next } = keyRefusal(keyMissing, context);
		return refused(context, "resend", why, next);
	}
	const planned = labs.map((lab) => ({ lab, plan: plannedOf(context, lab) }));
	const sends = planned.flatMap(({ plan }) =>
		typeof plan === "string" ? [] : [plan],
	);
	const estimates = sends.map((each) => estimateOf(context, each.plan, n));
	const known = estimates.reduce<number>((sum, each) => sum + (each ?? 0), 0);
	const unpriced = estimates.filter((each) => each === null).length;
	const gated: GateAnswer = Experiment.gateAll(
		context,
		sends.map((each) => gatedSendOf(context, each.send.lab, each.plan, n, why)),
	);
	if (!gated.go) return gateRefusal(context, `tag:${tag}`, gated);
	const experiment =
		gated.experiment === undefined
			? undefined
			: context.records.experiments.current();
	const left = experiment
		? experiment.mandate.budget -
			context.records.experiments.questionSpendOf(experiment.question)
		: Infinity;
	if (experiment && known > left) {
		const fits = Math.floor((left / known) * n);
		return refused(
			context,
			"resend",
			`would spend about ${moneyText(known)} on ${sends.length} labs (${n} tries each); ${moneyText(left)} left of ${moneyText(experiment.mandate.budget)}: lower --n or agree a larger budget with the person`,
			[
				fits >= 1
					? gbenchLine("resend", "--tag", tag, "--n", String(fits))
					: "gbench show '@exp'",
			],
		);
	}
	const head = experiment
		? `tag ${tag}: ${labs.length} labs, ${n} tries each, under exp:${experiment.id}; about ${moneyText(known)} by estimate, ${moneyText(left)} left of ${moneyText(experiment.mandate.budget)}`
		: `tag ${tag}: ${labs.length} labs, ${n} tries each, free original-context tries (no experiment)`;
	// one lab after another, each lab's tries as one resend sends them: all at once meets the API's concurrency limit
	const launched = new Map<string, { round: number; done: Promise<unknown> }>();
	let queued = true;
	let keyRefused = false;
	const all = (async () => {
		for (const each of sends) {
			const sent = launchedPlan(
				context,
				each.send,
				each.plan,
				n,
				gated.experiment,
				why,
			);
			launched.set(each.send.lab.name, sent);
			const { tries } = await sent.done;
			// the API refused the key: every lab after this one would fail the same
			keyRefused = tries.some((each) => each.answer.status === 401);
			if (keyRefused) break;
		}
		queued = false;
	})();
	// the labs still queued when the verb answers
	context.holdFor?.(all);
	await Promise.race([all, boundOf(context)]);
	const rows = planned.map(({ lab, plan }): Row => {
		const sent = launched.get(lab.name);
		if (typeof plan === "string")
			return { lab: lab.name, why: `not sent: ${plan}`, ...NONE };
		if (!sent)
			return {
				lab: lab.name,
				why: keyRefused
					? "not sent: the API refused the key (401)"
					: "queued: sent after the labs before it",
				...NONE,
			};
		return sentRow(context, lab.name, plan.plan.name, sent.round, n);
	});
	const spent = rows.reduce((sum, row) => sum + (row.cost ?? 0), 0);
	const lines = [
		unpriced ? `${head}; ${unpriced} labs unpriced, not in the estimate` : head,
		...rows.map((row) => rowLine(row, n)),
		...(launched.size ? [`spent ${moneyText(spent)} on this batch`] : []),
		...(Experiment.spendLine(context) ?? []),
	];
	const stillSending = queued || rows.some((row) => row.sending > 0);
	const short = rows.some((row) => !row.variant || row.answered === 0);
	const firstSent = rows.find((row) => row.variant);
	const answer = launched.size ? sentAnswer : labAnswer;
	return answer(
		context,
		`tag:${tag}`,
		lines.join("\n"),
		[
			gbenchLine("rates", "--tag", tag),
			...(firstSent
				? [gbenchLine("show", `v:${firstSent.variant}`, "--answers", "--json")]
				: []),
		],
		stillSending ? EXIT.stillRunning : short ? EXIT.failed : EXIT.done,
		{
			tag,
			n,
			...(experiment ? { experiment: experiment.id } : {}),
			estimate: { dollars: known, unpriced },
			spent,
			labs: rows.map(({ firstFailed, cost, ...row }) => ({
				...row,
				sent: !!row.variant,
			})),
		},
	);
}
