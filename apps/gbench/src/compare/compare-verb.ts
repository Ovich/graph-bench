// `gbench compare v:<a> [v:<b>]` (the compare spec §3): the judges' files written, their picks read, the verdict said.
// One line does all three, run again: what it answers says what is missing.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer, type VersionKey } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import type { LabContext } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { namedByText } from "../lib/named-by-text";
import { plural } from "../lib/plural";
import { refused as refusedAnswer } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ComparisonSetup,
	ExperimentRecord,
	PairRecord,
	Records,
} from "../records";
import {
	addressOf,
	commonCases,
	type Drawing,
	type Drawn,
	drawnPairs,
	filesOf,
	groupsOf,
} from "./compare-pairs";
import { filesAnswered } from "./compare-reads";
import { comparisonAnswer } from "./compare-words";
import {
	judgeFileOf,
	judgesFolderOf,
	pairsPicked,
	picksPathOf,
	picksWritten,
	writeJudgeFile,
} from "./judge-files";

type Version = Drawing["a"];
const PAIRS_A_CASE = 3;
const HELP = "gbench compare --help";
const ORIGINAL: VersionKey = "original";

/** What the line asks for, once its versions and the rubric are known. */
interface Asked {
	context: LabContext;
	experiment: ExperimentRecord;
	a: Version;
	b: Version;
	kind: ComparisonSetup["kind"];
	most: number;
	isFresh: boolean;
	criteria: ComparisonSetup["criteria"];
	/** `--replies`: the rule's name, and its lines. */
	replies?: { name: string; text: string };
	sources?: string;
	out?: string;
}

const refused = (context: LabContext, why: string, next: string[]) =>
	refusedAnswer(context, "compare", why, next);

const textOf = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" && value ? value : undefined;

const addressIn = (version: Version): string =>
	version.key === ORIGINAL
		? ORIGINAL
		: `v:${[...version.cases.values()].at(-1)?.name}`;

export const compareVerb: VerbHandler<Records> = async (given, request) => {
	const context = given as LabContext;
	const asked = askedOf(context, request);
	if ("exit" in asked) return asked;
	const { experiment, a, b, kind, isFresh, replies } = asked;
	const held = context.records.comparisons.of(experiment.id);
	const ofBoth = held.filter((each) => isOf(each, a.key) && isOf(each, b.key));
	const last =
		a.key === b.key
			? ofBoth.findLast((each) => each.setup.kind === "same")
			: ofBoth.findLast((each) => each.setup.kind !== "same");
	const picks = request.flags.picks ? (request.inputText ?? "") : "";
	if (last && !last.ended) return readPicks(context, last, picks);
	const isRead =
		last &&
		!isFresh &&
		// a look is no comparison yet, and another rule for the replies is another comparison
		!(last.setup.kind === "look" && kind === "full") &&
		(!replies || ruleOf(last.setup.replies) === ruleOf(replies.name));
	return isRead ? comparisonAnswer(context, last) : started(asked, ofBoth);
};

const isOf = (record: ComparisonRecord, key: VersionKey): boolean =>
	record.a === key || record.b === key;
const ruleOf = (named: string | undefined) => named?.replace(/@.*$/, "");

/** The line read: the open experiment's rubric, its two versions and what is given with them; or the refusal. */
function askedOf(
	context: LabContext,
	{ args, flags, inputText }: Parameters<typeof compareVerb>[1],
): Asked | VerbAnswer {
	const experiment = context.records.experiments.current();
	if (experiment?.state !== "agreed")
		return refused(
			context,
			experiment
				? "the person has not agreed to the rubric yet"
				: "no open experiment: a comparison is judged by a rubric the person agreed to",
			[experiment ? "gbench show '@exp'" : "gbench experiment --help"],
		);
	const { checks } = experiment.mandate;
	const criteria = (checks ?? [])
		.filter((check) => check.by === "judge")
		.map(({ name, passesWhen }) => ({ name, asks: passesWhen }));
	if (criteria.length === 0)
		return refused(
			context,
			checks
				? "every check of the rubric is a script's: there is nothing for a judge to read; decide on a check's count"
				: "good is one sentence: a judge needs 2 to 5 criteria, each asked of one reply",
			[checks ? "gbench decide --help" : "gbench experiment --help"],
		);
	const versionOf = (typed: string): Version | undefined =>
		typed === ORIGINAL
			? Experiment.versions(context, experiment).get(ORIGINAL)
			: Experiment.version(context, experiment, typed.replace(/^v:/, ""));
	const missing = (typed: string) =>
		refused(
			context,
			typed === ORIGINAL
				? `the original was not sent under exp:${experiment.id} yet: send it first`
				: `${typed} is no version of exp:${experiment.id}: compare takes v:<variant>, or original`,
			[typed === ORIGINAL ? "gbench resend --help" : "gbench show '@exp'"],
		);
	const [typedA, typedB] = args;
	if (!typedA)
		return refused(context, "compare needs a version: v:<variant>", [HELP]);
	const a = versionOf(typedA);
	if (!a) return missing(typedA);
	// while one of its comparisons is open, the version alone names it
	const open = context.records.comparisons
		.of(experiment.id)
		.findLast((each) => !each.ended && isOf(each, a.key));
	const other = open && (open.a === a.key ? open.b : open.a);
	const key = other ?? Experiment.reference(context, experiment).version;
	const b = typedB
		? versionOf(typedB)
		: Experiment.versions(context, experiment).get(key);
	if (!b) return missing(typedB ?? ORIGINAL);
	if (!typedB && !open && a.key === b.key)
		return refused(
			context,
			`"${a.name}" is the one to beat itself: name what to compare it with`,
			a.key === ORIGINAL
				? [HELP]
				: [gbenchLine("compare", addressIn(a), ORIGINAL)],
		);
	const most = flags.pairs === undefined ? PAIRS_A_CASE : Number(flags.pairs);
	if (!Number.isInteger(most) || most < 1 || most > 10)
		return refused(context, `--pairs takes 1 to 10, not ${flags.pairs}`, [
			HELP,
		]);
	const replies = textOf(flags.replies);
	return {
		context,
		experiment,
		a,
		b,
		kind: a.key === b.key ? "same" : most === 1 ? "look" : "full",
		most,
		isFresh: flags.fresh === true,
		criteria,
		...(replies
			? {
					replies: {
						name: namedByText(replies, inputText ?? ""),
						text: inputText ?? "",
					},
				}
			: {}),
		sources: textOf(flags.sources),
		out: textOf(flags.out),
	};
}

// ── a comparison started ─────────────────────────────────────────────────

function started(
	asked: Asked,
	ofBoth: readonly ComparisonRecord[],
): VerbAnswer {
	const { context, experiment, a, b, kind, isFresh, criteria, replies } = asked;
	const { comparisons } = context.records;
	const keptOn = (version: Version) =>
		Experiment.keptOn(context, experiment, version.key);
	const readBy = (records: (number | undefined)[]) =>
		new Set(
			records
				.flatMap((id) => (id === undefined ? [] : comparisons.pairsOf(id)))
				.flatMap((pair) => [addressOf(pair.a), addressOf(pair.b)]),
		);
	const chose = new Map(
		[keptOn(a), keptOn(b)].flatMap((id) =>
			[...readBy([id])].map((address) => [address, id] as const),
		),
	);
	const read = readBy(ofBoth.map((each) => each.id));
	const texts = replies && linesOf(replies.text);
	if (typeof texts === "string") return refused(context, texts, [HELP]);
	const drawn = drawnPairs(context, {
		a,
		b,
		isSame: kind === "same",
		most: asked.most,
		...(texts ? { texts } : {}),
		out: isFresh ? new Set([...read, ...chose.keys()]) : new Set(),
		last: new Set([...read, ...chose.keys()]),
	});
	const why = whyNot(asked, drawn);
	if (why) return refused(context, ...why);
	if (asked.sources) {
		const lacking = sourced(drawn, asked.sources);
		if (lacking.length)
			return refused(
				context,
				`the versions share no message on ${lacking.join(", ")}, and ${asked.sources} has no ${lacking[0]}.txt: a judge would not know what the replies answer`,
				[HELP],
			);
	}
	const files = filesOf(
		drawn.pairs.filter((pair) => !pair.better),
		(pair) =>
			pair.a.text.length +
			pair.b.text.length +
			JSON.stringify(drawn.facts[pair.case]).length,
		kind === "look",
	);
	const pairs: PairRecord[] = [
		...drawn.pairs
			.filter((pair) => pair.better)
			.map((pair) => ({ ...pair, first: "a" as const })),
		...files.flatMap((file, at) =>
			file.map((pair) => ({ ...pair, file: at + 1 })),
		),
	]
		.sort((one, other) => one.n - other.n)
		.map((pair, at) => ({ ...pair, n: at + 1, blindId: blindId() }));
	const choseBy = pairs
		.flatMap((pair) => [addressOf(pair.a), addressOf(pair.b)])
		.map((address) => chose.get(address))
		.find((id) => id !== undefined);
	const id = comparisons.add(
		{ experiment: experiment.id, a: a.key, b: b.key },
		pairs,
		(made) => ({
			kind,
			criteria,
			...(experiment.mandate.judge
				? { judge: experiment.mandate.judge.name }
				: {}),
			...(ofBoth.length && isFresh ? { fresh: true } : {}),
			...(choseBy ? { choseBy } : {}),
			...(keptOn(a) !== undefined && b.key === ORIGINAL
				? { fromStart: true }
				: {}),
			...(replies ? { replies: replies.name } : {}),
			failed: drawn.failed,
			isShort: drawn.isShort,
			messagesLeftOut: drawn.messagesLeftOut,
			facts: drawn.facts,
			files: files.map((_, at) =>
				join(
					asked.out ?? judgesFolderOf(context.records.project, made),
					`judge-${at + 1}.txt`,
				),
			),
		}),
	);
	const record = comparisons.get(id) as ComparisonRecord;
	writeMissing(context, record, pairs);
	return files.length === 0
		? readPicks(context, record, "")
		: judgesAnswer(context, record, record.setup.files, EXIT.done);
}

const blindId = () => `p-${randomBytes(4).toString("hex")}`;

/** `--replies`, one JSON line a reply; or what is wrong with it. */
function linesOf(text: string): Map<string, string> | string {
	const lines = text.split("\n").filter((line) => line.trim());
	const held = new Map<string, string>();
	for (const [at, line] of lines.entries()) {
		let said: { reply?: unknown; text?: unknown } = {};
		try {
			said = JSON.parse(line) as typeof said;
		} catch {}
		if (typeof said.reply !== "string" || typeof said.text !== "string")
			return `--replies line ${at + 1} is no {"reply":"v:<variant>/t:<n>","text":"…"}`;
		held.set(said.reply, said.text);
	}
	return held;
}

/** Why no judge can be given these pairs, and the line that helps; undefined when one can. */
function whyNot(
	{ context, experiment, a, b, isFresh }: Asked,
	drawn: Drawn,
): [why: string, next: string[]] | undefined {
	if (commonCases(a, b).length === 0) {
		const sharing = [...Experiment.versions(context, experiment).values()]
			.filter((each) => each !== a && commonCases(a, each).length)
			.map((each) => `"${each.name}"`);
		return [
			`"${a.name}" and "${b.name}" share no case: a lab is a case, or what --case said of it; ${sharing.length ? `"${a.name}" shares some with ${sharing.join(", ")}` : "no other version shares one"}`,
			["gbench lab --help"],
		];
	}
	if (drawn.pairs.length === 0)
		return [
			isFresh
				? "no answer is left that no comparison of these two has read: draw them first"
				: "no case has an answer of both: draw them first",
			[b, a].map((version) => Experiment.draw(context, version).line),
		];
	if (drawn.untold.length)
		return [
			`--replies lacks ${plural(drawn.untold.length, "line")}: ${drawn.untold.slice(0, 5).join(", ")}${drawn.untold.length > 5 ? " …" : ""}`,
			[HELP],
		];
	return undefined;
}

/** `<case>.txt` of a folder put with each case's facts; the cases that have neither it nor a shared message. */
function sourced(drawn: Drawn, folder: string): string[] {
	return Object.entries(drawn.facts).flatMap(([of, facts]) => {
		const path = join(folder, `${of}.txt`);
		if (existsSync(path)) facts.source = readFileSync(path, "utf8");
		return facts.source || facts.messages.length ? [] : [of];
	});
}

// ── the judges ───────────────────────────────────────────────────────────

/** Each judge's file that is not there, written; a comparison's files can always be had again. */
function writeMissing(
	context: LabContext,
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
): void {
	const { mandate } = context.records.experiments.get(record.experiment) ?? {};
	for (const [at, path] of record.setup.files.entries())
		if (!existsSync(path))
			writeJudgeFile(
				path,
				judgeFileOf(
					{ ...record.setup, instructions: mandate?.judge?.text },
					pairs.filter((pair) => pair.file === at + 1),
					picksPathOf(path),
				),
			);
}

/** What to do with the files, short: a look is asked for often. */
function judgesAnswer(
	context: LabContext,
	record: ComparisonRecord,
	files: readonly string[],
	exit: typeof EXIT.done | typeof EXIT.stillRunning,
): VerbAnswer {
	const isLook = record.setup.kind === "look";
	// the judge kept on has met the reference: enough for a look, never for a comparison
	const who = isLook
		? "hand this to your judge, or start one (graph-bench:judge), in the background"
		: `start ${files.length === 1 ? "a fresh graph-bench:judge" : `${files.length} fresh graph-bench:judge, one a file, all at once`} (not the one kept on), each told`;
	return {
		...comparisonAnswer(context, record),
		text: [
			`compare:${record.id}  ${isLook ? "a look, " : ""}${exit === EXIT.done ? "to judge" : "not judged yet"}; ${who}:`,
			...files.map(
				(path) => `  Read ${path}, whole, and do exactly what it says.`,
			),
			"a judge that may not write answers with its lines: hand them over with --picks -",
		].join("\n"),
		next: [lineOf(context, record)],
		exit,
	};
}

/** The line that reads a comparison, again and again until it is finished. */
const lineOf = (context: LabContext, record: ComparisonRecord): string => {
	const experiment = context.records.experiments.get(
		record.experiment,
	) as ExperimentRecord;
	const versions = Experiment.versions(context, experiment);
	return gbenchLine(
		"compare",
		...[record.a, record.b].flatMap((key) => {
			const version = versions.get(key);
			return version ? [addressIn(version)] : [];
		}),
	);
};

/**
 * The judges' picks read, from beside their files and from `--picks`. Judges still out: exit 3, their files named. All
 * answered and a pick missing or broken: those pairs go once to a fresh judge. Then what has no pick is left out.
 */
function readPicks(
	context: LabContext,
	record: ComparisonRecord,
	given: string,
): VerbAnswer {
	const { comparisons } = context.records;
	const { setup, id } = record;
	const held = comparisons.pairsOf(id);
	const picked = new Map(
		pairsPicked(
			`${picksWritten(setup.files)}\n${given}`,
			held,
			setup.criteria,
		).map((pair) => [pair.n, pair]),
	);
	const pairs = held.map((pair) => picked.get(pair.n) ?? pair);
	const open = pairs.filter((pair) => !pair.better);
	const answered = filesAnswered(record, pairs);
	const out = setup.files.filter((_, at) => !answered[at]);
	if (out.length) {
		comparisons.pick(id, [...picked.values()], {});
		writeMissing(context, record, pairs);
		return judgesAnswer(context, record, out, EXIT.stillRunning);
	}
	if (open.length && !setup.askedAgain) {
		const groups = groupsOf(open);
		const files = groups.map((_, at) =>
			setup.files[0]?.replace(
				/judge-\d+\.txt$/,
				`judge-${setup.files.length + at + 1}.txt`,
			),
		) as string[];
		const again = groups.flatMap((group, at) =>
			group.map((pair) => ({
				...pair,
				blindId: blindId(),
				file: setup.files.length + at + 1,
			})),
		);
		const now: ComparisonSetup = {
			...setup,
			files: [...setup.files, ...files],
			askedAgain: true,
		};
		comparisons.pick(id, [...picked.values(), ...again], { setup: now });
		const asked = { ...record, setup: now };
		writeMissing(context, asked, comparisons.pairsOf(id));
		return judgesAnswer(context, asked, files, EXIT.stillRunning);
	}
	comparisons.pick(id, [...picked.values()], { isEnded: true });
	return {
		...comparisonAnswer(context, comparisons.get(id) as ComparisonRecord),
		acted: true,
	};
}
