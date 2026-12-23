// Which recorded cases a line asks for (`--cases`): so many of them, those named, those with a tag, or all. An experiment
// holds every recorded case its file covers; a case is pinned, its seed with it, only once a line asks for it.
import { Cases, casesAsked, type ListedCase, orderNow } from "../cases";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { stepText } from "./experiment-state";
import { Stopped } from "./stopped";
import { isGrowing } from "./waves";

/** A count of all, `all`, or names and tags. */
export type CasesTyped = number | "all" | readonly string[];

export const CASES_FORM =
	"--cases <n> | 'r4,r12' | <tag>:<value> | all: how many in all, or which";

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
	listed: ListedCase[];
	/** The graph, or its step. */
	of: string;
}

type Context = Pick<VerbContext<Records>, "records" | "folder">;

const foundFor = (
	{ records, folder }: Context,
	{ setup }: ExperimentRecord,
	{ only, isKept }: { only: readonly string[]; isKept: boolean },
) => {
	const { workOn, cases } = setup.file.read;
	return casesAsked(records, folder, workOn, cases, {
		...Versions.dataVersionAt(folder, setup.original, "the original"),
		versionName: "the original",
		isKept,
		only,
	});
};

/** Every case the experiment can take now, those recorded since it started after the others. */
export function casesThere(
	context: Context,
	experiment: ExperimentRecord,
): CasesThere {
	const { records } = context;
	const { setup } = experiment;
	const { read } = setup.file;
	const of = stepText(read.workOn);
	if (!isGrowing(setup)) {
		// its cases were chosen at its start, in no order a count can take
		const listed = Cases.listedOf(
			records,
			Cases.named(records, setup.cases.tuning),
			read.cases.balance,
		);
		return { order: listed.map(({ name }) => name), listed, of };
	}
	const { listed } = foundFor(context, experiment, { only: [], isKept: false });
	const asked = new Set(setup.cases.tuning);
	return {
		order: orderNow(
			records,
			read.workOn.graph,
			setup.cases.order ?? [],
			listed,
			(name) => asked.has(name),
		),
		listed,
		of,
	};
}

/** `214 recorded cases of 96 conversations`. */
export const casesThereText = ({ listed, of }: CasesThere): string => {
	const conversations = new Set(listed.map((each) => each.conversation)).size;
	return `${plural(listed.length, "recorded case")} of ${of}${conversations < listed.length ? `, from ${plural(conversations, "conversation")}` : ""}`;
};

/** The cases typed: a count takes the first ones of the order, a name or a tag exactly its own. */
export function casesPicked(there: CasesThere, typed: CasesTyped): string[] {
	const { order, listed, of } = there;
	if (typed === "all") return order;
	if (typeof typed === "number") return order.slice(0, typed);
	const its = new Set(order);
	const byWord = typed.map((word) => ({
		word,
		names: its.has(word)
			? [word]
			: listed
					.filter(({ run, tags }) => run === word || tags.includes(word))
					.map(({ name }) => name),
	}));
	const unknown = byWord.filter(({ names }) => !names.length);
	if (unknown.length) {
		const tags = [...new Set(listed.flatMap((each) => each.tags))].filter(
			(each) => !each.startsWith("group:"),
		);
		const isTag = unknown.some(({ word }) => word.includes(":"));
		throw new Stopped(
			`no recorded case ${unknown.map(({ word }) => word).join(", ")} here: ${casesThereText(there)}${isTag && tags.length ? `; their tags: ${tags.slice(0, 12).join(", ")}` : ""}`,
			[`gbench show ${of.split("/")[0]}`],
		);
	}
	return [...new Set(byWord.flatMap(({ names }) => names))];
}

/** Kept in the records from here on, each with its seed: what every replay of them starts on. */
export function casesPinned(
	context: Context,
	experiment: ExperimentRecord,
	names: readonly string[],
): void {
	const missing = names.filter((name) => !context.records.cases.get(name));
	if (missing.length)
		foundFor(context, experiment, { only: missing, isKept: true });
}
