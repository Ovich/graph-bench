import { resolve } from "node:path";
import {
	EXIT,
	REPLAYS,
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
	Records,
	VersionRecord,
} from "../records";
import { VersionServerEnded } from "../versions";
import { casesChecked } from "./cases-checked";
import { casesOnLineText } from "./cases-on-line";
import { firstReadLine, originalLines, unjudgedLines } from "./original-lines";
import { nextOfPartial, partialText } from "./partial-text";
import {
	CASES_FORM,
	casesPicked,
	casesThere,
	casesTyped,
} from "./reading/cases-listed";
import { originalIn, referenceOf } from "./reading/experiment-state";
import { isForJudges, itselfOf } from "./reading/original-alone";
import { Stopped } from "./reading/stopped";
import { casesAskedOf, pickedOf, wantedOf } from "./reading/waves";
import { crashedText, replaysText } from "./replays-text";
import { originalReset } from "./resetting";
import { judgesLines, judgingAgentBeside, unreadTexts } from "./scored";
import { caseData, caseOf, shownLines } from "./show-case";
import { stepBackText } from "./step-back";
import { leftBehind, versionStopped } from "./stopping";
import {
	besideIt,
	type CasesAsked,
	experimentToTry,
	headOf,
	joined,
	judgedNow,
	readNow,
	undoneIfNoneHeld,
	type VersionAsked,
	versionJudged,
	versionOf,
	versionReplayed,
	withBeside,
} from "./trying";
import {
	pageOf,
	sharedLineOf,
	type VersionVerdict,
	verdictLines,
	verdictOf,
} from "./verdict";
import { Work } from "./work";
import { type Ways, working } from "./working";
import { reasonsAddressOf } from "./yes-answers";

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
		if (flags.reset === true) return originalReset(context, typed);
		if (flags.stop === true)
			return versionStopped(
				context,
				typed,
				readNow(context.records, typed, resolve(context.folder, path ?? typed)),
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
	const typed = asked.version();
	const running = await experimentToTry(context, typed);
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
	Work.worksOn(records, name, asked.lineOf(name));
	const only = asked.only
		? casesPicked(casesThere(records, running), [asked.only])[0]
		: undefined;
	if (only) casesChecked(context, running, [only]);
	const against = referenceAsked(records, running, name, asked.against);
	const { cases, replays } = asked;
	// stopped while its version was made: it joins nothing
	Work.goesOn();
	const before = only
		? running
		: leftBehind(records, running, { name, against });
	const experiment = joined(context, before, name, {
		isLook: only !== undefined,
		...(cases === undefined ? {} : { cases }),
		...(replays ? { replays } : {}),
		...(against ? { against } : {}),
	});
	const beside = besideIt(version, typed);
	for (const each of [
		...beside,
		headOf(version),
		...(only
			? []
			: [
					casesOnLineText(records, experiment, name, {
						wanted: wantedOf(experiment.setup, name),
						taken: casesOfLine(context, experiment, name, cases),
						typed: cases,
					}),
				]),
	])
		context.say?.(each);
	// T116c: the judging panel's line, once, wherever this line judges
	if (!only && isForJudges(records, experiment, name))
		context.say?.(judgingAgentBeside());
	return withBeside(
		beside,
		await measured(context, ways, asked, version, {
			experiment,
			before,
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
		casesPicked(casesThere(context.records, experiment, name), cases),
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
		before: ExperimentRecord;
		only?: string;
	},
): Promise<VerbAnswer> {
	const { records } = context;
	const { n, setup } = joinedNow;
	const { name } = version;
	const line = asked.lineOf(name);
	const wanted = wantedOf(setup, name);
	const undoIfNoneHeld = undoneIfNoneHeld(records, before, name);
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
	})
		.catch(undoIfNoneHeld)
		.catch((error: unknown) => {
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
	if (only) {
		const shown = caseOf(records, experiment, name, only);
		return answerOf(
			context,
			"try",
			[
				headOf(version),
				spent,
				...(shown ? shownLines(records, shown, experiment) : []),
				...(setup.versions.includes(name)
					? []
					: [
							`  no version number before a try without --only: its address is ${name}, and stays one after`,
						]),
				// F46: cut by whoever read it, it is kept: no second look is paid for
				`  all of it again, nothing sent: ${gbenchLine("show", `${name}/${only}`)}`,
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ version: name, ...(shown ? caseData(shown) : {}) },
		);
	}
	if (!isForJudges(records, experiment, name))
		return answerOf(
			context,
			"try",
			[
				...unjudgedLines(records, experiment, name),
				...(done.crashed.length ? [spent] : []),
			].join("\n"),
			[firstReadLine(records, experiment, name)],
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
		context.say?.(`${spent.trim()}; its outputs wait for the judging panel`);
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
	if (of.a === of.b) {
		const itself = itselfOf(records, experiment);
		const reasons = itself && reasonsAddressOf(records, itself);
		return answerOf(
			context,
			"try",
			[
				...originalLines(records, experiment),
				...(reasons
					? [`  each answer and its reason: ${gbenchLine("show", reasons)}`]
					: []),
				...selfCheckLines,
			].join("\n"),
			[firstReadLine(records, experiment, name)],
			EXIT.done,
			{ version: name },
		);
	}
	const verdict = verdictOf(records, experiment, name) as VersionVerdict;
	const next = nextOfPartial(context, experiment, verdict);
	const partial = partialText(records, experiment, name);
	const stepBack = stepBackText(records, experiment, verdict);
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
				...(stepBack ? [`  ${stepBack}`] : []),
				// last, where an agent decides what to do
				...(partial ? [`  ${partial}`] : []),
			].join("\n"),
			[...next.lines, ...moreOnPicked(experiment, name)],
			EXIT.done,
			{ verdict },
		),
		...pageOf(context, judgedOn),
	};
}

/** On picked cases alone, how to run them more often. */
function moreOnPicked(experiment: ExperimentRecord, name: string): string[] {
	const picked = pickedOf(experiment.setup, name);
	if (casesAskedOf(experiment.setup, name).length > picked.length) return [];
	return [
		`more on ${picked.length > 1 ? "them" : "it"}: ${gbenchLine("try", name, "--cases", picked.join(","), "--replays", "<n>")}`,
	];
}

/** The experiment's comparisons every judge has answered. */
const judgedWholeIn = (records: Records, n: number): number[] =>
	records.comparisons
		.of(n)
		.filter((each) => !Compare.waitingFiles(records, each).length)
		.map((each) => each.n);
