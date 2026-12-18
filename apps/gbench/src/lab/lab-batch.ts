// `gbench resend --tag <t>` (lab-tags#1256 §4.2): each tagged lab's current variant, as it was stored, resent as one
// batch, gated and priced once before any send, one round per lab, side by side as the room takes them; each lab planned
// again at its turn; one row per lab, counted from the records.
import { EXIT, type ExitCode, type VerbAnswer } from "@graph-bench/contracts";
import {
	Experiment,
	type GateAnswer,
	type HeldVersion,
	ORIGINAL,
} from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { refused } from "../lib/verb-answers";
import type { LabRecord, Records } from "../records";
import { benchKeyMissing } from "./anthropic-endpoint";
import {
	IN_FLIGHT_LOOK_MS,
	NEW_LAB_USER_FILE,
	TRIES_DEFAULT,
	TRIES_MOST,
} from "./consts";
import type { LabContext } from "./lab-context";
import { fileChangesOf, keptEndings } from "./lab-files";
import { readBody, readFiles, readIndex } from "./lab-folder";
import { originalFor } from "./lab-reimport";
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
	plannedVariants,
	prepared,
	requiredMissingIn,
	type SendOptions,
	sentAnswer,
	spentText,
	unknownCosts,
} from "./lab-sending";
import { estimateOf, type RoundOutcome } from "./lab-tries";
import { dollarsInFlight, roomOf } from "./send-room";
import { carriedPlanOf } from "./version-carried";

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

/** What a send is for: each tagged lab's current variant, or its request of one version (`--version`). */
interface Target {
	/** None for `--version` alone: every lab of the experiment that has that version. */
	tag?: string;
	/** As it was typed, kept though the labs hold it now: every line said next names it. */
	version?: HeldVersion;
	/** The tagged labs that never had it. */
	leftOut?: string[];
	/** Why each of them could not have it carried over from its edit: what to send instead. */
	notCarried?: string[];
}
const wordsOf = ({ tag, version }: Target): string =>
	[tag ? `tag ${tag}` : "", version?.address ?? ""].filter(Boolean).join(" ");
const argsOf = ({ tag, version }: Target): string[] => [
	...(tag ? ["--tag", tag] : []),
	...(version ? ["--version", version.address] : []),
];
/** Where its answer points: the tag, or the version alone. */
const addressOfTarget = ({ tag, version }: Target): string =>
	tag ? `tag:${tag}` : (version?.address ?? "");

interface Planned {
	send: PreparedSend;
	plan: PlannedVariant;
	/** Made from the lab's edited files by `resend --tag --why`: nothing stored plans it again. */
	fromFiles?: true;
}

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/** What the batch sends of one lab; else why not, a folder that is gone or cannot be read included. */
function plannedOf(
	context: LabContext,
	lab: LabRecord,
	version: HeldVersion | undefined,
): Planned | string {
	try {
		return storedPlanOf(context, lab, version);
	} catch (error) {
		return messageOf(error);
	}
}

/** The open experiment's original, the version a carried edit is applied to. */
const originalOf = (context: LabContext): HeldVersion | undefined => {
	const experiment = context.records.experiments.current();
	return experiment
		? Experiment.versions(context, experiment).get(ORIGINAL)
		: undefined;
};

/** Built from what the lab stored, never from its folder's files. */
function storedPlanOf(
	context: LabContext,
	lab: LabRecord,
	version: HeldVersion | undefined,
): Planned | string {
	const index = readIndex(lab.folder);
	const variant = version ? Experiment.request(version, lab.name) : index.base;
	if (version && !variant)
		return carriedPlanOf(context, lab, version, originalOf(context));
	// a lab's own request a dry look named its original, never stored: its recorded body is what would go
	const isStored = !!variant && !!context.records.variants.get(variant);
	if (variant && (isStored || variant !== lab.name)) {
		const send = prepared(context, `v:${variant}`, {});
		if ("exit" in send) return send.text.split("\n")[0] ?? "";
		const plan = send.plans[0];
		return plan ? { send, plan } : `v:${variant} has nothing to send`;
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

/** The row of a lab with no round, and why. */
const noRound = (lab: string, why: string): Row => ({
	lab,
	why,
	answered: 0,
	failed: 0,
	sending: 0,
	notSent: 0,
});

/** A sent lab's row, its counts read from the records (a round still sending reads the same). */
function sentRow(
	context: LabContext,
	lab: string,
	variant: string,
	round: number,
	{ tries: n, why }: Sent,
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
		error: tries.find((each) => each.status === "failed")?.error ?? why,
		cost: tries.reduce((sum, each) => sum + (each.cost ?? 0), 0),
	};
}

function rowLine(row: Row): string {
	if (!row.variant) return `${row.lab}  ${row.why}`;
	const parts = [
		row.answered ? `${row.answered} answered` : "",
		row.failed ? `${row.failed} failed` : "",
		row.sending ? `${row.sending} sending` : "",
		row.notSent
			? `${row.notSent} ${row.firstFailed ? "not sent (sample 1 failed)" : "not started"}`
			: "",
	].filter(Boolean);
	const n = row.answered + row.failed + row.sending + row.notSent;
	return `${row.lab}  v:${row.variant}  round ${row.round}  ${n} samples: ${parts.join(", ")}${row.error ? `  ${row.error}` : ""}`;
}

// ── a batch ──────────────────────────────────────────────────────────────

/** A lab to send, as it was planned and priced, and how many tries. */
interface Priced extends Planned {
	lab: LabRecord;
	tries: number;
}

/** What became of a lab: its round, or why it was not sent; neither while it waits its turn. */
interface Sent {
	/** The variant this is for, sent or not: what two sends are compared by. */
	planned: string;
	told?: boolean;
	variant?: string;
	round?: number;
	tries: number;
	why?: string;
}

/** Why a batch stopped before its last lab, and the exit that says it. */
interface Stop {
	exit: 1 | 2 | 7;
	why: string;
}

interface Batch {
	of: Target;
	n: number;
	/** Brings each lab to `n` answers in all; absent for a round of `n` on each. */
	missing?: true;
	/** What each lab held before a plain round. */
	heldBefore?: number[];
	labs: Map<string, Sent>;
	experiment?: number;
	stopped?: Stop;
	ended: boolean;
	done: Promise<void>;
}

/** In memory: the batches that run, and those that ended until an answer has said each variant's row. */
const memory = new WeakMap<Records, Set<Batch>>();
function batchesOf(records: Records): Set<Batch> {
	const held = memory.get(records) ?? new Set();
	memory.set(records, held);
	return held;
}
const isFor = ({ labs }: Batch, variants: ReadonlySet<string>): boolean =>
	[...labs.values()].some(
		({ planned, told }) => !told && variants.has(planned),
	);
/** An answer says these variants' rows: no later one has to. */
function told(records: Records, variants: ReadonlySet<string>): void {
	const batches = batchesOf(records);
	for (const batch of [...batches].filter((each) => each.ended)) {
		const all = [...batch.labs.values()];
		for (const sent of all) sent.told ||= variants.has(sent.planned);
		if (all.every((sent) => sent.told)) batches.delete(batch);
	}
}

/** Why the API will answer no other lab now; undefined when only this one failed. */
function stopOf({ tries }: RoundOutcome): Stop | undefined {
	const status = tries.find((each) =>
		[401, 429, 529].includes(each.answer.status),
	)?.answer.status;
	return status === undefined
		? undefined
		: {
				exit: 1,
				why:
					status === 401
						? "the API refused the key (401)"
						: `the API still asks to slow down (${status})`,
			};
}

/**
 * A lab's turn: planned again from what it holds now, so a variant that came meanwhile is never put back, and asked
 * what may stop the batch. Nothing here waits: the round takes its place before another lab is let in.
 */
function turnOf(
	context: LabContext,
	batch: Batch,
	each: Priced,
	why: string | undefined,
): Promise<RoundOutcome> | undefined {
	const sent = batch.labs.get(each.lab.name) as Sent;
	// an edit sent by tag is a new variant made from the files: nothing stored to plan it again from
	const now = each.fromFiles
		? each
		: plannedOf(
				context,
				context.records.labs.get(each.lab.name) ?? each.lab,
				batch.of.version,
			);
	if (typeof now === "string" || now.plan.name !== each.plan.name) {
		sent.why = typeof now === "string" ? now : "its variant changed";
		if (typeof now !== "string") sent.planned = now.plan.name;
		return undefined;
	}
	if (batch.missing) sent.tries = lacksOf(context, now.plan.name, batch.n);
	if (sent.tries <= 0) {
		batch.labs.delete(each.lab.name);
		return undefined;
	}
	const { experiments } = context.records;
	const under = batch.experiment && experiments.get(batch.experiment);
	const price = priceOf(context, now.plan);
	if (under && under.state !== "draft")
		batch.stopped ??=
			price === null
				? {
						exit: EXIT.refused,
						why: Experiment.noPrice(context, modelOf(now.plan.written)),
					}
				: Experiment.midway(
						context,
						under.id,
						dollarsInFlight(context.records),
						price * sent.tries,
					);
	else {
		// nobody agreed to pay: only what is still free goes, and the gate says whether it may
		const send = gatedSendOf(context, each.lab, now.plan, sent.tries, why);
		if (send.kind !== "free") {
			sent.why = "no longer free: it needs an agreed experiment";
			return undefined;
		}
		const gated = Experiment.gate(context, send);
		if (!gated.go)
			batch.stopped = {
				exit: gated.exit,
				why: gated.why.split("\n")[0] ?? "",
			};
	}
	if (batch.stopped) return undefined;
	const launched = launchedPlan(
		context,
		now.send,
		now.plan,
		sent.tries,
		batch.experiment,
		why,
		true,
	);
	sent.variant = now.plan.name;
	sent.round = launched.round;
	return launched.done;
}

/** What a variant lacks of `n` answers, those in flight counted as there. */
/**
 * What a variant lacks to have N answers. Under an agreed experiment only its own count: answers from before it (a lab's
 * free ones) are history, and the baseline is drawn under the experiment, never taken from them.
 */
const lacksOf = (context: LabContext, variant: string, n: number): number => {
	const { tries, experiments } = context.records;
	const open = experiments.current();
	const held =
		open?.state === "agreed"
			? tries
					.ofVariant(variant)
					.filter(
						(each) =>
							each.kind === "try" &&
							each.status === "answered" &&
							each.experiment === open.id,
					).length
			: tries.answeredOf(variant).count;
	return n - held - roomOf(context.records).inFlight(variant);
};

/** What one send of a plan may cost; null with no price. */
const priceOf = (context: LabContext, { written }: PlannedVariant) =>
	estimateOf(context, modelOf(written), written.body.toString("utf8"));

/** The labs sent side by side, as many as the room takes; it goes on past the answer, and the instance with it. */
function started(
	context: LabContext,
	of: Target,
	labs: Priced[],
	batch: Pick<Batch, "n" | "experiment" | "missing" | "heldBefore">,
	why: string | undefined,
): Batch {
	const made: Batch = {
		...batch,
		of,
		labs: new Map(
			labs.map(({ lab, plan, tries }) => [
				lab.name,
				{ planned: plan.name, tries },
			]),
		),
		ended: false,
		done: Promise.resolve(),
	};
	const sendAll = async () => {
		const rounds: Promise<void>[] = [];
		for (const each of labs) {
			const entered = await roomOf(context.records).enter(each.tries);
			// the round that left its place is heard first: what it says may stop the batch
			await new Promise((heard) => setImmediate(heard));
			// what throws is this lab's alone: its place is given back and the batch goes on
			const failed = (error: unknown) => {
				(made.labs.get(each.lab.name) as Sent).why = messageOf(error);
			};
			try {
				const round = made.stopped
					? undefined
					: turnOf(context, made, each, why);
				if (round)
					rounds.push(
						round.then((outcome) => {
							made.stopped ??= stopOf(outcome);
						}, failed),
					);
			} catch (error) {
				failed(error);
			}
			entered();
			if (made.stopped) break;
		}
		await Promise.all(rounds);
		made.ended = true;
	};
	made.done = sendAll();
	context.holdFor?.(made.done);
	batchesOf(context.records).add(made);
	return made;
}

/** Each lab's row: its round, or why it was not sent. */
const rowsOf = (context: LabContext, batch: Batch): Row[] =>
	[...batch.labs].map(([lab, sent]): Row => {
		if (sent.variant && sent.round)
			return sentRow(context, lab, sent.variant, sent.round, sent);
		const why =
			sent.why ?? (batch.stopped || batch.ended ? batch.stopped?.why : "");
		return noRound(
			lab,
			why ? `not sent: ${why}` : "queued: sent after the labs before it",
		);
	});

/** It has all it was sent for. */
const isWhole = (row: Row): boolean =>
	row.variant !== undefined && !row.failed && !row.sending && !row.notSent;

/** The labs in text: the complete ones as a count, those a stop left out as one line, the others a row each. */
function rowLines(rows: Row[], stopped: Stop | undefined): string[] {
	const whole = rows.filter(isWhole).length;
	const left = `not sent: ${stopped?.why}`;
	const leftOut = rows.filter((row) => row.why === left).length;
	return [
		...(whole ? [`complete: ${plural(whole, "lab")}`] : []),
		...rows.filter((row) => !isWhole(row) && row.why !== left).map(rowLine),
		...(leftOut ? [`${plural(leftOut, "lab")} ${left}`] : []),
	];
}

/** What the batch may cost, and how many of its labs have no price. */
function estimateOfAll(context: LabContext, labs: Priced[]) {
	const prices = labs.map((each) => priceOf(context, each.plan));
	const unpriced = labs.filter((_, at) => prices[at] === null);
	// the gate holds the most it can cost; what answers like these did cost is nearer
	const held = labs.map(({ lab, plan }) =>
		[plan.name, lab.name]
			.map((name) => context.records.tries.answeredOf(name))
			.find(({ count, unpriced }) => count > unpriced),
	);
	const known = held.flatMap((each) =>
		each ? [each.dollars / (each.count - each.unpriced)] : [],
	);
	const mean = known.reduce((sum, each) => sum + each, 0) / known.length;
	const about = labs.reduce((sum, { tries }) => sum + tries * mean, 0);
	/** With each lab sent `fewer` tries less. */
	const dollarsWith = (fewer: number): number =>
		labs.reduce(
			(sum, { tries }, at) =>
				sum + (prices[at] ?? 0) * Math.max(0, tries - fewer),
			0,
		);
	return {
		dollars: dollarsWith(0),
		dollarsWith,
		unpriced: unpriced.length,
		words: unpriced[0]
			? `no price is known for ${modelOf(unpriced[0].plan.written)}: ${gbenchLine("experiment", "--price", `${modelOf(unpriced[0].plan.written)}=<input>/<output>`)}`
			: known.length
				? `about ${moneyText(about)} as the samples so far, ${moneyText(dollarsWith(0))} at most`
				: `${moneyText(dollarsWith(0))} at most`,
	};
}

type TagOptions = Pick<SendOptions, "n" | "why" | "dry"> & {
	/** `--version`, as typed. */
	version?: string;
};
type Asked = TagOptions & { n: number; missing?: true };

interface Agreed {
	experiment?: number;
	estimate: ReturnType<typeof estimateOfAll>;
	/** `under exp:19; about $1.90 by estimate, $43.10 left of $50.00`. */
	words: string;
}

/** What is asked once before a batch's first send: the key, the gate, the budget with what is in flight; or the refusal. */
function agreedOrRefused(
	context: LabContext,
	of: Target,
	labs: Priced[],
	options: Asked,
): Agreed | VerbAnswer {
	const { n, why, dry, missing } = options;
	const keyMissing = benchKeyMissing(context.send);
	if (keyMissing && !dry) {
		const { why, next } = keyRefusal(keyMissing, context);
		return refused(context, "resend", why, next);
	}
	const gated: GateAnswer = Experiment.gateAll(
		context,
		labs.map((each) =>
			gatedSendOf(context, each.lab, each.plan, each.tries, why),
		),
		dry,
	);
	if (!gated.go) return gateRefusal(context, addressOfTarget(of), gated);
	const estimate = estimateOfAll(context, labs);
	const { experiments } = context.records;
	const experiment =
		gated.experiment === undefined ? undefined : experiments.current();
	if (!experiment)
		return {
			estimate,
			words: `outside any experiment and its budget; ${estimate.words}`,
		};
	const { budget } = experiment.mandate;
	const left = Experiment.leftOf(
		context,
		experiment,
		dollarsInFlight(context.records),
	);
	if (estimate.dollars > left) {
		// what is left pays for this total: each lab one try fewer, two, …
		const fits = Array.from({ length: n - 1 }, (_, at) => at + 1).find(
			(fewer) => {
				const dollars = estimate.dollarsWith(fewer);
				return dollars > 0 && dollars <= left;
			},
		);
		return refused(
			context,
			"resend",
			`may spend ${moneyText(estimate.dollars)} on ${labs.length} labs (${Math.max(...labs.map((each) => each.tries))} tries each); ${moneyText(left)} left of ${moneyText(budget)}: lower --n or agree a larger budget with the human`,
			[
				fits === undefined
					? "gbench show '@exp'"
					: gbenchLine(
							...["resend", ...argsOf(of), "--n", String(n - fits)],
							...(missing ? ["--missing"] : []),
							...(why ? ["--why", why] : []),
						),
			],
		);
	}
	return {
		experiment: experiment.id,
		estimate,
		words: `under exp:${experiment.id}${experiment.state === "draft" ? ", which waits for the human's yes: before it only the original's free samples go" : ""}; ${estimate.words}, ${moneyText(left)} left of ${moneyText(budget)}`,
	};
}

/** A lab that cannot be read holds nothing. */
const heldVariantOf = (lab: LabRecord, version?: HeldVersion): string => {
	try {
		return version
			? (Experiment.request(version, lab.name) ?? "")
			: currentVariantOf(lab);
	} catch {
		return "";
	}
};
const answersOf = (
	context: LabContext,
	lab: LabRecord,
	version: HeldVersion | undefined,
) => context.records.tries.answeredOf(heldVariantOf(lab, version));

const missingLine = (of: Target, n: number): string =>
	gbenchLine("resend", ...argsOf(of), "--n", String(n), "--missing");

/** What a confirmation needs next while one is due; else the rates once something was graded, else the answers. */
const afterLine = (
	context: LabContext,
	{ tag, version }: Target,
	[lab]: LabRecord[],
): string => {
	const variant = lab && heldVariantOf(lab, version);
	const isGraded = variant && context.records.grades.list({ variant }).length;
	return (
		Experiment.dueLine(context) ??
		(isGraded && !version && tag
			? gbenchLine("rates", "--tag", tag)
			: tag
				? gbenchLine(
						"show",
						`tag:${tag}`,
						...(version ? ["--version", version.address] : []),
					)
				: gbenchLine("show", version?.address ?? "'@exp'"))
	);
};

/** The total that finishes a plain round that was cut, when every lab held as many before; undefined when none does. */
function finishingTotal({ n, heldBefore = [] }: Batch): number | undefined {
	const lowest = Math.min(...heldBefore);
	return Math.max(...heldBefore) === lowest && lowest + n <= TRIES_MOST
		? lowest + n
		: undefined;
}
/** The line that waits for a batch. */
const waitLineOf = (batch: Batch): string =>
	missingLine(
		batch.of,
		batch.missing
			? batch.n
			: Math.min(TRIES_MOST, Math.min(...(batch.heldBefore ?? [])) + batch.n),
	);

/** The lines that wait for what is being sent or queued, every batch's, else a single send's; none when nothing is. */
export const sendWaitLines = (records: Records): string[] => {
	const running = [...batchesOf(records)].filter((batch) => !batch.ended);
	return running.length
		? running.map(waitLineOf)
		: roomOf(records)
				.variants()
				.map((variant) =>
					variant ? gbenchLine("show", `v:${variant}`) : "gbench",
				);
};

/** After a purge: what is remembered of labs that are gone goes too. */
export function forgetGone(records: Records): void {
	for (const batch of batchesOf(records)) {
		for (const lab of batch.labs.keys())
			if (!records.labs.get(lab)) batch.labs.delete(lab);
		if (!batch.labs.size) batchesOf(records).delete(batch);
	}
}

const NOT_FINISHED_SO =
	"this round cannot be finished with --missing: send the rest as a new round of those labs";

/** What both ways to send a tag answer: the same lines, money and data, each with its own head, rows and exit. */
function tagAnswer(
	context: LabContext,
	of: Target,
	said: {
		head: string[];
		agreed?: Agreed;
		/** Those this answer tells the spend of, and on which variants; all when absent. */
		batches?: Batch[];
		of?: ReadonlySet<string>;
		rows: Row[];
		stop?: Stop;
		lines: string[];
		next: string[];
		exit: ExitCode;
		data: object;
	},
): VerbAnswer {
	const { agreed, batches = [] } = said;
	const sent = batches
		.flatMap((batch) => rowsOf(context, batch))
		// another tag's batch may share only some of these labs
		.filter((row) => row.variant && (!said.of || said.of.has(row.variant)));
	const spent = sent.reduce((sum, row) => sum + (row.cost ?? 0), 0);
	const unknown = sent.flatMap((row) =>
		unknownCosts(context, row.variant ?? "", row.round),
	).length;
	const experiment = context.records.experiments.current();
	const sentAs =
		agreed &&
		experiment &&
		Experiment.version(context, experiment, sent[0]?.variant ?? "")?.label;
	// an act only when this call sent
	return (agreed && sent.length ? sentAnswer : labAnswer)(
		context,
		addressOfTarget(of),
		[
			...said.head,
			...(of.leftOut
				? [
						`left out, with no request of ${of.version?.address}: ${of.leftOut.join(", ")}`,
						...(of.notCarried ?? []),
					]
				: []),
			...rowLines(said.rows, said.stop),
			...said.lines,
			...(sentAs ? [`sent: ${sentAs}`] : []),
			...(sent.length
				? [`spent ${spentText(spent, unknown)} on this batch`]
				: []),
			...(Experiment.spendLine(context) ?? []),
		].join("\n"),
		said.next,
		said.exit,
		{
			...(of.tag ? { tag: of.tag } : {}),
			...(of.version ? { version: of.version.address } : {}),
			...(of.leftOut ? { leftOut: of.leftOut } : {}),
			...said.data,
			...(agreed && {
				experiment: agreed.experiment,
				estimate: {
					dollars: agreed.estimate.dollars,
					unpriced: agreed.estimate.unpriced,
				},
			}),
			spent: unknown && !spent ? null : spent,
			labs: said.rows.map(({ firstFailed, cost, ...row }) => ({
				...row,
				sent: !!row.variant,
			})),
		},
	);
}

/** `--dry`: what would be sent and at what price, or why not; nothing written, no stop recorded. */
function drySaid(
	context: LabContext,
	of: Target,
	labs: Priced[],
	options: Asked,
): VerbAnswer {
	const agreed = agreedOrRefused(context, of, labs, options);
	const sendable = !("exit" in agreed);
	const tries = labs.reduce((sum, each) => sum + each.tries, 0);
	// what each lab would send, by name: after an import, its newest request unless --version says another
	const variants = labs.map(({ plan }) => `v:${plan.name}`);
	return tagAnswer(context, of, {
		head: [
			`would send ${tries} samples on ${plural(labs.length, "lab")}${sendable ? `, ${agreed.words}` : ""}`,
			`requests: ${variants.join(", ")}`,
		],
		...(sendable ? { agreed } : {}),
		rows: [],
		lines: sendable
			? ["dry: nothing sent, no cost"]
			: [`would be refused: ${agreed.text.split("\n")[0]}`],
		next: sendable ? [] : agreed.next,
		exit: EXIT.done,
		data: { dry: true, sendable, tries, variants },
	});
}

const stillLine = (toGo: number, of: number): string =>
	`still sending: ${toGo} of ${of} labs to go`;

/**
 * The tries, the version and the tagged labs a send of a tag is for, those without that version named; with no tag, every
 * lab of the experiment that has the version; or its refusal.
 */
function askedOf(
	context: LabContext,
	tag: string | undefined,
	{ n, version: typed, dry }: TagOptions,
): { n: number; of: Target; labs: LabRecord[] } | VerbAnswer {
	const nRefused = nRefusal(
		context,
		tag ? `--tag ${tag}` : `--version ${typed}`,
		n,
	);
	if (nRefused) return nRefused;
	const experiment = context.records.experiments.current();
	const held =
		typed === undefined
			? undefined
			: experiment && Experiment.versionTyped(context, experiment, typed);
	const tagged = tag ? taggedLabs(context, tag, "resend") : undefined;
	if (tagged && !Array.isArray(tagged)) return tagged;
	// an original brought in and never sent is the original all the same: it is sent when asked
	const version =
		typed === ORIGINAL && tagged && experiment
			? originalFor(context, held, tagged, dry === true)
			: held;
	const labs =
		tagged ??
		context.records.labs
			.list()
			.filter((lab) => version?.caseOfLab.has(lab.name));
	const tries = n ?? TRIES_DEFAULT;
	if (typed === undefined)
		return { n: tries, labs, of: { ...(tag ? { tag } : {}) } };
	// a lab never sent this version gets its edit carried over, when the edited text is the same there
	const carried = (lab: LabRecord) =>
		version && !Experiment.request(version, lab.name)
			? carriedPlanOf(context, lab, version, originalOf(context))
			: undefined;
	const having = version
		? labs.filter((lab) => typeof carried(lab) !== "string")
		: [];
	const notCarried = labs.map(carried).find((each) => typeof each === "string");
	if (!version || having.length === 0)
		return refused(
			context,
			"resend",
			version
				? (notCarried ??
						`no lab${tag ? ` tagged ${tag}` : ""} has a request of ${version.label}`)
				: experiment && typed === ORIGINAL
					? `the original was never sent under exp:${experiment.id}, samples from before it are none of its: send it once first`
					: experiment && /^v\d+$/.test(typed)
						? Experiment.noVersion(context, experiment, typed)
						: `${typed} is no version of an open experiment: --version takes its number, v12, or original`,
			!experiment
				? ["gbench resend --help"]
				: version || typed !== ORIGINAL
					? ["gbench show '@exp'"]
					: tag && labs.every((lab) => heldVariantOf(lab) === lab.name)
						? [gbenchLine("resend", "--tag", tag)]
						: labs.map((lab) => gbenchLine("resend", `v:${lab.name}`)),
		);
	const leftOut = labs
		.filter((lab) => !having.includes(lab))
		.map((lab) => lab.name);
	const reasons = labs.flatMap((lab) => {
		const each = carried(lab);
		return typeof each === "string" ? [each] : [];
	});
	return {
		n: tries,
		labs: having,
		of: {
			...(tag ? { tag } : {}),
			version,
			...(leftOut.length ? { leftOut } : {}),
			...(reasons.length ? { notCarried: reasons } : {}),
		},
	};
}

/** A tagged lab whose folder holds edits its current variant never sent: `resend --tag` sends what is stored, so it says so. */
function editedSinceSent(lab: LabRecord): boolean {
	try {
		const index = readIndex(lab.folder);
		const stored = readBody(lab.folder, index.base ?? lab.name);
		if (!stored) return false;
		const { files } = readFiles(lab.folder, index);
		return (
			fileChangesOf(stored.files, keptEndings(stored.files, files)).length > 0
		);
	} catch {
		return false;
	}
}

/** An edited lab's files as a new child variant under the batch's why: the edits of one `resend --tag` form one version. */
function editedPlanOf(
	context: LabContext,
	lab: LabRecord,
	why: string | undefined,
): Planned | string {
	try {
		const index = readIndex(lab.folder);
		const { files } = readFiles(lab.folder, index);
		const plans = plannedVariants(context, lab, index, files, false);
		if (plans === "thinking")
			return `an edit before a thinking block: send it alone with ${gbenchLine("resend", lab.name, "--drop-thinking")}`;
		if (typeof plans === "string") return plans;
		const last = plans.at(-1);
		if (!last?.isNew) return "nothing changed";
		const plan = { ...last, ...(why ? { why } : {}) };
		const send: PreparedSend = {
			lab,
			index,
			files,
			edits: {},
			ignored: [],
			without: [],
			direct: false,
			plans: [plan],
		};
		return { send, plan, fromFiles: true };
	} catch (error) {
		return messageOf(error);
	}
}

/** `gbench resend --tag <t> [--n N] [--why '…']`: a new round on every lab; the why is recorded on a variant never sent before. */
export async function sentTagged(
	context: LabContext,
	tag: string | undefined,
	options: TagOptions,
): Promise<VerbAnswer> {
	const { why, dry } = options;
	const asked = askedOf(context, tag, options);
	if ("exit" in asked) return asked;
	const { n, of, labs } = asked;
	const edited = of.version ? [] : labs.filter(editedSinceSent);
	if (edited.length && !why)
		return refused(
			context,
			"resend",
			`${plural(edited.length, "lab")} edited since its variant was sent: ${edited.map((lab) => lab.name).join(", ")}. Name what the edit tries: the edits go as one version`,
			[
				gbenchLine(
					"resend",
					"--tag",
					tag ?? "<tag>",
					"--n",
					String(n),
					"--why",
					"<what the edit tries>",
				),
			],
		);
	const editedNames = new Set(edited.map((lab) => lab.name));
	const planned = labs.map((lab) => ({
		lab,
		plan: editedNames.has(lab.name)
			? editedPlanOf(context, lab, why)
			: plannedOf(context, lab, of.version),
	}));
	const sends = planned.flatMap(({ lab, plan }): Priced[] =>
		typeof plan === "string" ? [] : [{ ...plan, lab, tries: n }],
	);
	const variants = new Set(sends.map(({ plan }) => plan.name));
	const running = [...batchesOf(context.records)].find(
		(batch) => !batch.ended && isFor(batch, variants),
	);
	if (running)
		return refused(
			context,
			"resend",
			`a batch of ${wordsOf(running.of)} is running: wait for it, then send again`,
			[waitLineOf(running)],
		);
	if (dry) return drySaid(context, of, sends, { ...options, n });
	const agreed = agreedOrRefused(context, of, sends, { ...options, n });
	if ("exit" in agreed) return agreed;
	told(context.records, variants);
	const heldBefore = labs.map(
		(lab) => answersOf(context, lab, of.version).count,
	);
	const batch = started(
		context,
		of,
		sends,
		{ n, experiment: agreed.experiment, heldBefore },
		why,
	);
	await Promise.race([batch.done, boundOf(context)]);
	// told by this answer: no later one has to
	if (batch.ended) batchesOf(context.records).delete(batch);
	const sent = new Map(rowsOf(context, batch).map((row) => [row.lab, row]));
	const rows = planned.map(
		({ lab, plan }): Row =>
			sent.get(lab.name) ?? noRound(lab.name, `not sent: ${plan}`),
	);
	const toGo = rows.filter((row) => !isWhole(row)).length;
	const total = finishingTotal(batch);
	const short = rows.some((row) => !row.variant || row.answered === 0);
	return tagAnswer(context, of, {
		head: [
			`${wordsOf(of)}: ${labs.length} labs, ${n} samples each, ${agreed.words}`,
			...(batch.ended ? [] : [stillLine(toGo, labs.length)]),
		],
		agreed,
		batches: [batch],
		rows,
		stop: batch.stopped,
		lines: batch.ended && toGo && !total ? [NOT_FINISHED_SO] : [],
		next: !batch.ended
			? [waitLineOf(batch)]
			: toGo && total
				? [missingLine(of, total)]
				: [afterLine(context, of, labs)],
		exit: !batch.ended
			? EXIT.stillRunning
			: (batch.stopped?.exit ?? (short ? EXIT.failed : EXIT.done)),
		data: { n },
	});
}

/**
 * `gbench resend --tag <t> --n N --missing`: each lab's current variant brought to N answers in all. It waits for what
 * is in flight, sends what still lacks, once, and says how it went; run again on exit 3, it goes on from there.
 */
export async function finishedTagged(
	context: LabContext,
	tag: string | undefined,
	options: TagOptions,
): Promise<VerbAnswer> {
	const { why, dry } = options;
	const asked = askedOf(context, tag, options);
	if ("exit" in asked) return asked;
	const { n, of, labs } = asked;
	const { records } = context;
	const batches = batchesOf(records);
	const bound = boundOf(context);
	const isPast = async (work: Promise<unknown>) =>
		(await Promise.race([work, bound])) === "bound";
	/** Read from each lab's folder: once a turn, never once a row. */
	const variantsNow = (): ReadonlySet<string> =>
		new Set(labs.map((lab) => heldVariantOf(lab, of.version)));
	/** By variant, what the batches heard did not finish. */
	const untold = new Map<string, { row: Row; batch: Batch }>();
	const isLeftOut = ({ row, batch }: { row: Row; batch: Batch }) =>
		row.why === `not sent: ${batch.stopped?.why}`;
	/** The labs to send: those that lack answers, a failed one only once its failure is told. */
	const lacking = (): Priced[] =>
		labs.flatMap((lab) => {
			const plan = plannedOf(context, lab, of.version);
			if (typeof plan === "string") return [];
			const before = untold.get(plan.plan.name);
			if (before && !isLeftOut(before)) return [];
			const tries = lacksOf(context, plan.plan.name, n);
			return tries > 0 ? [{ ...plan, lab, tries }] : [];
		});
	const isInFlight = () =>
		[...variantsNow()].some((variant) => roomOf(records).inFlight(variant) > 0);
	if (dry)
		return drySaid(context, of, lacking(), { ...options, n, missing: true });
	let agreed: Agreed | undefined;
	let own: Batch | undefined;
	const heard: Batch[] = [];
	let waited = false;
	let cut = 0;
	for (;;) {
		const now = variantsNow();
		const next = [...batches].find(
			(batch) => !heard.includes(batch) && isFor(batch, now),
		);
		const sends = next || own ? [] : lacking();
		if (next) {
			heard.push(next);
			if (!next.ended && (await isPast(next.done))) break;
			const ended = variantsNow();
			for (const row of rowsOf(context, next)) {
				const { planned } = next.labs.get(row.lab) as Sent;
				if (!isWhole(row) && ended.has(planned))
					untold.set(planned, { row, batch: next });
			}
		} else if (sends.length) {
			const answer = agreedOrRefused(context, of, sends, {
				...options,
				n,
				missing: true,
			});
			if ("exit" in answer) return answer;
			agreed = answer;
			for (const { plan } of sends) {
				untold.delete(plan.name);
				cut += records.tries.cutInLastRoundOf(plan.name);
			}
			const { experiment } = agreed;
			own = started(context, of, sends, { n, experiment, missing: true }, why);
		} else if (!isInFlight() || (await isPast(Bun.sleep(IN_FLIGHT_LOOK_MS))))
			break;
		waited = true;
	}
	const isSending = isInFlight() || heard.some((batch) => !batch.ended);
	const answers = labs.map((lab) => answersOf(context, lab, of.version));
	const short = labs.filter((_, at) => (answers[at]?.count ?? 0) < n);
	// told only by an answer that ends: a refusal, or the time running out, leaves it to the next call
	if (!isSending) told(records, variantsNow());
	const left = isSending ? [] : [...untold.values()];
	const rows = left.map(({ row }) => row);
	const said = new Set(rows.map((row) => row.lab));
	for (const lab of isSending ? [] : short) {
		if (said.has(lab.name)) continue;
		const plan = plannedOf(context, lab, of.version);
		rows.push(
			noRound(
				lab.name,
				typeof plan === "string" ? `not sent: ${plan}` : "answers are missing",
			),
		);
	}
	const stop = (left.find(isLeftOut) ?? left.find(({ batch }) => batch.stopped))
		?.batch.stopped;
	const newest = new Date(
		Math.max(...answers.map((each) => each.newestMs ?? 0)),
	);
	const complete = labs.length - short.length;
	return tagAnswer(context, of, {
		head: [
			...(agreed
				? [
						`${wordsOf(of)}: ${labs.length} labs, to ${n} samples each, ${agreed.words}`,
					]
				: []),
			...(cut
				? [`${cut} samples were cut when the bench stopped: sent again`]
				: []),
			isSending
				? stillLine(short.length, labs.length)
				: waited || short.length
					? `complete: ${plural(complete, "lab")}`
					: `${plural(complete, "lab")} complete, nothing sent; newest sample ${newest.toTimeString().slice(0, 5)}`,
		],
		agreed,
		batches: heard,
		of: variantsNow(),
		rows,
		...(stop ? { stop } : {}),
		lines: left.some(({ batch }) => batch.heldBefore && !finishingTotal(batch))
			? [NOT_FINISHED_SO]
			: [],
		next: [isSending ? missingLine(of, n) : afterLine(context, of, labs)],
		exit: isSending
			? EXIT.stillRunning
			: stop && left.some(isLeftOut)
				? stop.exit
				: rows.length
					? EXIT.failed
					: EXIT.done,
		data: {
			n,
			complete,
			toGo: short.length,
			cut,
			newestAnswerAt: newest.toISOString(),
		},
	});
}
