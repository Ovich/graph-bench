// `gbench try <folder> | <version> [--only <case>] [--until replays] [--replays <n>]`: a folder's last commit as the next
// version, or a version there is, replayed on the experiment's cases and judged against the original and the version it
// was built on; its verdict, or its replays alone with `--until replays`. Too few conversations to read a better are said
// before anything is paid for, never refused. The line holds its long work its --wait minutes and says the judging
// agent's line once at its start (T116b, T116c).
import { resolve } from "node:path";
import {
	EXIT,
	fullPastOutOfReachWordsOf,
	notReplayedWordsOf,
	outOfReachBeforeWordsOf,
	quickLookWordsOf,
	stopHintOf,
	stopWordsOf,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ExperimentRecord,
	Records,
	VersionRecord,
} from "../records";
import { Versions } from "../versions";
import { originalIn, triedText } from "./experiment-state";
import { REPLAYS, Stopped } from "./replays";
import { replaysText } from "./replays-text";
import {
	judgmentsAPairOf,
	notReplayedOf,
	outOfReachBeforeOf,
	type RoundEnd,
	roundRun,
	roundTallyOf,
} from "./round-run";
import { judgingAgentBeside } from "./scored";
import { caseLines } from "./show-case";
import { CONVERSATIONS_LEAST } from "./split";
import { crashedText } from "./start-verb";
import {
	besideIt,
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
	type VersionVerdict,
	verdictLines,
	verdictOf,
} from "./verdict";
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
		if (flags.until !== undefined && flags.until !== "replays")
			return refused(context, "try", "--until takes replays", [
				gbenchLine("try", typed, "--until", "replays"),
			]);
		const isQuick = flags.quick === true;
		const isFull = flags.full === true;
		if (isQuick && isFull)
			return refused(
				context,
				"try",
				"--quick stops after the quick look, --full never stops early: one of the two",
				[gbenchLine("try", typed, "--quick")],
			);
		if (isQuick && flags.until !== undefined)
			return refused(
				context,
				"try",
				"--quick judges the quick look, --until replays asks no judge: one of the two",
				[gbenchLine("try", typed, "--quick")],
			);
		const lineOf = (version: string) =>
			gbenchLine(
				"try",
				version,
				...(isQuick ? ["--quick"] : []),
				...(isFull ? ["--full"] : []),
				...(only ? ["--only", only] : []),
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
					isQuick,
					isFull,
					...(only ? { only } : {}),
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
	replays: number,
): void {
	const { records } = context;
	const of = { a: originalIn(records, experiment), b: name };
	const asked = judgedNow(records, experiment);
	const { conversations, ...now } = Compare.evidenceFor({ records }, asked, of);
	const standing = lackingOf(records, experiment, [of.a, name], replays)
		? undefined
		: Compare.standing({ records }, asked, of);
	if (standing && !Compare.waitingFiles(records, standing).length) return;
	const bar = standing?.setup ?? now;
	if (conversations >= bar.least) return;
	const there = `  ${plural(conversations, "conversation")} can't read it as better`;
	const why = [
		...(experiment.setup.cases.test ? [] : [`after ${triedText(bar)}`]),
		...(bar.judging ? [`judged ${bar.judging} times on these outputs`] : []),
	].join(", ");
	context.say?.(
		conversations < CONVERSATIONS_LEAST
			? `${there}, nor as worse: that takes ${CONVERSATIONS_LEAST}. Its outputs, and what its checks pass, can still be read`
			: `${there} any more: ${why}${bar.judging ? "," : ""} that takes ${bar.least}. A worse can still be told`,
	);
}

interface TryAsked {
	version: () => VersionAsked;
	/** The same line, the version by its name. */
	lineOf: (version: string) => string;
	only?: string;
	isReplaysOnly: boolean;
	isQuick: boolean;
	isFull: boolean;
	replays?: number;
}

async function tried(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const running = experimentToTry(context);
	const { only } = asked;
	const { tuning } = running.setup.cases;
	const typed = asked.version();
	const version = versionOf(context, typed, (twin) =>
		gbenchLine(
			"try",
			twin,
			"--replays",
			String(running.setup.replays + REPLAYS),
		),
	);
	const { name } = version;
	if (only && !tuning.includes(only))
		throw new Stopped(
			`--only ${only}: no case to work on; they are ${tuning.join(", ")}`,
			[gbenchLine("try", name, "--only", tuning[0] ?? "")],
		);
	const experiment = joined(records, running, name, only);
	const beside = besideIt(version, typed);
	for (const each of [...beside, headOf(version)]) context.say?.(each);
	// T116c: the judging agent's line, once, wherever this line judges
	if (!only && !asked.isReplaysOnly) context.say?.(judgingAgentBeside());
	const replays = Math.max(asked.replays ?? 0, running.setup.replays);
	// a plain round stopped before wave 0 says it as its answer instead (sequential-testing §2.5)
	const isStopped =
		experiment.setup.rounds?.[name]?.stopped !== undefined && !asked.isFull;
	if (
		!only &&
		!isStopped &&
		!outOfReachBeforeOf(records, experiment, name, asked)
	)
		tellTooFew(context, experiment, name, replays);
	return withBeside(
		beside,
		await measured(context, ways, asked, version, experiment),
	);
}

/** The version replayed and judged: its verdict, or its replays alone. */
async function measured(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
	version: VersionRecord,
	joinedNow: ExperimentRecord,
): Promise<VerbAnswer> {
	const { records } = context;
	const at = Versions.at(context);
	const { only } = asked;
	const { n, setup } = joinedNow;
	const replays = Math.max(asked.replays ?? 0, setup.replays);
	const { name } = version;
	const line = asked.lineOf(name);
	if (only) {
		const done = await versionReplayed(context, ways, version, {
			experiment: joinedNow,
			againLine: line,
			only,
			replays: asked.replays ?? 1,
		});
		const experiment = records.experiments.get(n) as ExperimentRecord;
		return answerOf(
			context,
			"try",
			[
				headOf(version),
				`  ${replaysText(done)}${crashedText(done.crashed)}`,
				...caseLines(records, experiment, name, only),
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ version: name },
		);
	}
	const end = await roundRun(context, ways, version, joinedNow, {
		isQuick: asked.isQuick,
		isFull: asked.isFull,
		isReplaysOnly: asked.isReplaysOnly,
		replays,
		againLine: line,
	});
	if (end.kind !== "complete") return roundAnswer(context, version, end);
	const held = records.experiments.get(n) as ExperimentRecord;
	// asked of every version from here on, once they are there: more than the budget holds changes nothing
	const experiment = { ...held, setup: { ...held.setup, replays } };
	records.experiments.setup(n, experiment.setup);
	await versionJudged(context, ways, at, experiment, name, line);
	const verdict = verdictOf(records, at, experiment, name) as VersionVerdict;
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
				...(end.outOfReachAfter === undefined
					? []
					: [`  ${fullPastOutOfReachWordsOf(end.outOfReachAfter)}`]),
				...(next.how ? [`  ${next.how}`] : []),
			].join("\n"),
			[next.line],
			EXIT.done,
			{ verdict },
		),
		...pageOf(context, judgedOn),
	};
}

/** A round's answer where it gives no verdict: its replays alone, the quick look, its stop, or better out of reach at once. */
function roundAnswer(
	context: VerbContext<Records>,
	version: VersionRecord,
	end: Exclude<RoundEnd, { kind: "complete" }>,
): VerbAnswer {
	const { records } = context;
	const { name } = version;
	const head = headOf(version);
	const answer = (lines: string[], next: string[], data: object) =>
		answerOf(
			context,
			"try",
			[head, ...lines.map((line) => `  ${line}`)].join("\n"),
			next,
			EXIT.done,
			{ version: name, ...data },
		);
	const experiment = records.experiments.running() as ExperimentRecord;
	const { criteria } = judgedNow(records, experiment);
	if (end.kind === "replayed")
		return answer(
			[
				`${replaysText(end.done)}${crashedText(end.done.crashed)}`,
				`no judge was asked: read them with gbench show ${name}/<case>; the cases: ${experiment.setup.cases.tuning.join(", ")}`,
			],
			[gbenchLine("try", name)],
			{},
		);
	if (end.kind === "out of reach")
		return answer(
			[outOfReachBeforeWordsOf(end)],
			[stopHintOf({ why: "futility" }), gbenchLine("show", name)],
			{ stopped: { afterWave: null, why: "futility" } },
		);
	const replays = experiment.setup.replays;
	if (end.kind === "quick look") {
		const { won, of } = roundTallyOf(records, end.comparison);
		const left = notReplayedOf(end.plan, 0, replays, criteria);
		return answer(
			[
				quickLookWordsOf({
					version: name,
					replays: end.plan.wave0.length,
					judgments: end.plan.wave0.length * judgmentsAPairOf(criteria),
					won,
					of,
				}).answer.replace(`${name} · `, ""),
				...(left.conversations
					? [
							notReplayedWordsOf({
								version: name,
								...left,
								after: "quick look",
							}).answer,
						]
					: []),
			],
			[gbenchLine("try", name)],
			{ quick: true },
		);
	}
	const { stop, afterWave, plan } = end;
	const deciding = experiment.setup.rounds?.[name]?.done.find(
		({ wave }) => wave === afterWave,
	);
	const decided = deciding && records.comparisons.get(deciding.comparison);
	const { won, of } = decided
		? roundTallyOf(records, decided)
		: { won: 0, of: 0 };
	const left = notReplayedOf(plan, afterWave, replays, criteria);
	return answer(
		[
			stopWordsOf({
				...stop,
				afterWave,
				counted: of,
				worked: plan.worked.length,
				won,
			}),
			...(left.conversations
				? [notReplayedWordsOf({ version: name, ...left, after: "stop" }).answer]
				: []),
		],
		[stopHintOf(stop), gbenchLine("show", name, "--not-won")],
		{
			stopped: {
				afterWave,
				why: stop.why,
				...(stop.why === "guard" ? { guard: stop.guard } : {}),
			},
		},
	);
}
