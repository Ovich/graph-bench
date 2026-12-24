import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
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
import { VersionServerEnded } from "../versions";
import { casesChecked } from "./cases-checked";
import {
	CASES_FORM,
	casesPicked,
	casesThere,
	casesTyped,
} from "./cases-picked";
import { originalIn, referenceOf } from "./experiment-state";
import {
	firstCaseLine,
	isForJudges,
	originalLines,
	unjudgedLines,
} from "./original-alone";
import { REPLAYS } from "./replays";
import { crashedText, replaysText } from "./replays-text";
import { judgesLines, judgingAgentBeside, unreadTexts } from "./scored";
import { caseLines } from "./show-case";
import { Stopped, VersionStopped } from "./stopped";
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
import { casesAskedOf, pickedOf, wantedOf } from "./waves";
import { LineLeft, Work } from "./work";
import { type Ways, working } from "./working";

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
		const lineOf = (version: string) =>
			gbenchLine(
				"try",
				version,
				...(only ? ["--only", only] : []),
				...(cases === undefined ? [] : ["--cases", String(cases)]),
				...(against ? ["--against", against] : []),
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
					...(only ? { only } : {}),
					...(cases === undefined ? {} : { cases }),
					...(against ? { against } : {}),
					...(replays ? { replays } : {}),
				}),
			{ key, wait: flags.wait },
		);
	};

interface TryAsked extends CasesAsked {
	version: () => VersionAsked;
	/** The same line, the version by its name. */
	lineOf: (version: string) => string;
	only?: string;
}

async function tried(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const running = await experimentToTry(context);
	const typed = asked.version();
	const isAskedMore = Boolean(asked.only || asked.cases || asked.replays);
	const version = versionOf(context, typed, running.setup.versions, (twin) =>
		isAskedMore
			? asked.lineOf(twin)
			: gbenchLine(
					"try",
					twin,
					"--replays",
					String(
						Math.max(...wantedOf(running.setup, twin).values(), REPLAYS) +
							REPLAYS,
					),
				),
	);
	const { name } = version;
	Work.pickedUpBy(asked.lineOf(name));
	const only = asked.only
		? casesPicked(casesThere(context, running), [asked.only])[0]
		: undefined;
	if (only) casesChecked(context, running, [only]);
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
	if (!only && isForJudges(records, experiment, name))
		context.say?.(judgingAgentBeside());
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
	if (against && name === original)
		throw new Stopped(`${original} is judged against itself alone`, [
			gbenchLine("try", name),
		]);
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
	{ asked }: Pick<ExperimentSetup, "asked">,
): () => void {
	const heldBefore = records.experiments.held(n).length;
	return () => {
		if (records.experiments.held(n).length > heldBefore) return;
		const now = records.experiments.get(n) as ExperimentRecord;
		const { asked: _, ...rest } = now.setup;
		records.experiments.setup(n, {
			...rest,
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
	const its = new Set(
		casesPicked(casesThere(context, experiment, name), cases),
	);
	return all.filter((each) => its.has(each));
}

/** The version replayed and judged: its verdict, or the one replay `--only` asks. */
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
			? { isLook: true, cases: [only], replaysOf: () => asked.replays ?? 1 }
			: {
					cases: casesOfLine(context, joinedNow, name, asked.cases),
					replaysOf: (_: string, each: string) => wanted.get(each) ?? 0,
				}),
	}).catch((error: unknown) => {
		// a line left keeps what it asked, for whoever picks it up; so does one whose replays were sent and failed, its version stopped
		if (!(error instanceof LineLeft || error instanceof VersionStopped))
			undoIfNoneHeld?.();
		// V7-4: its code failed at load; fixed, it is another commit: tried again from the folder it was committed in
		if (error instanceof VersionServerEnded)
			throw new Stopped(
				error.message,
				error.nextBefore(
					asked.lineOf(pathFromCaller(context, version.worktree)),
				),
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
	if (!isForJudges(records, experiment, name))
		return answerOf(
			context,
			"try",
			[
				...unjudgedLines(records, experiment, name),
				...(done.crashed.length ? [spent] : []),
			].join("\n"),
			[firstCaseLine(experiment, name)],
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
	const selfCheckLines =
		selfCheck && !checkedBefore.has(selfCheck.n)
			? [
					...unreadTexts(selfCheck).map((each) => `  ${each}`),
					...judgesLines(records, selfCheck.n),
				]
			: [];
	if (of.a === of.b)
		return answerOf(
			context,
			"try",
			[...originalLines(records, experiment), ...selfCheckLines].join("\n"),
			[firstCaseLine(experiment, name)],
			EXIT.done,
			{ version: name },
		);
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
				...selfCheckLines,
				...(next.how ? [`  ${next.how}`] : []),
			].join("\n"),
			[...moreOnPicked(context, experiment, name), next.line],
			EXIT.done,
			{ verdict },
		),
		...pageOf(context, judgedOn),
	};
}

/** On picked cases alone, how to do more: more replays of them, or others, which are counted. */
function moreOnPicked(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
): string[] {
	const picked = pickedOf(experiment.setup, name);
	if (casesAskedOf(experiment.setup, name).length > picked.length) return [];
	const { listed } = casesThere(context, experiment);
	const conversationsOf = (cases: typeof listed) =>
		new Set(cases.map(({ conversation }) => conversation));
	const met = conversationsOf(
		listed.filter((each) => picked.includes(each.name)),
	);
	const others = [...conversationsOf(listed)].filter((each) => !met.has(each));
	return [
		`more on ${picked.length > 1 ? "them" : "it"}: ${gbenchLine("try", name, "--cases", picked.join(","), "--replays", "<n>")}${others.length ? ` · others: ${gbenchLine("try", name, "--cases", "<n>")}, ${plural(others.length, "conversation")} there` : ""}`,
	];
}

/** The experiment's comparisons every judge has answered. */
const judgedWholeIn = (records: Records, n: number): number[] =>
	records.comparisons
		.of(n)
		.filter((each) => !Compare.waitingFiles(records, each).length)
		.map((each) => each.n);
