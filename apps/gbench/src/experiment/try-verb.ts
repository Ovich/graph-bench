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
	Records,
	VersionRecord,
} from "../records";
import { FIX_AT_LOAD, VersionServerEnded, Versions } from "../versions";
import { originalIn, triedText } from "./experiment-state";
import { REPLAYS } from "./replays";
import { replaysText } from "./replays-text";
import { judgingAgentBeside } from "./scored";
import { caseLines } from "./show-case";
import { CONVERSATIONS_LEAST } from "./split";
import { crashedText } from "./start-verb";
import { Stopped } from "./stopped";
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
import { Work } from "./work";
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
		const lineOf = (version: string) =>
			gbenchLine(
				"try",
				version,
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
	replays?: number;
}

async function tried(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const running = await experimentToTry(context);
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
	Work.pickedUpBy(asked.lineOf(name));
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
	const replays = asked.replays ?? running.setup.replays;
	if (!only) tellTooFew(context, experiment, name, replays);
	return withBeside(
		beside,
		await measured(context, ways, asked, version, experiment),
	);
}

/**
 * The count a case asked of every version from here on, set before the line's first replay: every stage reads its "of"
 * from it while the replays run, never the old count. What it gives back puts the old count again when nothing new is
 * held: a line refused before any replay (over the budget, its code failing at load) changes nothing.
 */
function replaysAskedFrom(
	records: Records,
	n: number,
	replays: number,
): () => void {
	const before = records.experiments.get(n) as ExperimentRecord;
	records.experiments.setup(n, { ...before.setup, replays });
	const heldBefore = records.experiments.held(n).length;
	return () => {
		if (records.experiments.held(n).length > heldBefore) return;
		const now = records.experiments.get(n) as ExperimentRecord;
		records.experiments.setup(n, {
			...now.setup,
			replays: before.setup.replays,
		});
	};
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
	const { tuning } = setup.cases;
	const replays = asked.replays ?? setup.replays;
	const { name } = version;
	const line = asked.lineOf(name);
	const undoIfNoneHeld = only
		? undefined
		: replaysAskedFrom(records, n, replays);
	const done = await versionReplayed(context, ways, version, {
		experiment: joinedNow,
		againLine: line,
		...(only ? { only, replays: asked.replays ?? 1 } : { replays }),
	}).catch((error: unknown) => {
		undoIfNoneHeld?.();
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
				`  no judge was asked: read them with gbench show ${name}/<case>; the cases: ${tuning.join(", ")}`,
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ version: name },
		);
	if (done.sent)
		context.say?.(`${spent.trim()}; its outputs wait for the judging agent`);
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
				...(next.how ? [`  ${next.how}`] : []),
			].join("\n"),
			[next.line],
			EXIT.done,
			{ verdict },
		),
		...pageOf(context, judgedOn),
	};
}
