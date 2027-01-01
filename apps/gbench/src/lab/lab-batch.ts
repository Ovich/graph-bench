// `gbench resend --tag <t>` (lab-tags#1256 §4.2): each tagged lab's current variant, as it was stored, resent as one
// batch, gated and priced once before any send, one round per lab, side by side as the room takes them; each lab planned
// again at its turn; one row per lab, counted from the records.

import { EXIT, type ExitCode, type VerbAnswer } from "@graph-bench/contracts";
import { Cost, dayBudgetOf } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { isRateLimited } from "../lib/rate-limit";
import { benchKeyMissing } from "../lib/send-key";
import { refused } from "../lib/verb-answers";
import { type LabRecord, type Records, Records as RecordsOf } from "../records";
import { paidSendRefusal, plannedKindOf, planRefusal } from "./free-sends";
import type { LabContext } from "./lab-context";
import {
	boundOf,
	keyRefusal,
	labAnswer,
	launchedPlan,
	nRefusal,
	type PreparedSend,
	prepared,
	type SendOptions,
	sendRefusal,
	sentAnswer,
	spentText,
	unknownCosts,
} from "./lab-sending";
import type { RoundOutcome } from "./lab-tries";
import {
	IN_FLIGHT_LOOK_MS,
	NEW_LAB_USER_FILE,
	TRIES_DEFAULT,
	TRIES_MOST,
} from "./reading/consts";
import { fileChangesOf, keptEndings } from "./reading/lab-files";
import { readBody, readFiles, readIndex } from "./reading/lab-folder";
import {
	type PlannedVariant,
	requiredMissingIn,
} from "./reading/planned-variant";
import { modelOf } from "./reading/sent-model";
import { roomOf } from "./send-room";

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

/** What a send is for: each tagged lab's current variant. */
interface Target {
	tag: string;
}
const wordsOf = ({ tag }: Target): string => `tag ${tag}`;
const argsOf = ({ tag }: Target): string[] => ["--tag", tag];
/** Where its answer points: the tag. */
const addressOfTarget = ({ tag }: Target): string => `tag:${tag}`;

interface Planned {
	send: PreparedSend;
	plan: PlannedVariant;
}

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/** What the batch sends of one lab; else why not, a folder that is gone or cannot be read included. */
function plannedOf(context: LabContext, lab: LabRecord): Planned | string {
	try {
		return storedPlanOf(context, lab);
	} catch (error) {
		return messageOf(error);
	}
}

/** Built from what the lab stored, never from its folder's files. */
function storedPlanOf(context: LabContext, lab: LabRecord): Planned | string {
	const index = readIndex(lab.folder);
	const variant = index.base;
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

/** The labs whose files were edited since their current variant: a tag sends none of it. */
const editedSince = (labs: readonly LabRecord[]): string[] =>
	labs.filter(isEdited).map(({ name }) => name);
function isEdited({ folder }: LabRecord): boolean {
	try {
		const index = readIndex(folder);
		const held = readBody(folder, index.base);
		if (!held) return false;
		const files = keptEndings(held.files, readFiles(folder, index).files);
		return fileChangesOf(held.files, files).length > 0;
	} catch {
		// a folder that can't be read says so on its own row
		return false;
	}
}
const NAMED_MOST = 5;
const editedText = (edited: readonly string[], of: number): string =>
	`${edited.length} of ${plural(of, "lab")} ${edited.length === 1 ? "has edited files" : "have edited files"} that --tag does not send: ${edited.slice(0, NAMED_MOST).join(", ")}${edited.length > NAMED_MOST ? ", …" : ""}`;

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
	return `${row.lab}  v:${row.variant}  round ${row.round}  ${plural(n, "sample")}: ${parts.join(", ")}${row.error ? `  ${row.error}` : ""}`;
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
	exit: 1 | 2;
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
	stopped?: Stop;
	ended: boolean;
	done: Promise<void>;
}

/** In memory: the batches that run, and those that ended until an answer has said each variant's row. */
const batchesOf = (records: Records): Set<Batch> =>
	RecordsOf.memoryOf(records, "lab batches", () => new Set<Batch>());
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
	const status = tries.find(
		({ answer }) => answer.status === 401 || isRateLimited(answer.status),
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
	const now = plannedOf(
		context,
		context.records.labs.get(each.lab.name) ?? each.lab,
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
	// node-replay#D8, #D17: what is no longer free goes only within the project's cap
	const stoppedNow = planRefusal(context, now.plan, sent.tries);
	if (stoppedNow) {
		sent.why = stoppedNow.why;
		return undefined;
	}
	if (batch.stopped) return undefined;
	const launched = launchedPlan(
		context,
		now.send,
		now.plan,
		sent.tries,
		why,
		true,
	);
	sent.variant = now.plan.name;
	sent.round = launched.round;
	return launched.done;
}

/** What a variant lacks of `n` answers, those in flight counted as there. */
const lacksOf = (context: LabContext, variant: string, n: number): number =>
	n -
	context.records.tries.answeredOf(variant).count -
	roomOf(context.records).inFlight(variant);

/** What one send of a plan may cost; null with no price. */
const priceOf = (context: LabContext, { written }: PlannedVariant) =>
	Cost.mostOfSend(context, modelOf(written), written.body.toString("utf8"));

/** The labs sent side by side, as many as the room takes; it goes on past the answer, and the instance with it. */
function started(
	context: LabContext,
	of: Target,
	labs: Priced[],
	batch: Pick<Batch, "n" | "missing" | "heldBefore">,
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
		unpricedModels: [
			...new Set(unpriced.flatMap(({ plan }) => modelOf(plan.written) ?? [])),
		],
		words: unpriced[0]
			? `no price is known for ${modelOf(unpriced[0].plan.written)}`
			: known.length
				? `about ${moneyText(about)} as the samples so far, ${moneyText(dollarsWith(0))} at most`
				: `${moneyText(dollarsWith(0))} at most`,
	};
}

type TagOptions = Pick<SendOptions, "n" | "why" | "dry">;
type Asked = TagOptions & { n: number; missing?: true };

interface Agreed {
	estimate: ReturnType<typeof estimateOfAll>;
	/** `about $1.90 as the samples so far, $2.40 at most`. */
	words: string;
}

/** What is asked once before a batch's first send: the key, then whether each send is still free; or the refusal. */
function agreedOrRefused(
	context: LabContext,
	of: Target,
	labs: Priced[],
	{ dry }: Asked,
): Agreed | VerbAnswer {
	const keyMissing = benchKeyMissing(context.send);
	if (keyMissing && !dry) {
		const { why, next } = keyRefusal(keyMissing, context);
		return refused(context, "resend", why, next);
	}
	// node-replay#D17: the batch's changed sends, together, within the project's cap
	const counted = labs.filter(
		(each) =>
			dayBudgetOf(context.records) !== undefined ||
			plannedKindOf(context, each.plan, each.tries) === "counted",
	);
	if (counted.length) {
		const most = estimateOfAll(context, counted);
		const stopped = paidSendRefusal(
			context,
			"counted",
			most.unpriced ? null : most.dollars,
			`the sends of ${plural(counted.length, "lab")} (${most.words})`,
			most.unpricedModels,
		);
		if (stopped) return sendRefusal(context, addressOfTarget(of), stopped);
	}
	const estimate = estimateOfAll(context, labs);
	return { estimate, words: estimate.words };
}

/** A lab that cannot be read holds nothing. */
const heldVariantOf = (lab: LabRecord): string => {
	try {
		return currentVariantOf(lab);
	} catch {
		return "";
	}
};
const answersOf = (context: LabContext, lab: LabRecord) =>
	context.records.tries.answeredOf(heldVariantOf(lab));

const missingLine = (of: Target, n: number): string =>
	gbenchLine("resend", ...argsOf(of), "--n", String(n), "--missing");

/** The answers, once they are in. */
const afterLine = ({ tag }: Target): string => gbenchLine("show", `tag:${tag}`);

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
	// an act only when this call sent
	return (agreed && sent.length ? sentAnswer : labAnswer)(
		context,
		addressOfTarget(of),
		[
			...said.head,
			...rowLines(said.rows, said.stop),
			...said.lines,
			...(sent.length
				? [`spent ${spentText(spent, unknown)} on this batch`]
				: []),
		].join("\n"),
		said.next,
		said.exit,
		{
			tag: of.tag,
			...said.data,
			...(agreed && {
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
	// what each lab would send, by name: after an import, its newest request
	const variants = labs.map(({ plan }) => `v:${plan.name}`);
	return tagAnswer(context, of, {
		head: [
			`would send ${plural(tries, "sample")} on ${plural(labs.length, "lab")}${sendable ? `, ${agreed.words}` : ""}`,
			`requests: ${variants.join(", ")}`,
		],
		...(sendable ? { agreed } : {}),
		rows: [],
		lines: sendable
			? ["dry: nothing sent, no cost"]
			: [`would be refused: ${agreed.text.split("\n")[0]}`],
		next: sendable ? [] : agreed.next,
		// NEW-14: a dry run that would be refused exits as the refusal does
		exit: sendable ? EXIT.done : EXIT.refused,
		data: { dry: true, sendable, tries, variants },
	});
}

const stillLine = (toGo: number, of: number): string =>
	`still sending: ${toGo} of ${of} labs to go`;

/** The tries and the tagged labs a send of a tag is for, or its refusal. */
function askedOf(
	context: LabContext,
	tag: string,
	{ n }: TagOptions,
): { n: number; of: Target; labs: LabRecord[] } | VerbAnswer {
	const nRefused = nRefusal(context, `--tag ${tag}`, n);
	if (nRefused) return nRefused;
	const tagged = taggedLabs(context, tag, "resend");
	if (!Array.isArray(tagged)) return tagged;
	return { n: n ?? TRIES_DEFAULT, labs: tagged, of: { tag } };
}

/** `gbench resend --tag <t> [--n N] [--why '…']`: a new round on every lab; the why is recorded on a variant never sent before. */
export async function sentTagged(
	context: LabContext,
	tag: string,
	options: TagOptions,
): Promise<VerbAnswer> {
	const { why, dry } = options;
	const asked = askedOf(context, tag, options);
	if ("exit" in asked) return asked;
	const { n, of, labs } = asked;
	const edited = editedSince(labs);
	if (edited[0])
		return refused(
			context,
			"resend",
			`${editedText(edited, labs.length)}. Nothing was sent. Send each of them by its name, which sends its files as its next variant; from then on the tag repeats that one`,
			[gbenchLine("resend", edited[0])],
		);
	const planned = labs.map((lab) => ({ lab, plan: plannedOf(context, lab) }));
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
	const heldBefore = labs.map((lab) => answersOf(context, lab).count);
	const batch = started(context, of, sends, { n, heldBefore }, why);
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
			`${wordsOf(of)}: ${plural(labs.length, "lab")}, ${plural(n, "sample")} each, ${agreed.words}`,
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
				: [afterLine(of)],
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
	tag: string,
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
		new Set(labs.map((lab) => heldVariantOf(lab)));
	/** By variant, what the batches heard did not finish. */
	const untold = new Map<string, { row: Row; batch: Batch }>();
	const isLeftOut = ({ row, batch }: { row: Row; batch: Batch }) =>
		row.why === `not sent: ${batch.stopped?.why}`;
	/** The labs to send: those that lack answers, a failed one only once its failure is told. */
	const lacking = (): Priced[] =>
		labs.flatMap((lab) => {
			const plan = plannedOf(context, lab);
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
			own = started(context, of, sends, { n, missing: true }, why);
		} else if (!isInFlight() || (await isPast(Bun.sleep(IN_FLIGHT_LOOK_MS))))
			break;
		waited = true;
	}
	const isSending = isInFlight() || heard.some((batch) => !batch.ended);
	const answers = labs.map((lab) => answersOf(context, lab));
	const short = labs.filter((_, at) => (answers[at]?.count ?? 0) < n);
	// told only by an answer that ends: a refusal, or the time running out, leaves it to the next call
	if (!isSending) told(records, variantsNow());
	const left = isSending ? [] : [...untold.values()];
	const rows = left.map(({ row }) => row);
	const said = new Set(rows.map((row) => row.lab));
	for (const lab of isSending ? [] : short) {
		if (said.has(lab.name)) continue;
		const plan = plannedOf(context, lab);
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
	const edited = editedSince(labs);
	return tagAnswer(context, of, {
		head: [
			...(agreed
				? [
						`${wordsOf(of)}: ${plural(labs.length, "lab")}, to ${plural(n, "sample")} each, ${agreed.words}`,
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
		lines: [
			...(left.some(({ batch }) => batch.heldBefore && !finishingTotal(batch))
				? [NOT_FINISHED_SO]
				: []),
			...(edited.length ? [editedText(edited, labs.length)] : []),
		],
		next: [isSending ? missingLine(of, n) : afterLine(of)],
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
