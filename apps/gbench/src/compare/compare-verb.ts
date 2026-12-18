// `gbench compare v:<a> [v:<b>]` (the compare spec §3): the judges' files written, their picks read, the verdict said.
// One line does all three, run again: what it answers says what is missing.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	type CheckStep,
	checkWords,
	type DryRun,
	EXIT,
	type MandateCheck,
	type VerbAnswer,
	type VerbRequest,
	type VersionKey,
} from "@graph-bench/contracts";
import {
	ANSWERS_LEAST,
	apartOf,
	Experiment,
	type HeldVersion,
	ORIGINAL,
} from "../experiment";
import { OK_LINE } from "../experiment/experiment-setup";
import type { LabContext } from "../lab";
import {
	isReader,
	readerFileOf,
	readerOfRule,
	readerRule,
	runReader,
} from "../lib/check-scripts";
import { gbenchLine, oneLine } from "../lib/command-lines";
import { namedByText } from "../lib/named-by-text";
import { firstOf, plural } from "../lib/plural";
import { selfCommand } from "../lib/self-command";
import { answerOf, refused as refusedAnswer } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import {
	type ComparisonRecord,
	type ComparisonSetup,
	type ExperimentRecord,
	isJudged,
	type PairRecord,
	type Records,
} from "../records";
import { checkedPairs, scriptsError, scriptsOf } from "./compare-checks";
import { importedComparison } from "./compare-import";
import { checkStepOf, foundOnTargets } from "./compare-numbers";
import { comparisonsIn } from "./compare-overview";
import {
	addressOf,
	commonCases,
	type Drawn,
	drawnPairs,
	filesOf,
	groupsOf,
	PAIRS_MOST,
	settledPick,
} from "./compare-pairs";
import { evidenceReadingOf, filesAnswered, numbersIn } from "./compare-reads";
import {
	comparisonAnswer,
	keepStandsLines,
	readingLineOf,
} from "./compare-words";
import {
	judgeFileOf,
	judgesFolderOf,
	pairsPicked,
	pickersCriteria,
	picksPathOf,
	picksWritten,
	writeJudgeFile,
} from "./judge-files";
import {
	type JudgeFileStatus,
	judgeFilesStatus,
	judgesInLines,
} from "./judge-status";
import {
	answersPathOf,
	retestAgreement,
	retestFilesOf,
	singleAnswered,
	singleGraderFileAgain,
	singleGraderFilesOf,
	withSingleGrades,
} from "./single-graders";

const PAIRS_A_CASE = 3;
const HELP = "gbench compare --help";

/** What the line asks for, once its versions and the rubric are known. */
interface Asked {
	context: LabContext;
	experiment: ExperimentRecord;
	a: HeldVersion;
	b: HeldVersion;
	kind: ComparisonSetup["kind"];
	most: number;
	isFresh: boolean;
	criteria: ComparisonSetup["criteria"];
	/** `--replies`: the rule's name, and its lines; or a reader of the project's, which reads every sample itself. */
	replies?: { name: string; text: string; reader?: string };
	sources?: string;
	out?: string;
	/** Drawn again under its own number: no judge picked on it, and the line gives it other replies or sources. */
	replacing?: ComparisonRecord;
	/** Said first: what was taken over from an earlier comparison, or rebuilt. */
	said?: string[];
	/** `--checks-only`: the rubric's scripts on the samples it would draw, no judge, nothing recorded. */
	checksOnly?: true;
	/** The rubric `--checks-only` runs: the one proposed while it waits for the human's yes, else the one in force. */
	/** `of`: the experiment whose rubric it is, which keeps the run's figures as its last dry run. */
	scriptsRubric?: {
		checks?: readonly MandateCheck[];
		words: string;
		/** Its number: the last dry run's figures are kept under it. */
		n: number;
		of: ExperimentRecord;
	};
	/** `--checks-only` in a draft: the experiment whose samples the scripts read, from before this one. */
	before?: number;
}

const refused = (context: LabContext, why: string, next: string[]) =>
	refusedAnswer(context, "compare", why, next);

const textOf = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" && value ? value : undefined;

export const compareVerb: VerbHandler<Records> = async (given, request) => {
	const context = given as LabContext;
	if (request.flags["checks-only"] === true) {
		const conflict = (
			["import", "picks", "again", "translations"] as const
		).find(
			(flag) =>
				request.flags[flag] !== undefined && request.flags[flag] !== false,
		);
		if (conflict)
			return refused(
				context,
				`--checks-only runs the scripts and records nothing; --${conflict} records: give one or the other`,
				[gbenchLine("compare", ...request.args, "--checks-only")],
			);
	}
	const isRejudged = request.flags.again === true;
	const picked =
		isRejudged && !request.args.length ? undecided(context) : request.args;
	if (!Array.isArray(picked)) return picked;
	const args = picked;
	const imported = textOf(request.flags.import);
	if (imported)
		return importedComparison(context, args, imported, request.inputText ?? "");
	const asked = askedOf(context, { ...request, args });
	if ("exit" in asked) return asked;
	const { comparisons } = context.records;
	const newest = comparisons.of(asked.experiment.id).at(-1)?.id ?? 0;
	const answer = answerFor(asked, request);
	const apart = firstOf(apartOf([asked.a, asked.b]));
	// a keep on either side is said first, and a comparison this line drew as the step that follows it (v2-F13)
	const drawn = comparisons.of(asked.experiment.id).at(-1)?.id;
	const keep =
		answer.exit === EXIT.refused
			? []
			: keepStandsLines(
					comparisonsIn(context, asked.experiment),
					[asked.a.key, asked.b.key],
					drawn !== undefined && drawn > newest ? drawn : undefined,
				);
	return { ...answer, text: [...keep, answer.text, ...apart].join("\n") };
};

function answerFor(asked: Asked, request: VerbRequest): VerbAnswer {
	const { context, experiment, a, b, kind, isFresh, replies } = asked;
	const ofBoth = context.records.comparisons
		.of(experiment.id)
		// what the bench judged: one judged outside it is history, never what follows
		.filter((each) => isOfBoth(each, a.key, b.key) && !each.setup.imported);
	if (request.flags["checks-only"] === true) {
		const base = isFresh ? carriedOver(asked, ofBoth) : asked;
		return "exit" in base
			? base
			: started({ ...base, checksOnly: true }, ofBoth);
	}
	const isLook = ({ setup }: ComparisonRecord) => setup.kind === "look";
	// a pilot asked is a pilot, never the whole comparison of the two
	const open = ofBoth.findLast(
		(each) => !each.ended && (kind !== "look" || isLook(each)),
	);
	const picks = request.flags.picks ? (request.inputText ?? "") : "";
	if (open && !picks && isRedrawn(asked, open)) {
		if (!isUnpicked(context, open))
			return withLines(readPicks(context, open, picks), [
				`compare:${open.id} has answers from its judges: it stays as it was set up; a judged comparison is never drawn again`,
			]);
		return started(
			{
				...asked,
				kind: open.setup.kind,
				replacing: open,
				said: [
					...(asked.said ?? []),
					`compare:${open.id} drawn again: no judge had picked, and this line gives it ${changedOf(asked, open).join(" and ")}; its old files are removed`,
				],
			},
			ofBoth.filter((each) => each.id !== open.id),
		);
	}
	if (open) return readPicks(context, open, picks);
	if (request.flags.translations)
		return translated(
			context,
			ofBoth.findLast((each) => each.setup.kind !== "selfCheck"),
			request.inputText ?? "",
		);
	const isFull = ({ setup }: ComparisonRecord) => setup.kind === "full";
	if (request.flags.again === true)
		return judgedAgain(asked, ofBoth.findLast(isFull) ?? ofBoth.at(-1));
	// once a full one exists, its answers by another rule for the replies are a look: only --fresh reads new ones
	const isAgain = kind === "full" && ofBoth.some(isFull);
	const ofRule = ofBoth.filter(
		({ setup }) => !replies || ruleOf(setup.replies) === ruleOf(replies.name),
	);
	const last =
		kind === "full"
			? (ofRule.findLast(isFull) ?? (isAgain ? ofRule.at(-1) : undefined))
			: kind === "look"
				? ofRule.findLast(isLook)
				: ofRule.at(-1);
	if (last && !isFresh)
		return needsRetest(last)
			? retestAdded(context, last)
			: comparisonAnswer(context, last);
	if (!isFresh)
		return started(
			isAgain ? { ...asked, kind: "look", most: 1 } : asked,
			ofBoth,
		);
	const carried = carriedOver(asked, ofBoth);
	return "exit" in carried ? carried : started(carried, ofBoth);
}

/**
 * A self-check made before single graders were graded twice, not held: its first grading stands, only the second is new.
 * Fresh judges grade the same replies again; the check reads again when they are in.
 */
const needsRetest = ({ ended, setup }: ComparisonRecord): boolean =>
	Boolean(ended) &&
	setup.kind === "selfCheck" &&
	setup.selfCheck !== "passed" &&
	(setup.single ?? []).some((each) => !each.retest) &&
	!(setup.single ?? []).some((each) => each.retest);

function retestAdded(
	context: LabContext,
	record: ComparisonRecord,
): VerbAnswer {
	const { comparisons } = context.records;
	const { selfCheck, selfCheckWhy, retest, ...kept } = record.setup;
	const again = retestFilesOf(kept.single ?? []);
	const setup = { ...kept, single: [...(kept.single ?? []), ...again] };
	comparisons.pick(record.id, [], { setup, isReopened: true });
	const reopened = comparisons.get(record.id) as ComparisonRecord;
	writeMissing(context, reopened, comparisons.pairsOf(record.id));
	return withLines(
		judgesAnswer(
			context,
			reopened,
			again.flatMap(({ files }) => files),
			EXIT.done,
		),
		[
			`compare:${record.id}'s single graders graded once: the same replies go to fresh judges again, its first grades kept; the self-check reads how alike the two gradings are`,
		],
	);
}

/** The agent's translations, kept for the human's eyes alone: the judges read what the reader reads. */
function translated(
	context: LabContext,
	record: ComparisonRecord | undefined,
	text: string,
): VerbAnswer {
	const lines = linesOf(text, "--translations");
	if (!record || typeof lines === "string")
		return refused(
			context,
			typeof lines === "string" ? lines : "no comparison of these two yet",
			[HELP],
		);
	const { translations: held } = record.setup;
	context.records.comparisons.pick(record.id, [], {
		setup: {
			...record.setup,
			translations: { ...held, ...Object.fromEntries(lines) },
		},
	});
	return comparisonAnswer(context, record);
}

/** Of these two and no others, whichever was named first. */
const isOfBoth = (
	record: ComparisonRecord,
	a: VersionKey,
	b: VersionKey,
): boolean =>
	(record.a === a && record.b === b) || (record.a === b && record.b === a);
const ruleOf = (named: string | undefined) => named?.replace(/@.*$/, "");

/** The line read: the open experiment's rubric, its two versions and what is given with them; or the refusal. */
function askedOf(
	context: LabContext,
	{ args, flags, inputText }: Parameters<typeof compareVerb>[1],
): Asked | VerbAnswer {
	const experiment = context.records.experiments.current();
	const isChecksOnly = flags["checks-only"] === true;
	if (isChecksOnly && experiment?.state === "draft")
		return draftChecksAsked(context, experiment, args, flags, inputText);
	if (experiment?.state !== "agreed")
		return refused(
			context,
			experiment
				? "the human has not agreed to the rubric yet"
				: "no open experiment: a comparison is judged by a rubric the human agreed to",
			[experiment ? "gbench show '@exp'" : "gbench experiment --help"],
		);
	const proposed = isChecksOnly ? experiment.rubricProposed : undefined;
	const checks = (proposed ?? experiment.rubrics.at(-1))?.checks;
	const criteria = Experiment.criteria(experiment.rubrics.at(-1));
	if (criteria.length === 0 && !isChecksOnly)
		return refused(
			context,
			checks
				? "every check of the rubric is a script's: there is nothing for a judge to read; decide on a check's count"
				: "good is one sentence: a judge needs 2 to 5 criteria, each asked of one reply",
			[
				checks
					? "gbench decide --help"
					: gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
			],
		);
	const wrongScript = scriptsError(
		context.records.project.recordsFolder,
		checks,
	);
	if (wrongScript)
		return refused(context, wrongScript, [
			gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
		]);
	const versionOf = (typed: string) =>
		Experiment.versionTyped(context, experiment, typed);
	const isBaseline = (typed: string) =>
		typed === ORIGINAL || typed === "baseline";
	const missing = (typed: string) =>
		refused(
			context,
			isBaseline(typed)
				? `the original was not sent under exp:${experiment.id} yet: once it is, its samples from before count too`
				: /^v\d+$/.test(typed)
					? Experiment.noVersion(context, experiment, typed)
					: `${typed} is no version of exp:${experiment.id}: compare takes its number, v12, v:<variant>, or original`,
			[
				isBaseline(typed)
					? Experiment.firstDraw(experiment)
					: "gbench show '@exp'",
			],
		);
	const [typedA, typedB] = args;
	if (!typedA)
		return refused(context, "compare needs a version: v12, or v:<variant>", [
			HELP,
		]);
	const a = versionOf(typedA);
	if (!a) return missing(typedA);
	// alone, a version is compared with the baseline: an open comparison of it with another is named by both
	const b = typedB
		? versionOf(typedB)
		: Experiment.versions(context, experiment).get(
				Experiment.reference(context, experiment).version,
			);
	if (!b) return missing(typedB ?? ORIGINAL);
	if (!typedB && a.key === b.key)
		return refused(
			context,
			`${a.label} is the baseline itself: name what to compare it with`,
			a.key === ORIGINAL
				? [HELP]
				: [gbenchLine("compare", a.address, ORIGINAL)],
		);
	const most = flags.pairs === undefined ? PAIRS_A_CASE : Number(flags.pairs);
	if (!Number.isInteger(most) || most < 1 || most > 10)
		return refused(context, `--pairs takes 1 to 10, not ${flags.pairs}`, [
			HELP,
		]);
	const kept = experiment.mandate.given;
	const read = repliesOf(
		context,
		experiment.id,
		textOf(flags.replies),
		inputText,
		kept?.replies,
	);
	if ("unread" in read) return refused(context, read.unread, [HELP]);
	const sources = textOf(flags.sources) ?? kept?.sources;
	return {
		context,
		experiment,
		// what every version is measured from stands second, however it was typed
		...(a.key === Experiment.start(context, experiment)
			? { a: b, b: a }
			: { a, b }),
		kind: a.key === b.key ? "selfCheck" : most === 1 ? "look" : "full",
		most,
		isFresh: flags.fresh === true,
		criteria,
		...(isChecksOnly
			? {
					scriptsRubric: {
						...(checks ? { checks } : {}),
						words: proposed
							? `rubric ${experiment.rubrics.length + 1}, proposed`
							: `rubric ${experiment.rubrics.length}, in force`,
						n: experiment.rubrics.length + (proposed ? 1 : 0),
						of: experiment,
					},
				}
			: {}),
		...read,
		said: [...(read.said ?? []), ...keptSaid(experiment, flags)],
		sources,
		out: textOf(flags.out),
	};
}

/**
 * The first compare that gives a reader or a sources folder the experiment has none of: kept, so later compares need no
 * flag; said in one line.
 */
function keptFirst(asked: Asked): void {
	const { context, experiment } = asked;
	const kept = experiment.mandate.given ?? {};
	const adds = {
		...(asked.replies?.reader && !kept.replies
			? { replies: asked.replies.reader }
			: {}),
		...(asked.sources && !kept.sources ? { sources: asked.sources } : {}),
	};
	if (!adds.replies && !adds.sources) return;
	context.records.experiments.update(experiment.id, {
		mandate: { ...experiment.mandate, given: { ...kept, ...adds } },
	});
	asked.said = [
		...(asked.said ?? []),
		`exp:${experiment.id} keeps ${[
			...(adds.replies ? [`reader ${adds.replies}`] : []),
			...(adds.sources ? [`sources ${adds.sources}`] : []),
		].join(" and ")}: later compares need no flag`,
	];
}

/** One line for what a compare reads because the experiment keeps it, not because the line gave it. */
function keptSaid(
	experiment: ExperimentRecord,
	flags: Parameters<typeof compareVerb>[1]["flags"],
): string[] {
	const kept = experiment.mandate.given;
	const used = [
		...(kept?.replies && textOf(flags.replies) === undefined
			? [`reader ${kept.replies}`]
			: []),
		...(kept?.sources && textOf(flags.sources) === undefined
			? [`sources ${kept.sources}`]
			: []),
	];
	return used.length
		? [`${used.join(", ")}: as exp:${experiment.id} keeps them`]
		: [];
}

/** The labs a draft tunes on; never its test cases. */
const draftLabsOf = (
	context: LabContext,
	draft: ExperimentRecord,
): Set<string> => {
	// the test cases stay unread until the end, by the scripts too
	const named = [draft.mandate.cases?.of];
	return new Set(
		named.flatMap((name) => {
			if (!name) return [];
			const tag = /^tag:(.+)$/.exec(name)?.[1];
			return tag
				? context.records.labs.tagged(tag).map((lab) => lab.name)
				: [name];
		}),
	);
};

/** A version kept to the draft's cases: their newest requests only. */
const onLabs = (
	version: HeldVersion,
	labs: ReadonlySet<string>,
): HeldVersion => ({
	...version,
	cases: new Map(
		[...version.cases].filter(([, variant]) => labs.has(variant.lab)),
	),
});

/**
 * `--checks-only` in a draft: no sample is the draft's yet, so the scripts read the samples its cases already hold,
 * the versions of the newest earlier experiment that sent on them. Never the yes first: a rubric is tried before it is agreed.
 */
function draftChecksAsked(
	context: LabContext,
	draft: ExperimentRecord,
	args: string[],
	flags: Parameters<typeof compareVerb>[1]["flags"],
	inputText: string | undefined,
): Asked | VerbAnswer {
	const labs = draftLabsOf(context, draft);
	const source = context.records.experiments
		.list()
		.find(
			(each) =>
				each.id !== draft.id &&
				each.state !== "draft" &&
				[...Experiment.versions(context, each).values()].some(
					(version) => onLabs(version, labs).cases.size > 0,
				),
		);
	if (!source)
		return refused(
			context,
			`--checks-only reads samples, and no experiment has sent on the draft's cases yet: send them once (outside the experiment), or agree and draw the baseline`,
			[gbenchLine("lab", "--help")],
		);
	const [typedA = ORIGINAL, typedB = ORIGINAL] = args;
	const versionOf = (typed: string) => {
		const held = Experiment.versionTyped(context, source, typed);
		return held && onLabs(held, labs);
	};
	const a = versionOf(typedA);
	const b = versionOf(typedB);
	const missing = !a?.cases.size ? typedA : !b?.cases.size ? typedB : undefined;
	if (missing || !a || !b)
		return refused(
			context,
			`${missing} has no samples on the draft's cases in exp:${source.id}, the experiment that last sent on them`,
			[gbenchLine("show", `exp:${source.id}`)],
		);
	const read = repliesOf(
		context,
		source.id,
		textOf(flags.replies),
		inputText,
		draft.mandate.given?.replies,
	);
	if ("unread" in read) return refused(context, read.unread, [HELP]);
	const proposed = draft.rubricProposed;
	const rubric = proposed ?? draft.rubrics.at(-1);
	const n = draft.rubrics.length + (proposed ? 1 : 0);
	return {
		context,
		experiment: source,
		a,
		b,
		kind: a.key === b.key ? "selfCheck" : "full",
		most: flags.pairs === undefined ? PAIRS_A_CASE : Number(flags.pairs),
		isFresh: false,
		criteria: Experiment.criteria(rubric),
		scriptsRubric: {
			...(rubric?.checks ? { checks: rubric.checks } : {}),
			words: `rubric ${n} of exp:${draft.id} (draft)`,
			n,
			of: draft,
		},
		before: source.id,
		...read,
		said: [...(read.said ?? []), ...keptSaid(draft, flags)],
		sources: textOf(flags.sources) ?? draft.mandate.given?.sources,
	};
}

/**
 * How the judges read a reply: `--replies <reader>`, a file of the project's `readers/`, or `--replies <file>`, lines
 * naming samples. Given no `--replies`, the experiment's last reader goes on: a rule is given once, never again a compare.
 */
function repliesOf(
	context: LabContext,
	experiment: number,
	typed: string | undefined,
	inputText: string | undefined,
	kept?: string,
): Pick<Asked, "replies" | "said"> | { unread: string } {
	const folder = context.records.project.recordsFolder;
	if (!typed && kept && isReader(folder, kept))
		return {
			replies: { name: readerRule(folder, kept), text: "", reader: kept },
		};
	if (typed && isReader(folder, typed))
		return {
			replies: { name: readerRule(folder, typed), text: "", reader: typed },
		};
	if (typed && inputText === undefined)
		return {
			unread: `--replies ${typed}: no reader ${readerFileOf(folder, typed)}, and no file ${resolve(typed)}`,
		};
	if (typed)
		return {
			replies: {
				name: namedByText(typed, inputText ?? ""),
				text: inputText ?? "",
			},
		};
	// the last comparison's rule, never an older one: one set up with lines is read on as it was
	const last = context.records.comparisons
		.of(experiment)
		.findLast((each) => !each.setup.imported);
	const reader = readerOfRule(last?.setup.replies);
	if (!last || !reader || !isReader(folder, reader)) return {};
	return {
		replies: { name: readerRule(folder, reader), text: "", reader },
		said: [`replies read by reader ${reader}, as compare:${last.id}`],
	};
}

// ── a comparison started ─────────────────────────────────────────────────

function started(
	asked: Asked,
	ofBoth: readonly ComparisonRecord[],
): VerbAnswer {
	const { context, experiment, a, b, isFresh, replies } = asked;
	const { comparisons } = context.records;
	const spent = Experiment.spent(
		context,
		experiment,
		a.key,
		b.key,
		asked.replacing?.id,
	);
	const leftOut = new Map<string, string>();
	const read = replies?.reader
		? readByReader(asked, replies.reader, spent, leftOut)
		: replies && linesOf(replies.text, "--replies", leftOut);
	if (typeof read === "string") return refused(context, read, [HELP]);
	const byReader = read instanceof Map ? undefined : read;
	const texts: Map<string, string> | undefined =
		read instanceof Map ? read : byReader?.texts;
	if (byReader?.failed) asked.said = [...(asked.said ?? []), byReader.failed];
	const drawn = drawnPairs(context, {
		a,
		b,
		isSelfCheck: asked.kind === "selfCheck",
		most: asked.most,
		...(texts ? { texts, leftOut } : {}),
		out: isFresh ? spent : new Set(),
		last: spent,
	});
	const why = whyNot(asked, drawn);
	if (why) return refused(context, ...why);
	if (asked.checksOnly) {
		if (asked.sources) sourced(drawn, asked.sources);
		return checksOnlyAnswer(asked, drawn);
	}
	const isThin = asked.kind === "full" && isThinIn(drawn);
	const look = isThin && ofBoth.findLast((each) => each.setup.kind === "look");
	if (look && drawn.pairs.every((pair) => spent.has(addressOf(pair.a))))
		return refused(
			context,
			`most cases have one sample, and compare:${look.id}, a pilot, has read them: a verdict takes two fresh ones a case`,
			[
				...Experiment.draws(context, [b, a]).map(
					({ line }) => `${line} --missing`,
				),
				gbenchLine("compare", a.address),
			],
		);
	const kind = isThin ? "look" : asked.kind;
	if (isThin) drawn.pairs = groupsOf(drawn.pairs)[0] ?? [];
	if (asked.sources) {
		const lacking = sourced(drawn, asked.sources);
		if (lacking.length)
			return refused(
				context,
				`the versions share no message on ${lacking.join(", ")}, and ${asked.sources} has no ${lacking[0]}.txt: a judge would not know what the replies answer`,
				[HELP],
			);
	}
	const choseBy = (["a", "b"] as const).flatMap((side) => {
		const [keep] = Experiment.keeps(context, experiment, { a, b }[side].key);
		const n = keep?.comparison;
		if (n === undefined) return [];
		const chose = new Set(
			comparisons.pairsOf(n).flatMap((pair) => [pair.a, pair.b].map(addressOf)),
		);
		return drawn.pairs.some((pair) => chose.has(addressOf(pair[side])))
			? [{ side, n }]
			: [];
	})[0];
	keptFirst(asked);
	return judgedBy(asked, { a: a.key, b: b.key }, drawn.pairs, {
		kind,
		...(ofBoth.length && isFresh ? { fresh: true } : {}),
		...(choseBy ? { choseBy } : {}),
		...(isThin ? { isThin: true } : {}),
		casesShared: commonCases(a, b).length,
		...(ofBoth.length && isFresh ? { freshCases: drawn.cases } : {}),
		...(replies ? { replies: replies.name } : {}),
		...(asked.sources ? { sources: asked.sources } : {}),
		failed: drawn.failed,
		isShort: drawn.isShort,
		...(drawn.leftOut.why.length ? { leftOut: drawn.leftOut } : {}),
		messagesLeftOut: drawn.messagesLeftOut,
		facts: drawn.facts,
	});
}

/** Pairs given to judges under the rubric in force: the lot, their files, and the lines that start them. */
function judgedBy(
	{ context, experiment, criteria, out, replacing, said }: Asked,
	{ a, b }: Pick<ComparisonRecord, "a" | "b">,
	drawn: Drawn["pairs"],
	setup: Omit<ComparisonSetup, "files" | "criteria">,
): VerbAnswer {
	const { comparisons } = context.records;
	const judge = experiment.rubrics.at(-1)?.judge;
	const scripted = checkedPairs(
		context.records.project.recordsFolder,
		experiment.rubrics.at(-1)?.checks,
		drawn,
		setup.facts,
		setup.replies ? "replies" : "raw",
		selfCommand(),
	);
	const unsourced =
		scripted.ran.length > 0 && !hasSources(setup.facts) ? [NO_SOURCES] : [];
	// a rubric with no pairwise criterion asks no picking judge: no file of theirs is written (criterion-verdicts#D3)
	const isPicking = pickersCriteria(criteria).length > 0;
	const isAsked = (pair: (typeof scripted.pairs)[number]) => !settledPick(pair);
	const files = filesOf(
		scripted.pairs.filter((pair) => isPicking && isAsked(pair)),
		(pair) =>
			pair.a.text.length +
			pair.b.text.length +
			JSON.stringify(setup.facts[pair.case]).length,
	);
	// settled with no judge, its pick on every criterion; with no picking judge, the rest read by the single graders and scripts
	const settledOf = (pair: (typeof scripted.pairs)[number]) => {
		const settled = settledPick(pair);
		return settled
			? {
					criteria: Object.fromEntries(
						criteria.map(({ name }) => [name, settled]),
					),
				}
			: {};
	};
	const pairs: PairRecord[] = [
		...scripted.pairs
			.filter((pair) => !isPicking || !isAsked(pair))
			.map((pair) => ({ ...pair, ...settledOf(pair), first: "a" as const })),
		...files.flatMap((file, at) =>
			file.map((pair) => ({ ...pair, file: at + 1 })),
		),
	]
		.sort((one, other) => one.n - other.n)
		.map((pair, at) => ({ ...pair, n: at + 1, blindId: blindId() }));
	const setupOf = (made: number): ComparisonSetup => {
		const folder = out ?? judgesFolderOf(context.records.project, made);
		const singleGraders = singleGraderFilesOf(
			criteria,
			pairs,
			setup.facts,
			folder,
			setup.kind === "selfCheck",
		);
		return {
			...setup,
			criteria,
			rubric: Experiment.rubrics(experiment).length,
			...(scripted.ran.length ? { scripts: scripted.ran } : {}),
			...(judge ? { judge: judge.name, instructions: judge.text } : {}),
			files: files.map((_, at) => join(folder, `judge-${at + 1}.txt`)),
			...(singleGraders.length ? { single: singleGraders } : {}),
		};
	};
	let id: number;
	if (replacing) {
		// no answer a judge wrote is ever removed: a rebuild finds none, or is refused before it runs
		if (answerFilesOf(replacing.setup).some(hasAnswers))
			return refused(
				context,
				`compare:${replacing.id} has answers from its judges: it is read as it is, never drawn again`,
				[gbenchLine("show", `compare:${replacing.id}`)],
			);
		id = replacing.id;
		for (const path of replacing.setup.files)
			for (const each of [path, picksPathOf(path)])
				if (existsSync(each)) rmSync(each);
		for (const path of singleGraderPaths(replacing.setup))
			for (const each of [path, answersPathOf(path)])
				if (existsSync(each)) rmSync(each);
		comparisons.rebuild(id, pairs, setupOf(id));
	} else
		id = comparisons.add({ experiment: experiment.id, a, b }, pairs, setupOf);
	const record = comparisons.get(id) as ComparisonRecord;
	writeMissing(context, record, pairs);
	return withLines(
		files.length === 0 && !record.setup.single
			? readPicks(context, record, "")
			: judgesAnswer(
					context,
					record,
					[...record.setup.files, ...singleGraderPaths(record.setup)],
					EXIT.done,
				),
		[...(said ?? []), ...unsourced, ...scripted.failed],
	);
}

/** `--again`: the same answers by the rubric that holds now; nothing is sent. One judged by it already is its answer. */
function judgedAgain(
	asked: Asked,
	last: ComparisonRecord | undefined,
): VerbAnswer {
	const { context, experiment, a } = asked;
	if (!last)
		return refused(context, "no comparison of these two to judge again", [
			gbenchLine("compare", a.address),
		]);
	if ((last.setup.rubric ?? 1) === Experiment.rubrics(experiment).length)
		return comparisonAnswer(context, last);
	const drawn = context.records.comparisons
		.pairsOf(last.id)
		.map(({ n, case: of, a, b }) => ({ n, case: of, a, b }));
	// what the answers are, not what was made of them
	const setup = Object.fromEntries(
		Object.entries(last.setup).filter(([key]) => ANSWERS_OWN.has(key)),
	) as unknown as Parameters<typeof judgedBy>[3];
	return judgedBy(asked, last, drawn as Drawn["pairs"], {
		...setup,
		again: last.id,
	});
}
const ANSWERS_OWN: ReadonlySet<string> = new Set<keyof ComparisonSetup>([
	...([
		"kind",
		"isThin",
		"casesShared",
		"choseBy",
		"replies",
		"sources",
	] as const),
	...(["failed", "isShort", "leftOut", "messagesLeftOut", "facts"] as const),
	"freshCases",
	"translations",
]);

/**
 * What `--again` takes when it names nothing: the last whole comparison judged under an older rubric whose version has no
 * decision under the rubric in force, none of the two still with its judges; else the refusal that lists the comparisons,
 * each with its rubric, whether it is with its judges, and its decision.
 */
function undecided(context: LabContext): string[] | VerbAnswer {
	const experiment = context.records.experiments.current();
	if (!experiment) return [];
	const versions = Experiment.versions(context, experiment);
	const rubrics = Experiment.rubrics(experiment);
	const inForce = rubrics.length;
	const since = rubrics.at(-1)?.at ?? "";
	const compared = context.records.comparisons
		.of(experiment.id)
		.filter((each) => each.setup.kind !== "selfCheck" && !each.setup.imported);
	const decisions = comparisonsIn(context, experiment).decisions;
	// a decision taken since the rubric in force holds: its version is not judged again by itself
	const decidedNow = new Set(
		decisions.filter(({ at }) => at >= since).map(({ version }) => version),
	);
	const lastKind = (key: string) =>
		decisions.findLast(({ version }) => version === key)?.kind;
	const rubricOf = ({ setup }: ComparisonRecord) => setup.rubric ?? 1;
	const addressesOf = ({ a, b }: ComparisonRecord) =>
		[a, b].map((key) => versions.get(key)?.address ?? key);
	// two whose comparison under an older rubric is still with its judges are finished first, never taken here; one
	// that --again began under the rubric in force is what the same line reads on
	const isOpen = ({ a, b }: ComparisonRecord) =>
		compared.some(
			(each) => !each.ended && rubricOf(each) < inForce && isOfBoth(each, a, b),
		);
	const last = compared.findLast(
		(each) =>
			each.ended &&
			each.setup.kind === "full" &&
			rubricOf(each) < inForce &&
			!decidedNow.has(each.a) &&
			!isOpen(each),
	);
	if (last) return addressesOf(last);
	return refused(
		context,
		[
			`--again alone takes the last whole comparison judged under an older rubric whose version has no decision under rubric ${inForce}: none; name the two`,
			...compared.slice(-8).map((each) => {
				const [a, b] = addressesOf(each);
				const kind = lastKind(each.a);
				return `  compare:${each.id}  ${a} vs ${b}  ${each.setup.kind === "look" ? "pilot" : "whole"}  rubric ${rubricOf(each)}${each.ended ? "" : "  still with its judges: finish it first"}${kind ? `  ${a} ${kind === "keep" ? "kept" : kind === "drop" ? "dropped" : "continue"}` : ""}`;
			}),
		].join("\n"),
		[gbenchLine("compare", "<version>", "<other>", "--again")],
	);
}

/** Most cases have one pair: what no verdict can be made of. */
const isThinIn = ({ pairs }: Drawn): boolean => {
	const perCase = [...Map.groupBy(pairs, (pair) => pair.case).values()];
	return (
		perCase.filter((held) => held.length < ANSWERS_LEAST).length * 2 >=
		perCase.length
	);
};

const blindId = () => `p-${randomBytes(4).toString("hex")}`;

/** A reader on every sample the comparison would draw, raw: each the text the judges read, or left out with its why. */
function readByReader(
	asked: Asked,
	reader: string,
	spent: ReadonlySet<string>,
	leftOut: Map<string, string>,
): { texts: Map<string, string>; failed?: string } {
	const { context, a, b, isFresh } = asked;
	const raw = drawnPairs(context, {
		a,
		b,
		isSelfCheck: asked.kind === "selfCheck",
		most: asked.most,
		out: isFresh ? spent : new Set(),
		last: spent,
	});
	const samples = new Map<string, { reply: string; case: string }>();
	for (const pair of raw.pairs)
		for (const side of [pair.a, pair.b])
			samples.set(addressOf(side), { reply: side.text, case: pair.case });
	const addresses = [...samples.keys()];
	const ran = runReader(
		context.records.project.recordsFolder,
		reader,
		[...samples.values()],
		selfCommand(),
	);
	const texts = new Map<string, string>();
	ran.texts.forEach((text, at) => {
		const address = addresses[at] as string;
		if (typeof text === "string") texts.set(address, text);
		else {
			texts.set(address, "");
			leftOut.set(address, oneLine(text.leftOut).slice(0, 80));
		}
	});
	return { texts, ...(ran.failed ? { failed: ran.failed } : {}) };
}

/** `--replies`, one JSON line a reply, those left out put in `leftOut`; or what is wrong with it. */
function linesOf(
	text: string,
	flag: string,
	leftOut?: Map<string, string>,
): Map<string, string> | string {
	const lines = text.split("\n").filter((line) => line.trim());
	const held = new Map<string, string>();
	for (const [at, line] of lines.entries()) {
		let said: { reply?: unknown; text?: unknown; leftOut?: unknown } = {};
		try {
			said = JSON.parse(line) as typeof said;
		} catch {}
		const why = said.text === undefined && leftOut ? said.leftOut : undefined;
		const text = why ? "" : said.text;
		if (typeof said.reply !== "string" || typeof text !== "string")
			return `${flag} line ${at + 1} is no {"reply":"v:<variant>/t:<n>","text":"…"}`;
		if (why) leftOut?.set(said.reply, oneLine(String(why)).slice(0, 80));
		held.set(said.reply, text);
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
			.filter((each) => each.key !== a.key && commonCases(a, each).length)
			.sort((x, y) => commonCases(a, y).length - commonCases(a, x).length);
		const most = firstOf(
			sharing.map((each) => `${each.address} (${commonCases(a, each).length})`),
		).join(", ");
		const why = a.key.startsWith("why:") ? a.name : "<words>";
		const bring = ["lab", "--from-request", "<folder>", "--tag", "<tag>"];
		const human = ["decide", a.address, "keep", "<reason>"];
		return [
			`${a.label} and ${b.label} share no case; ${most ? `${a.address} shares most with ${most}` : "no other version shares one with it"}. To compare these two, bring the requests of ${a.address} into the labs of ${b.label}, or the human decides`,
			[
				...(sharing[0]
					? [gbenchLine("compare", a.address, sharing[0].address)]
					: []),
				gbenchLine(...bring, "--why", why),
				gbenchLine(...human, "--agreed", "<their words>"),
			],
		];
	}
	if (drawn.pairs.length === 0)
		return [
			drawn.leftOut.why.length
				? "--replies leaves out every pair: nothing is left to judge"
				: isFresh
					? "no fresh sample is left: a comparison of these two, or one a keep stands on, has read them all; draw them first"
					: "no case has a sample of both: draw them first",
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

// ── drawn again, carried over ────────────────────────────────────────────

/** What the line gives otherwise than the open comparison was set up with: its replies' rule, its sources. */
function changedOf(asked: Asked, open: ComparisonRecord): string[] {
	const sourcedBefore =
		open.setup.sources ??
		(Object.values(open.setup.facts).some((each) => each.source)
			? "sources"
			: undefined);
	return [
		...(asked.replies && asked.replies.name !== open.setup.replies
			? [`replies by ${asked.replies.name}`]
			: []),
		...(asked.sources && asked.sources !== sourcedBefore
			? [`sources from ${asked.sources}`]
			: []),
	];
}

const isRedrawn = (asked: Asked, open: ComparisonRecord) =>
	changedOf(asked, open).length > 0;

/** No pair of it has a judge's pick, recorded or written beside its file. */
function isUnpicked(context: LabContext, open: ComparisonRecord): boolean {
	const pairs = context.records.comparisons.pairsOf(open.id);
	const written = answerFilesOf(open.setup).some(hasAnswers);
	return (
		!written &&
		pairs.every((pair) => pair.file === undefined || !isJudged(pair))
	);
}

/**
 * `--fresh` given no `--replies` or `--sources` where the last comparison of the two had them: sources are read again from
 * their folder; replies cannot be, their lines name samples, so the line is refused.
 */
function carriedOver(
	asked: Asked,
	ofBoth: readonly ComparisonRecord[],
): Asked | VerbAnswer {
	const last = ofBoth.findLast((each) => each.setup.kind !== "selfCheck");
	if (!last) return asked;
	const { context, a, b } = asked;
	if (!asked.replies && last.setup.replies)
		return refused(
			context,
			`compare:${last.id} read the replies by ${last.setup.replies}, lines naming samples: give --replies again, its lines covering the fresh samples too; or put a reader in ${readerFileOf(context.records.project.recordsFolder, "<name>")} (export default ({ reply, case }) => text, or { leftOut: why }) and give --replies <name> once: later compares read it themselves`,
			[
				gbenchLine(
					"compare",
					a.address,
					b.address,
					"--fresh",
					"--replies",
					"<file>",
					...(asked.sources || last.setup.sources
						? ["--sources", asked.sources ?? last.setup.sources ?? ""]
						: []),
				),
			],
		);
	if (asked.sources) return asked;
	if (last.setup.sources)
		return {
			...asked,
			sources: last.setup.sources,
			said: [
				...(asked.said ?? []),
				`sources from ${last.setup.sources}, as compare:${last.id}`,
			],
		};
	if (Object.values(last.setup.facts).some((each) => each.source))
		return refused(
			context,
			`compare:${last.id} was given --sources: give them again, or the judges read less than it did`,
			[
				gbenchLine(
					"compare",
					a.address,
					b.address,
					"--fresh",
					"--sources",
					"<folder>",
				),
			],
		);
	return asked;
}

/** The answer, lines said first. */
const withLines = (answer: VerbAnswer, lines: readonly string[]): VerbAnswer =>
	lines.length
		? { ...answer, text: [...lines, answer.text].join("\n") }
		: answer;

// ── the judges ───────────────────────────────────────────────────────────

/** Each judge's file that is not there, written; a comparison's files can always be had again. */
function writeMissing(
	_context: LabContext,
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
): void {
	for (const [at, path] of record.setup.files.entries())
		if (!existsSync(path))
			writeJudgeFile(
				path,
				judgeFileOf(
					record.setup,
					pairs.filter((pair) => pair.file === at + 1),
					picksPathOf(path),
				),
			);
	for (const { criterion, files } of record.setup.single ?? []) {
		const held = record.setup.criteria.find((each) => each.name === criterion);
		for (const path of files)
			if (held && !existsSync(path))
				writeJudgeFile(
					path,
					singleGraderFileAgain(held, path, pairs, record.setup.facts, files),
				);
	}
}

/** The criteria these dedicated judges' files grade, named once each. */
const singleGraderNames = (
	setup: ComparisonSetup,
	files: readonly string[],
): string =>
	(setup.single ?? [])
		.filter((each) => each.files.some((path) => files.includes(path)))
		.map((each) => each.criterion)
		.join(", ");

/** Every dedicated judge's file of a comparison, in order. */
const singleGraderPaths = (setup: Pick<ComparisonSetup, "single">): string[] =>
	(setup.single ?? []).flatMap(({ files }) => files);

function singleGradersOut(setup: ComparisonSetup): string[] {
	return (setup.single ?? []).flatMap(({ criterion, files }) => {
		const held = setup.criteria.find((each) => each.name === criterion);
		return held ? files.filter((path) => !singleAnswered(held, path)) : [];
	});
}

/** What to do with the files, short: a look is asked for often. */
function judgesAnswer(
	context: LabContext,
	record: ComparisonRecord,
	files: readonly string[],
	exit: typeof EXIT.done | typeof EXIT.stillRunning,
	status?: readonly JudgeFileStatus[],
): VerbAnswer {
	const isLook = record.setup.kind === "look";
	const owned = new Set(singleGraderPaths(record.setup));
	const singleGradersOut = files.filter((path) => owned.has(path));
	const pickers = files.filter((path) => !owned.has(path));
	const at = new Set(
		pickers.map((path) => record.setup.files.indexOf(path) + 1),
	);
	const pairs = context.records.comparisons
		.pairsOf(record.id)
		.filter((pair) => pair.file !== undefined && at.has(pair.file)).length;
	// the judge kept on has met the reference: enough for a look, never for a comparison
	const who = isLook
		? [
				"hand this to your judge, or start one (graph-bench:judge, or where that does not exist any fresh agent), in the background, told:",
			]
		: [
				`judges: ${files.length === 1 ? "1 fresh agent" : `${files.length} fresh agents`} (type graph-bench:judge if you have it)${files.length === 1 ? "" : ", one per file, all at once"}`,
				...(pickers.length > 1
					? [
							`${pickers.length} judges: ${plural(pairs, "pair")}, at most ${PAIRS_MOST} a judge`,
						]
					: []),
				...(singleGradersOut.length
					? [
							`${plural(singleGradersOut.length, "single grader")}: ${singleGraderNames(record.setup, singleGradersOut)}, each reply alone`,
						]
					: []),
				"not: the judge kept on for pilots",
				"each told:",
			];
	return {
		...comparisonAnswer(context, record),
		text: [
			`compare:${record.id}  ${isLook ? "pilot, " : ""}${exit === EXIT.done ? "to judge" : "unjudged"}`,
			...(status ? judgesInLines(status) : []),
			...who,
			...files.map(
				(path) => `  Read ${path}, whole, and do exactly what it says.`,
			),
			"a judge that may not write answers with its lines: hand them over with --picks -",
			isLook
				? "the line below reads this pilot, once its judge is done"
				: "the line below reads this same comparison, once its judges are done",
		].join("\n"),
		next: [readingLineOf(context, record)],
		exit,
	};
}

/**
 * Judges still out, after they were started: how many are in, each failed file with how to run its judge again, and the
 * line that reads the verdict once all are in. The files are not listed again: their judges were started once.
 */
function judgesOut(
	context: LabContext,
	record: ComparisonRecord,
	status: readonly JudgeFileStatus[],
): VerbAnswer {
	const failed = status.filter((each) => each.state === "failed");
	return {
		...comparisonAnswer(context, record),
		text: [
			`compare:${record.id}  judges still out`,
			...judgesInLines(status),
			...failed.map(
				(each) => `  Read ${each.path}, whole, and do exactly what it says.`,
			),
			"picks are recorded as each judge's file comes in; the line below reads the verdict once all are in",
		].join("\n"),
		next: [readingLineOf(context, record)],
		exit: EXIT.stillRunning,
	};
}

/**
 * The judges' picks read, from beside their files and from `--picks`. Judges still out: exit 3, their files named. All
 * answered and a pick missing or broken: those pairs go once to a fresh judge. Then what has no pick is left out.
 */
function readPicks(
	context: LabContext,
	record: ComparisonRecord,
	given: string,
	live = false,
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
	const pairs = withSingleGrades(
		setup.criteria,
		setup.single,
		held.map((pair) => picked.get(pair.n) ?? pair),
	);
	// a pick is owed only on a pair in a picking judge's file: none where the rubric has no pairwise criterion
	const open = pairs.filter(
		(pair) => pair.file !== undefined && !isJudged(pair),
	);
	const status = judgeFilesStatus(record, held);
	// read as it comes in: a file is done when whole, or failed once quiet; one still writing is waited for. Asked by
	// the agent, once its judges said they are done: a file with any answer is done, what it misses goes to a fresh judge
	const answered = filesAnswered(record, pairs);
	const out = live
		? status
				.filter((each) => each.state === "out" || each.state === "writing")
				.map((each) => each.path)
		: [
				...setup.files.filter((_, at) => !answered[at]),
				...singleGradersOut(setup),
			];
	if (out.length) {
		comparisons.pick(
			id,
			[...picked.values()],
			picked.size
				? { setup: { ...setup, lastPickAt: context.clock().toISOString() } }
				: {},
		);
		const now = comparisons.get(id) as ComparisonRecord;
		writeMissing(context, now, pairs);
		return live
			? judgesOut(context, now, status)
			: judgesAnswer(context, now, out, EXIT.stillRunning, status);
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
	const { targets, trust } = evidenceReadingOf(context, record);
	const numbers = numbersIn(record, pairs, targets, trust);
	const retest =
		setup.kind === "selfCheck"
			? retestAgreement(setup.criteria, setup.single)
			: [];
	const verdict =
		numbers && setup.kind === "selfCheck"
			? numbers.caveat
				? {
						state: "unmeasured" as const,
						why: `not measured: ${numbers.caveat}`,
					}
				: Experiment.selfCheckVerdict(numbers, retest)
			: undefined;
	comparisons.pick(id, setup.single ? pairs : [...picked.values()], {
		isEnded: true,
		...(numbers
			? {
					setup: {
						...setup,
						found: foundOnTargets(setup.kind, numbers, targets),
						evidence: numbers.evidence,
						evidenceLine: numbers.evidenceLine,
						...(numbers.caveat ? { isVoid: true } : {}),
						...(retest.length ? { retest } : {}),
						...(verdict
							? { selfCheck: verdict.state, selfCheckWhy: verdict.why }
							: {}),
					},
				}
			: {}),
	});
	return {
		...comparisonAnswer(context, comparisons.get(id) as ComparisonRecord),
		acted: true,
	};
}

// ── the scripts alone ────────────────────────────────────────────────────

const EXAMPLES_MOST = 3;

/** Said where scripts run on no case's `--sources`: a script reading them answers nothing, or wrongly. */
const NO_SOURCES =
	"no sources: scripts see none; give --sources <folder> once, the experiment keeps it";

const hasSources = (facts: Record<string, { source?: string }>): boolean =>
	Object.values(facts).some((each) => Boolean(each?.source));

/**
 * A guardrail in the dry run, for the version tried (the first side): `guardrail held`, or `guardrail breached (worse on 4 of 10 cases)`;
 * nothing read on both sides of a case, `guardrail not checked`.
 */
const guardrailOf = (step: CheckStep): "held" | "breached" | "not checked" =>
	!step.byCase?.of ? "not checked" : step.worse === "a" ? "breached" : "held";

function guardrailState(
	step: CheckStep,
	label: Record<"a" | "b", string>,
): string {
	const { of = 0, aLower = 0 } = step.byCase ?? {};
	const state = guardrailOf(step);
	return state === "breached"
		? `breached (${label.a} worse on ${aLower} of ${of} cases)`
		: state;
}

/** The figures alone, kept on the rubric's experiment as its last dry run: the start page shows them on the cards. */
function keepDryRun(
	asked: Asked,
	ran: {
		ran: { name: string; script: string; guardrail?: boolean };
		step: CheckStep;
	}[],
): void {
	const rubric = asked.scriptsRubric;
	if (!rubric) return;
	const owner = rubric.of;
	const dryRun: DryRun = {
		at: new Date().toISOString(),
		rubric: rubric.n,
		// short names for the cards: v7, original
		a: asked.a.address,
		b: asked.b.address,
		checks: ran.map(({ ran, step }) => ({
			name: ran.name,
			script: ran.script,
			...(ran.guardrail ? { isGuardrail: true as const } : {}),
			a: { count: step.a.count, of: step.a.of },
			b: { count: step.b.count, of: step.b.of },
			...(ran.guardrail ? { guardrail: guardrailOf(step) } : {}),
		})),
	};
	// read again: the same run may have kept a reader or sources on it a moment ago
	const now = asked.context.records.experiments.get(owner.id) ?? owner;
	asked.context.records.experiments.update(owner.id, {
		mandate: { ...now.mandate, dryRun },
	});
}

/** The rubric's scripts on the samples a comparison would read: each side's pass rate, then failing examples. */
function checksOnlyAnswer(asked: Asked, drawn: Drawn): VerbAnswer {
	const { context, a, b } = asked;
	const checks = asked.scriptsRubric?.checks;
	const scripts = scriptsOf(checks);
	if (!scripts.length)
		return refused(
			context,
			`${asked.scriptsRubric?.words ?? "the rubric"} names no script the bench runs: give a check a script`,
			[gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>")],
		);
	const reads = asked.replies ? "replies" : "raw";
	const scripted = checkedPairs(
		context.records.project.recordsFolder,
		checks,
		drawn.pairs,
		drawn.facts,
		reads,
		selfCommand(),
	);
	// short names: a version's words once in the head, never on every line
	const label = { a: a.address, b: b.address };
	const lines = scripted.ran.flatMap((ran) => {
		const step = checkStepOf(scripted.pairs, ran);
		const failing = (["a", "b"] as const).flatMap((side) =>
			scripted.pairs
				.flatMap((pair) => {
					const mark = pair.checks?.[side][ran.name];
					return mark && !mark.pass
						? [
								`    ${label[side]} ${addressOf(pair[side])} (${pair.case}): ${mark.why ?? "failed"}`,
							]
						: [];
				})
				.slice(0, EXAMPLES_MOST),
		);
		// a plain check states its counts; only a guardrail is read as holding or broken
		const tail = ran.guardrail
			? `  guardrail ${guardrailState(step, label)}`
			: "";
		return [
			`${checkWords(step, label)}  (${ran.script}, ${ran.hash}${ran.guardrail ? ", guardrail" : ""})${tail}`,
			...failing,
		];
	});
	keepDryRun(
		asked,
		scripted.ran.map((ran) => ({
			ran,
			step: checkStepOf(scripted.pairs, ran),
		})),
	);
	return answerOf(
		context,
		"compare",
		[
			...(asked.said ?? []),
			...(asked.before === undefined
				? []
				: [
						`on samples from before this experiment: ${plural(scripted.pairs.length, "sample")} per side, the versions of exp:${asked.before}`,
					]),
			...(hasSources(drawn.facts) ? [] : [NO_SOURCES]),
			`scripts only, ${asked.scriptsRubric?.words ?? "the rubric in force"}, on ${plural(scripted.pairs.length, "pair")} of ${plural(new Set(scripted.pairs.map((pair) => pair.case)).size, "case")}, the reply ${reads === "replies" ? "as --replies gives it" : "as the model wrote it"}; no judge, nothing recorded but these figures, as the last dry run`,
			`${a.label} against ${b.label}`,
			...lines,
			...scripted.failed,
		].join("\n"),
		// in a draft, no comparison until the yes: what is missing from it comes next
		[
			...(asked.before === undefined
				? [gbenchLine("compare", a.address, b.address)]
				: ["gbench show '@draft'", OK_LINE]),
		],
		EXIT.done,
		{ checks: scripted.ran.map((ran) => checkStepOf(scripted.pairs, ran)) },
	);
}

/**
 * The instance's watch on the judges (one tick): for each open comparison of the running experiment whose judge files
 * changed state, their picks are recorded at once, and once every file is in the verdict is read, as `compare` reads it.
 * The agent only starts the judges; `compare` stays the one read of the verdict. Returns the comparisons it read.
 */
export function readJudgesNow(
	context: LabContext,
	seen: Map<number, string>,
): number[] {
	const experiment = context.records.experiments.current();
	if (!experiment) return [];
	const read: number[] = [];
	for (const record of context.records.comparisons.of(experiment.id)) {
		if (record.ended || record.setup.imported) continue;
		const status = judgeFilesStatus(
			record,
			context.records.comparisons.pairsOf(record.id),
		);
		const key = status.map((each) => each.state).join(",");
		if (seen.get(record.id) === key) continue;
		seen.set(record.id, key);
		// only a file that came in is news: one still writing is read at its end
		if (!status.some((each) => each.state === "in")) continue;
		readPicks(context, record, "", true);
		read.push(record.id);
	}
	return read;
}

/** Every file a judge of it writes its answers to: picks beside picking files, answers beside single graders' files. */
const answerFilesOf = (
	setup: Pick<ComparisonSetup, "files" | "single">,
): string[] => [
	...setup.files.map(picksPathOf),
	...singleGraderPaths(setup).map(answersPathOf),
];

const hasAnswers = (path: string): boolean =>
	existsSync(path) && readFileSync(path, "utf8").trim() !== "";
