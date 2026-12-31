// The verbs' side of an experiment's own version numbers (T16, T51; the numbering itself is records/version-numbers.ts):
// which experiment a verb's words are read in, and a verb read and answered in that experiment's numbering.
import {
	EXIT,
	type VerbAnswer,
	type VerbName,
	type VerbRequest,
	versionMissOf,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import {
	type ExperimentRecord,
	numberedIn,
	type Records,
	versionNumbersOf,
} from "../records";
import { Versions } from "../versions";
import { Halts } from "./halts";
import { samplesOf } from "./reading/experiment-state";
import { Work } from "./work";

/** `v2`, `v2/r3`, `exp:2/v2`. */
const NUMBERED_VERSION = /^(?:gbench:\/\/[^/]+\/)?(exp:\d+\/)?(v\d+)(?:\/|$)/;

/** The verbs whose first word may be a version. */
const OF_A_VERSION: readonly VerbName[] = ["try", "finish", "show"];

/**
 * V5-m2, SH-6: `exp:4 has no v2: its versions: original, v1` when a verb is asked of a version, or `--against` one, and the
 * experiment its words are read in has none of that name in its own numbering (the kept name it would otherwise reach is
 * another's); and the line that reads its newest version, else where it stands. A folder of that name is a folder.
 */
function versionMissIn(
	records: Records,
	{ verb, args, typed: asTyped, flags }: VerbRequest,
): { miss: string; next: string } | undefined {
	if (!OF_A_VERSION.includes(verb as VerbName)) return undefined;
	const [path = ""] = args;
	const isFolder = asTyped !== undefined && Versions.isCheckout(path);
	const missOf = (word: unknown) =>
		typeof word === "string"
			? missingVersionOf(records, args, word)
			: undefined;
	return (
		(isFolder ? undefined : missOf(asTyped ?? path)) ?? missOf(flags.against)
	);
}

function missingVersionOf(
	records: Records,
	args: readonly string[],
	word: string,
): { miss: string; next: string } | undefined {
	const [, within = "", typed] = NUMBERED_VERSION.exec(word) ?? [];
	const experiment =
		typed && experimentOfWords(records, within ? [word] : args);
	if (!experiment) return undefined;
	const { shown } = versionNumbersOf(records, experiment);
	// one stopped has its number still: it is read, and taken up again, by it
	if (numberedIn(experiment).some((name) => shown(name) === typed))
		return undefined;
	const versions = experiment.setup.versions.map((name) => ({
		name: shown(name),
		original: records.versions.get(name)?.original === true,
	}));
	const miss = versionMissOf({ n: experiment.n, versions }, typed);
	if (miss === undefined) return undefined;
	const newest = versions.filter(({ original }) => !original).at(-1);
	const look = lookMeant(records, experiment, word.split(`${typed}/`)[1]);
	return look
		? {
				miss: `${miss}; ${look.commit}, tried with --only alone, has no number before a try without it: read it by that commit`,
				next: gbenchLine("show", `${within}${look.commit}${look.rest}`),
			}
		: {
				miss,
				next: `gbench show${newest ? ` ${within}${newest.name}` : within && ` exp:${experiment.n}`}`,
			};
}

/** The newest version only looked at (`try --only`) that has the case asked for, else the newest: by its commit, no number. */
function lookMeant(
	records: Records,
	experiment: ExperimentRecord,
	within = "",
): { commit: string; rest: string } | undefined {
	const { n } = experiment;
	const numbered = numberedIn(experiment);
	const held = new Set(records.experiments.heldVersions(n));
	const looks = records.versions
		.list()
		.filter(
			({ name, original }) =>
				!original && held.has(name) && !numbered.includes(name),
		);
	const [caseName = ""] = within.split("/");
	const having = looks.findLast(
		({ name }) => samplesOf(records, n, name, caseName).length,
	);
	const look = having ?? looks.at(-1);
	return (
		look && {
			commit: look.commit.slice(0, 7),
			rest: having && caseName ? `/${within}` : "",
		}
	);
}

/** The experiment a verb's words are read in: the one an `exp:<n>` or a `compare:<n>` names, else the running one, else the newest. */
export function experimentOfWords(
	records: Records,
	words: readonly string[],
): ExperimentRecord | undefined {
	for (const word of words) {
		const [, kind, n] =
			/^(?:gbench:\/\/[^/]+\/)?(exp|compare):(\d+)/.exec(word) ?? [];
		const named =
			kind === "exp"
				? Number(n)
				: kind && records.comparisons.get(Number(n))?.setup.experiment;
		if (named) return records.experiments.get(named);
	}
	return records.experiments.current();
}

/** A verb of the experiment, its words read and its answer and said lines written in the experiment's own numbering; a
 * version it has not is refused before the verb reads it. */
export const inOwnNumbers =
	(handler: VerbHandler<Records>): VerbHandler<Records> =>
	async (context, request) => {
		const { records, say } = context;
		const missing = versionMissIn(records, request);
		if (missing)
			return refused(context, request.verb, missing.miss, [missing.next]);
		// read again each time: a version tried joins the experiment, a start makes one
		const numbers = () =>
			versionNumbersOf(records, experimentOfWords(records, request.args));
		const { kept } = numbers();
		// V5-8: every word a version can be typed in: the words, the word as typed (start, try and finish get a path
		// resolved from it, `main.ts`), each flag's value (`--against v1`)
		const flags = Object.fromEntries(
			Object.entries(request.flags).map(([name, value]) => [
				name,
				typeof value === "string" ? kept(value) : value,
			]),
		);
		const notes: string[] = [];
		const sentBefore = Work.sentCount(records);
		const answer = await handler(
			{
				...context,
				notes,
				...(say ? { say: (line) => say(numbers().shown(line)) } : {}),
			},
			{
				...request,
				args: request.args.map(kept),
				...(request.typed === undefined ? {} : { typed: kept(request.typed) }),
				flags,
			},
			// under the answer's head, among its lines
		).finally(() =>
			context.notes?.push(
				...notes.map((note) => `  ${numbers().shown(note).trimStart()}`),
			),
		);
		// in the kept names, as every record: `shown` twice would name another version. A line refused before it sent anything
		// stopped nothing: the experiment and its versions stand as they did (V1-16)
		if (answer.exit !== EXIT.refused || Work.sentCount(records) > sentBefore)
			Halts.note(records, request.verb, answer, request.flags);
		const { shown } = numbers();
		return {
			...answer,
			// V6-5: an address reads back to what it names
			address: shown(answer.address),
			text: shown(answer.text),
			next: answer.next.map(shown),
			data: JSON.parse(shown(JSON.stringify(answer.data ?? null))),
		};
	};

/** The verbs read and answered in an experiment's numbering. */
const NUMBERED: readonly VerbName[] = [
	"start",
	"case",
	"try",
	"finish",
	"judge",
	"show",
];

/** The answer to a verb that threw: kept as what stopped its line, then its cause in the experiment's own numbering. */
export function thrownInOwnNumbers(
	records: Records,
	{ verb, args, flags }: VerbRequest,
	failed: VerbAnswer,
): VerbAnswer {
	if (!NUMBERED.includes(verb)) return failed;
	const { kept, shown } = versionNumbersOf(
		records,
		experimentOfWords(records, args),
	);
	Halts.note(
		records,
		verb,
		{
			...failed,
			// the line again, as it was typed: in the experiment's numbering already
			next: failed.next.map((line) => line.split(" ").map(kept).join(" ")),
		},
		flags,
	);
	return {
		...failed,
		text: shown(failed.text),
		data: JSON.parse(shown(JSON.stringify(failed.data))),
	};
}
