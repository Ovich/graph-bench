import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { CONVERSATIONS_LEAST, Compare } from "../compare";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
	VersionRecord,
} from "../records";
import { FIX_AT_LOAD, VersionServerEnded } from "../versions";
import {
	CASES_FORM,
	casesPicked,
	casesPinned,
	casesThere,
	casesTyped,
} from "./cases-picked";
import { originalIn, referenceOf, triedText } from "./experiment-state";
import { shortList } from "./plan";
import { REPLAYS } from "./replays";
import { crashedText, replaysText } from "./replays-text";
import { judgesLines, judgingAgentBeside, unreadTexts } from "./scored";
import { caseLines } from "./show-case";
import { Stopped } from "./stopped";
import {
	besideIt,
	type CasesAsked,
	experimentToTry,
	headOf,
	joined,
	judgedNow,
	readNow,
	type VersionAsked,
	versionJudged,
	versionOf,
	versionReplayed,
	withBeside,
} from "./trying";
import {
	nextOfVerdict,
	pageOf,
	sharedLineOf,
	type VersionVerdict,
	verdictLines,
	verdictOf,
} from "./verdict";
import { casesAskedOf, wantedOf } from "./waves";
import { LineLeft, Work } from "./work";
import { lackingOf, type Ways, working } from "./working";

export const tryVerbOf =
	(ways: Ways = {}) =>
	async (
		context: VerbContext<Records>,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [path] = request.args;
		const typed = request.typed ?? path;
		const { flags } = request;
		if (!typed)
			return refused(
				context,
				"try",
				"try takes the folder a version is committed in, or a version by its name",
				["gbench try --help"],
			);
		const only = typeof flags.only === "string" ? flags.only : undefined;
		const replays =
			flags.replays === undefined ? undefined : Number(flags.replays);
		if (replays !== undefined && !(Number.isInteger(replays) && replays > 0))
			return refused(
				context,
				"try",
				"--replays: a whole number a case, in all, 1 or more",
				[gbenchLine("try", typed)],
			);
		const cases =
			typeof flags.cases === "string" ? casesTyped(flags.cases) : undefined;
		if (flags.cases !== undefined && cases === undefined)
			return refused(context, "try", CASES_FORM, [gbenchLine("try", typed)]);
		const against =
			typeof flags.against === "string" ? flags.against : undefined;
		if (flags.until !== undefined && flags.until !== "replays")
			return refused(context, "try", "--until takes replays", [
				gbenchLine("try", typed, "--until", "replays"),
			]);
		const lineOf = (version: string) =>
			gbenchLine(
				"try",
				version,
				...(only ? ["--only", only] : []),
				...(cases === undefined ? [] : ["--cases", String(cases)]),
				...(against ? ["--against", against] : []),
				...(flags.until ? ["--until", "replays"] : []),
				...(replays ? ["--replays", String(replays)] : []),
			);
		const line = lineOf(typed);
		const { key, version } = readNow(
			context.records,
			typed,
			resolve(context.folder, path ?? typed),
		);
		return working(
			context,
			"try",
			line,
			() =>
				tried(context, ways, {
					version,
					lineOf,
					isReplaysOnly: flags.until !== undefined,
					...(only ? { only } : {}),
					...(cases === undefined ? {} : { cases }),
					...(against ? { against } : {}),
					...(replays ? { replays } : {}),
				}),
			{ key, wait: flags.wait },
		);
	};

/**
 * Said before anything is paid for, never refused: these conversations can read no better, or not any more. Only where
 * judges are asked: a verdict given stands, at the bar it was read at.
 */
function tellTooFew(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
): void {
	const { records } = context;
	const of = { a: referenceOf(records, experiment, name), b: name };
	const asked = judgedNow(records, experiment);
	const { conversations, ...now } = Compare.evidenceFor({ records }, asked, of);
	const standing = lackingOf(records, experiment, [name])
		? undefined
		: Compare.standing({ records }, asked, of);
	if (standing && !Compare.waitingFiles(records, standing).length) return;
	const bar = standing?.setup ?? now;
	if (!conversations || conversations >= bar.least) return;
	const there = `  ${plural(conversations, "conversation")} can't read it as better`;
	const why = [
		...(asked.isConfirmable ? [] : [`after ${triedText(bar)}`]),
		...(bar.judging ? [`judged ${bar.judging} times on these outputs`] : []),
	].join(", ");
	context.say?.(
		conversations < CONVERSATIONS_LEAST
			? `${there}, nor as worse: that takes ${CONVERSATIONS_LEAST}. Its outputs, and what its checks pass, can still be read`
			: `${there} any more: ${why}${bar.judging ? "," : ""} that takes ${bar.least}. A worse can still be told`,
	);
}

interface TryAsked extends CasesAsked {
	version: () => VersionAsked;
	/** The same line, the version by its name. */
	lineOf: (version: string) => string;
	only?: string;
	isReplaysOnly: boolean;
}

async function tried(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const running = await experimentToTry(context);
	const typed = asked.version();
	const version = versionOf(context, typed, (twin) =>
		gbenchLine(
			"try",
			twin,
			"--replays",
			String(
				Math.max(...wantedOf(running.setup, twin).values(), REPLAYS) + REPLAYS,
			),
		),
	);
	const { name } = version;
	Work.pickedUpBy(asked.lineOf(name));
	const only = asked.only
		? casesPicked(casesThere(context, running), [asked.only])[0]
		: undefined;
	if (only) casesPinned(context, running, [only]);
	const against = referenceAsked(records, running, name, asked.against);
	const { cases, replays } = asked;
	const experiment = joined(context, running, name, {
		isLook: only !== undefined,
		...(cases === undefined ? {} : { cases }),
		...(replays ? { replays } : {}),
		...(against ? { against } : {}),
	});
	const beside = besideIt(version, typed);
	for (const each of [...beside, headOf(version)]) context.say?.(each);
	// T116c: the judging agent's line, once, wherever this line judges
	if (!only && !asked.isReplaysOnly) context.say?.(judgingAgentBeside());
	if (!only) tellTooFew(context, experiment, name);
	return withBeside(
		beside,
		await measured(context, ways, asked, version, {
			experiment,
			before: running.setup,
			...(only ? { only } : {}),
		}),
	);
}

/** The version `--against` names, one with replays in the experiment; none for the original. */
function referenceAsked(
	records: Records,
	experiment: ExperimentRecord,
	name: string,
	against: string | undefined,
): string | undefined {
	const original = originalIn(records, experiment);
	if (!against || against === original) return undefined;
	const others = experiment.setup.versions.filter((each) => each !== name);
	if (others.includes(against)) return against;
	throw new Stopped(
		`--against ${against}: it is judged against one of ${others.join(", ")}`,
		[gbenchLine("try", name)],
	);
}

/**
 * What gives the experiment what it was asked before, when nothing new is held: a line refused before any replay (over the
 * budget, its code failing at load) changes nothing.
 */
function undoneIfNoneHeld(
	records: Records,
	n: number,
	{ cases, asked }: ExperimentSetup,
): () => void {
	const heldBefore = records.experiments.held(n).length;
	return () => {
		if (records.experiments.held(n).length > heldBefore) return;
		const now = records.experiments.get(n) as ExperimentRecord;
		const { asked: _, ...rest } = now.setup;
		records.experiments.setup(n, {
			...rest,
			cases,
			...(asked ? { asked } : {}),
		});
	};
}

/** The cases this line sends to: those it says, each to what is asked of it by now; with none said, all it was asked. */
function casesOfLine(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
	cases: CasesAsked["cases"],
): string[] {
	const all = casesAskedOf(experiment.setup, name);
	if (cases === undefined) return all;
	const its = new Set(casesPicked(casesThere(context, experiment), cases));
	return all.filter((each) => its.has(each));
}

/** The version replayed and judged: its verdict, or its replays alone. */
async function measured(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
	version: VersionRecord,
	{
		experiment: joinedNow,
		before,
		only,
	}: {
		experiment: ExperimentRecord;
		/** As it was before this line. */
		before: ExperimentSetup;
		only?: string;
	},
): Promise<VerbAnswer> {
	const { records } = context;
	const { n, setup } = joinedNow;
	const { name } = version;
	const line = asked.lineOf(name);
	const wanted = wantedOf(setup, name);
	const undoIfNoneHeld = only
		? undefined
		: undoneIfNoneHeld(records, n, before);
	const checkedBefore = new Set(judgedWholeIn(records, n));
	const done = await versionReplayed(context, ways, version, {
		experiment: joinedNow,
		againLine: line,
		...(only
			? { cases: [only], replaysOf: () => asked.replays ?? 1 }
			: {
					cases: casesOfLine(context, joinedNow, name, asked.cases),
					replaysOf: (_: string, each: string) => wanted.get(each) ?? 0,
				}),
	}).catch((error: unknown) => {
		// a line left keeps what it asked, for whoever picks it up
		if (!(error instanceof LineLeft)) undoIfNoneHeld?.();
		// V7-4: its code failed at load; fixed, it is another commit: tried again from the folder it was committed in
		if (error instanceof VersionServerEnded)
			throw new Stopped(
				error.message,
				[FIX_AT_LOAD, asked.lineOf(pathFromCaller(context, version.worktree))],
				EXIT.failed,
			);
		throw error;
	});
	const experiment = records.experiments.get(n) as ExperimentRecord;
	const spent = `  ${replaysText(done)}${crashedText(done.crashed)}`;
	if (only)
		return answerOf(
			context,
			"try",
			[
				headOf(version),
				spent,
				...caseLines(records, experiment, name, only),
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ version: name },
		);
	if (asked.isReplaysOnly)
		return answerOf(
			context,
			"try",
			[
				headOf(version),
				spent,
				`  no judge was asked: read them with gbench show ${name}/<case>; the cases: ${shortList([...wanted.keys()])}`,
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ version: name },
		);
	const of = { a: referenceOf(records, experiment, name), b: name };
	if (!Compare.casesOf(judgedNow(records, experiment), of).length)
		return answerOf(
			context,
			"try",
			[
				headOf(version),
				spent,
				`  nothing to judge: ${of.a} ran on none of its ${plural(wanted.size, "case")}`,
			].join("\n"),
			[sharedLineOf(experiment, name, of.a)],
			EXIT.done,
			{ version: name },
		);
	if (done.sent)
		context.say?.(`${spent.trim()}; its outputs wait for the judging agent`);
	const [selfCheck] = (
		await versionJudged(context, ways, experiment, name, line)
	).filter(({ setup: { a, b } }) => a === b);
	const verdict = verdictOf(records, experiment, name) as VersionVerdict;
	const next = nextOfVerdict(context, verdict);
	const judgedOn = records.comparisons.get(
		verdict.comparison,
	) as ComparisonRecord;
	return {
		...answerOf(
			context,
			"try",
			[
				...verdictLines(records, verdict),
				...(selfCheck && !checkedBefore.has(selfCheck.n)
					? [
							...unreadTexts(selfCheck).map((each) => `  ${each}`),
							...judgesLines(records, selfCheck.n),
						]
					: []),
				...(next.how ? [`  ${next.how}`] : []),
			].join("\n"),
			[next.line],
			EXIT.done,
			{ verdict },
		),
		...pageOf(context, judgedOn),
	};
}

/** The experiment's comparisons every judge has answered. */
const judgedWholeIn = (records: Records, n: number): number[] =>
	records.comparisons
		.of(n)
		.filter((each) => !Compare.waitingFiles(records, each).length)
		.map((each) => each.n);
