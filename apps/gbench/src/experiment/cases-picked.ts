// Which recorded cases a line asks for (`--cases`): so many conversations, the cases named, or one of every conversation.
import {
	type CasesFound,
	casesAsked,
	conversationsThere,
	drawOrder,
	type Lacking,
	type ListedCase,
	lackingTexts,
} from "../cases";
import { CAPTURE_ON_LINE, RECORD_ON_LINE } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import { Recording } from "../recording";
import type { CaseRecord, ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { originalIn, stepText } from "./experiment-state";
import { Stopped } from "./stopped";
import {
	casesAskedOf,
	casesByHow,
	casesDrawn,
	casesOfVersions,
	casesUsed,
	confirmingOn,
	pickedOf,
} from "./waves";

/** A count of all, `all`, or names. */
export type CasesTyped = number | "all" | readonly string[];

export const CASES_FORM =
	"--cases <n> | 'r4,r12' | all: how many in all, or which";

/** What is typed after `--cases`; none where it says nothing that can be read. */
export function casesTyped(typed: string): CasesTyped | undefined {
	const text = typed.trim();
	if (text === "all") return text;
	if (/^\d+$/.test(text)) return Number(text) || undefined;
	const words = text
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	return words.length ? words : undefined;
}

/** The recorded cases a line chooses from, in the order a count takes them. */
export interface CasesThere {
	order: string[];
	/** Every conversation there is, and of those the ones a count passes over, a case of theirs being picked by name. */
	conversations: number;
	picked: number;
	listed: ListedCase[];
	/** Those its versions were asked to run on already, still there to be named whatever was recorded since. */
	met: string[];
	/** The graph, or its step. */
	of: string;
	/** What came in and is no case. */
	lacking: Lacking;
}

/** What fills an experiment: its graph's runs from now on (runs-cases-waves#D1), kept with what a replay needs. */
export const playNext = (
	records: Records,
	{ callsUnkept }: Partial<Lacking> = {},
): string => {
	const lines = [
		...(callsUnkept?.length ? [CAPTURE_ON_LINE] : []),
		...(records.recordings.current() ? [] : [RECORD_ON_LINE]),
	];
	return lines.length
		? `${lines.join(", then ")}, then play the app`
		: "play the app: recording is on";
};

type Context = Pick<VerbContext<Records>, "records" | "folder">;

/** What was recorded for the experiment since it opened, or where its file says; `only`, those looked into. */
export const casesFoundOf = (
	{ records, folder }: Context,
	{ opened, ended, setup }: ExperimentRecord,
	only: readonly string[] = [],
): CasesFound => {
	const { workOn, cases } = setup.file.read;
	return casesAsked(records, folder, workOn, cases, {
		openedAt: opened,
		...(ended ? { endedAt: ended } : {}),
		only,
	});
};

/**
 * Every case a line can take now: one a conversation, those its version was asked first, then those a count drew for
 * another, so that every version meets the same ones. The conversation of a case named by hand is drawn for no version
 * but one that had drawn it before (runs-cases-waves#D5).
 */
export function casesThere(
	context: Context,
	experiment: ExperimentRecord,
	version?: string,
): CasesThere {
	const { setup } = experiment;
	const { listed, refused, silent, callsUnkept } = casesFoundOf(
		context,
		experiment,
	);
	const picked = version === undefined ? [] : pickedOf(setup, version);
	const own = version === undefined ? [] : casesAskedOf(setup, version);
	const { drawn, named } = casesByHow(setup);
	const first = own.filter((name) => !picked.includes(name));
	const never = named.filter((name) => !first.includes(name));
	const conversations = [
		...conversationsThere(context.records, listed, casesUsed(setup)).values(),
	];
	return {
		order: drawOrder(context.records, listed, {
			first,
			drawn,
			never,
		}),
		conversations: conversations.length,
		picked: conversations.filter(
			(names) =>
				names.some((name) => never.includes(name)) &&
				!names.some((name) => first.includes(name)),
		).length,
		listed,
		met: casesDrawn(setup),
		of: stepText(setup.file.read.workOn),
		lacking: { refused, silent, callsUnkept },
	};
}

/** The cases that can confirm a version: those it is confirmed on already, then one of each conversation no version met: the original is none. */
export function casesUnmet(
	context: Context,
	experiment: ExperimentRecord,
	version: string,
): CasesThere {
	const { records } = context;
	const { n, setup } = experiment;
	const there = casesThere(context, experiment);
	const first = [...confirmingOn(setup, version).keys()];
	const order = drawOrder(records, there.listed, {
		first,
		never: [
			...casesOfVersions(setup),
			...records.experiments
				.held(n)
				.filter((each) => each.version !== originalIn(records, experiment))
				.map(({ caseName }) => caseName),
		].filter((name) => !first.includes(name)),
	});
	const its = new Set(order);
	const conversations = new Set(
		there.listed
			.filter(({ name }) => its.has(name))
			.map(({ conversation }) => conversation),
	);
	return {
		...there,
		order,
		conversations: conversations.size,
		picked: 0,
		listed: there.listed.filter((each) => conversations.has(each.conversation)),
		met: first,
	};
}

/** TAG-1: what keeps the cases of an experiment that asks for tags from having any, and its repair; none otherwise. */
export function untaggedWhy(
	records: Records,
	{ setup }: ExperimentRecord,
): { fault: string; repair: string } | undefined {
	const { workOn, cases } = setup.file.read;
	if (workOn.step || !cases.tags?.length) return undefined;
	const untagged = Recording.tagsFaultOf(records);
	return (
		untagged && {
			fault: untagged.fault,
			repair: `repair ${untagged.program}: it returns a list of key:value`,
		}
	);
}

/** What a line with no case to run on says to do: a tags program at fault repaired first (TAG-1), else the app played. */
export const noCaseNext = (
	records: Records,
	experiment: ExperimentRecord,
	lacking?: Partial<Lacking>,
): string =>
	untaggedWhy(records, experiment)?.repair ?? playNext(records, lacking);

/** None of its conversations carries the tags the file asks for: said, or nobody would know why there is no case. */
export function noneTaggedText(
	{ records, folder }: Context,
	experiment: ExperimentRecord,
): string | undefined {
	const { opened, setup } = experiment;
	const { workOn, cases } = setup.file.read;
	const { tags = [], ...untagged } = cases;
	if (workOn.step || !tags.length) return undefined;
	const { listed } = casesAsked(records, folder, workOn, untagged, {
		openedAt: opened,
	});
	const { size } = new Set(listed.map(({ conversation }) => conversation));
	const why = untaggedWhy(records, experiment);
	return size
		? `none of the ${plural(size, "conversation")} there is tagged ${tags.join(", ")}${why ? `; case tags: ${why.fault}` : ""}`
		: undefined;
}

/** `8 conversations`, or `8 conversations, 1 picked by name`: a picked case's is there, and a count never draws it (runs-cases-waves#D5). */
export const conversationsText = (
	{ conversations, picked }: Pick<CasesThere, "conversations" | "picked">,
	/** Of what, or where, in the words that follow the count. */
	where = "",
): string =>
	`${plural(conversations, "conversation")}${where && ` ${where}`}${picked ? `, ${picked} picked by name` : ""}`;

/** `9 conversations of shop/write`; none yet, why, as far as what was recorded says. */
export const casesThereText = (there: CasesThere): string =>
	[
		there.conversations
			? conversationsText(there, `of ${there.of}`)
			: `no case of ${there.of} yet`,
		...lackingTexts(there.lacking),
	].join("; ");

/** `3 of 8 were played on 5f2de22a, not on the original's 9b81f20`; none where all were on it, or nobody knows. */
export function playedElsewhereText(
	records: Records,
	{ setup }: ExperimentRecord,
	cases: readonly CaseRecord[],
): string | undefined {
	const elsewhere = cases.flatMap(({ graph, sourceRun }) => {
		const { commit } =
			records.runs.factsOf({ graphId: graph, name: sourceRun }) ?? {};
		// what was not committed there is not told apart: the experiment's own file is such a change
		const [sha] = /^[0-9a-f]{7,40}/.exec(commit ?? "") ?? [];
		return sha && !Versions.isSameCommit(sha, setup.original)
			? [sha.slice(0, 7)]
			: [];
	});
	return elsewhere.length
		? `${elsewhere.length} of ${cases.length} ${elsewhere.length === 1 ? "was" : "were"} played on ${[...new Set(elsewhere)].join(", ")}, not on the original's ${setup.original.slice(0, 7)}`
		: undefined;
}

/** The cases typed: a count takes the first ones of the order, a name exactly its own. */
export function casesPicked(there: CasesThere, typed: CasesTyped): string[] {
	const { order, listed, met, of } = there;
	if (typed === "all") return order;
	if (typeof typed === "number") return order.slice(0, typed);
	const its = new Set([...met, ...listed.map(({ name }) => name)]);
	const byWord = typed.map((word) => ({
		word,
		names: its.has(word)
			? [word]
			: listed.filter(({ run }) => run === word).map(({ name }) => name),
	}));
	const unknown = byWord.filter(({ names }) => !names.length);
	if (unknown.length)
		throw new Stopped(
			`no recorded case ${unknown.map(({ word }) => word).join(", ")} here: ${casesThereText(there)}`,
			[`gbench show ${of.split("/")[0]}`],
		);
	return [...new Set(byWord.flatMap(({ names }) => names))];
}
