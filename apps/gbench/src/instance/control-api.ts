// The control API's verb answer (see-graph#D11): the verb's handler, then its Activity row (the text's first line).
import {
	EXIT,
	type VerbAnswer,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import { inItsExperiment, thrownInOwnNumbers } from "../experiment";
import { labLinkedBy } from "../lab";
import { notRunnableLine, runnableLine } from "../lib/command-lines";
import { instanceLogIn, logToInstance } from "../lib/instance-log";
import { answerOf } from "../lib/verb-answers";
import { goesOn } from "../lib/verb-table";
import { isImportedWhy, Records } from "../records";
import { type InstanceContext, verbRoutes } from "./verb-routes";

/** The verbs whose answer is an act (see-graph#D28) when it did not fail or refuse, read by its exit. */
const actingVerbs = new Set<VerbName>([
	"attach",
	"run",
	"resume",
	"start",
	"try",
	"finish",
]);
const actingExits = new Set([0, 3, 6]);

/** Whether an answer is an act, where the page says the agent is: a verb that says it acted (a lab written, a send made, call-labs D35 (5)), or one of `actingVerbs` by its exit. */
export function isAct(verb: VerbName, answer: VerbAnswer): boolean {
	return (
		answer.acted === true ||
		(actingVerbs.has(verb) && actingExits.has(answer.exit)) ||
		// V1-55: an experiment's own line that failed did something all the same: it says how far it went
		(actingVerbs.has(verb) && goesOn(verb) && answer.exit === EXIT.failed)
	);
}

/** `gbench://<project>/lab:<name>` → its lab; `gbench://<project>/<graph_id>/<run>` → its graph and run, as far as it goes. */
export function addressedPlace(address: string): {
	graphId?: string;
	run?: string;
	lab?: string;
} {
	const lab = labLinkedBy(address);
	if (lab !== undefined) return { lab };
	const [, graphId, run] = address.replace(/^gbench:\/\//, "").split("/");
	return { graphId: graphId || undefined, run: run || undefined };
}

/** The command the agent ran, as it would type it (v4-F16): `brief` is the bare `gbench`. */
function commandOf(verb: VerbName, request: VerbRequest): string {
	const flags = Object.entries(request.flags).flatMap(([flag, value]) =>
		value === true
			? [`--${flag}`]
			: value === false
				? []
				: [`--${flag}`, value],
	);
	// A value the CLI read from a file or stdin reaches the instance as text, its path not: named by its flag (v4-F16).
	const readValues = [
		...(request.inputText !== undefined &&
		request.flags.input === undefined &&
		verb !== "resend"
			? ["--input-file", "<file>"]
			: []),
		...(request.valueText !== undefined && request.flags.value === undefined
			? ["--value-file", "<file>"]
			: []),
		...(request.inputText !== undefined && verb === "resend"
			? ["--patch", "<file>"]
			: []),
	];
	const words = [
		...(verb === "brief" ? [] : [verb]),
		...(request.typed ? [request.typed] : request.args),
		...flags,
		...readValues,
	];
	// fixes#D1 (w3-R9): a word no quoting runs as printed in every shell gives a hint, never a broken line
	return (
		runnableLine(words) ?? notRunnableLine(verb === "brief" ? undefined : verb)
	);
}

/** A line that says nothing alone: one word, a JSON start, a usage or address line. */
const FRAGMENT_LINE = /^(\{|\[|usage:|address:|hint:)|^\S+$/;

/**
 * The Activity row's one summary line of an act (fixes#D16, v2-X4): the answer's first line that reads alone, before
 * any JSON it prints; else the verb and its first line.
 */
function activitySummaryOf(verb: VerbName, answer: VerbAnswer): string {
	const lines = answer.text.split("\n").map((line) => line.trim());
	const jsonStart = lines.findIndex((line) => /^[{[]/.test(line));
	const prose = jsonStart < 0 ? lines : lines.slice(0, jsonStart);
	// v2-F2: a fallback names the act, never a fragment of what it printed (`show: {`)
	const first = prose.find(
		(line) => line && !/^(usage:|address:|hint:)/.test(line),
	);
	// v2-F2: an answer that printed only JSON (`show <g> --read schema`) reads as what it printed, in words
	const printed = answer.kind.replaceAll("-", " ");
	const summary =
		prose.find((line) => line && !FRAGMENT_LINE.test(line)) ??
		(first
			? `${verb}: ${first}`
			: jsonStart >= 0
				? `printed the ${printed}, as JSON`
				: `${verb}: ${printed}`);
	// v2-F1: the row carries its own time, the page shows it in the human's zone; no clock inside the text
	return (
		summary
			// a markdown title: plain
			.replace(/^#+\s*/, "")
			.replace(/\s*\bsent\s+\d\d:\d\d:\d\d\b/g, "")
			.replace(/\s+\d\d:\d\d:\d\d\b/g, "")
	);
}

/** A send in the human's words: what was tried, and on which case; without a --why, its first line as it is. */
function sentWordsOf(
	{ records }: InstanceContext,
	{ flags }: VerbRequest,
	{ acted, data }: VerbAnswer,
): string | undefined {
	const name = (data as { variants?: string[] } | null)?.variants?.at(-1);
	const variant = acted && name ? records.variants.get(name) : undefined;
	if (!variant?.why || isImportedWhy(variant.why)) return undefined;
	const of = records.labs.get(variant.lab)?.source.case ?? variant.lab;
	const tries = Number(flags.n ?? 3);
	return `“${variant.why}”: ${tries} ${tries === 1 ? "sample" : "samples"} on ${of}`;
}

/** The instance's own log, beside its records: what a verb could not do, with its stack (SH-MJ1). */
export const instanceLogOf = ({ records }: InstanceContext) =>
	instanceLogIn(records.project.recordsFolder);

const logged = (context: InstanceContext, what: string, error: unknown) =>
	logToInstance(
		context.records.project.recordsFolder,
		context.clock(),
		what,
		error,
	);

/**
 * A verb that threw what it does not answer: its cause in the answer and in the instance log, exit 1, never a bare 500
 * the CLI can only call refused (SH-MJ1).
 */
function failedAnswer(
	context: InstanceContext,
	verb: VerbName,
	error: unknown,
	again?: string,
): VerbAnswer {
	const cause = error instanceof Error ? error.message : String(error);
	logged(context, `${verb} failed`, error);
	return answerOf(
		context,
		verb,
		`${verb} failed: ${cause}; the instance's log: ${instanceLogOf(context)}`,
		again && goesOn(verb) ? [again] : [],
		EXIT.failed,
		{ failed: cause },
	);
}

/** How far back a read looks for its own words before it is a row again. */
const ROWS_A_READ_LOOKS_BACK = 200;

/** D2-11: the Activity's newest row with these words, nothing acted since it: a read that says them again is no new row;
 * D3-2: nor one whose words a row since says first, more after them. */
function isToldSinceLastAct(
	{ records }: InstanceContext,
	text: string,
): boolean {
	for (const row of records.activity.tail(ROWS_A_READ_LOOKS_BACK).reverse()) {
		if (row.text === text || row.text.startsWith(`${text} · `)) return true;
		if (row.act) return false;
	}
	return false;
}

/** An answer's row in the Activity, unless it says there what it says already. */
export function noteInActivity(
	context: InstanceContext,
	verb: VerbName,
	command: string,
	answer: VerbAnswer,
	sentWords?: string,
): void {
	const { activity } = context.records;
	// T151b: what the bench said once, in the Activity before the verb that may say it
	activity.addSaidOnce();
	const act = isAct(verb, answer);
	const text = answer.said ?? sentWords ?? activitySummaryOf(verb, answer);
	// D2-11: a read again and again says once what it says, V1-55: as a line that joins its own work does, and an answer
	// that tells nothing says nothing
	const isNew = (act && !goesOn(verb)) || !isToldSinceLastAct(context, text);
	if (!answer.unsaid && isNew)
		activity.add({
			kind: "verb",
			act,
			...addressedPlace(answer.address),
			command,
			text,
		});
}

export async function answerVerb(
	context: InstanceContext,
	verb: VerbName,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const command = request.command ?? commandOf(verb, request);
	const answer = await inItsExperiment(
		request.callerFolder
			? { ...context, callerFolder: request.callerFolder }
			: context,
		request,
		command,
		(its, asked) =>
			verbRoutes[verb](its, asked).catch((error) =>
				thrownInOwnNumbers(
					its.records,
					asked,
					failedAnswer(its, verb, error, command),
				),
			),
	);
	try {
		Records.dropOldCommands(context.records.project.recordsFolder);
		noteInActivity(
			context,
			verb,
			command,
			answer,
			sentWordsOf(context, request, answer),
		);
	} catch (error) {
		// the answer is worth more than its line in the activity
		logged(context, `${verb} not noted in the activity`, error);
	}
	const notes = context.notes ?? [];
	return notes.length
		? { ...answer, text: [answer.text, ...notes].join("\n") }
		: answer;
}
