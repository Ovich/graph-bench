import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { originalIn, triedText } from "./experiment-state";
import { replaysText, Stopped } from "./replays";
import { caseLines } from "./show-case";
import { CONVERSATIONS_LEAST } from "./split";
import { crashedText } from "./start-verb";
import {
	experimentToTry,
	headOf,
	joined,
	judgedNow,
	readNow,
	type VersionAsked,
	versionJudged,
	versionOf,
	versionReplayed,
} from "./trying";
import {
	nextOfVerdict,
	pageOf,
	type VersionVerdict,
	verdictLines,
	verdictOf,
} from "./verdict";
import { type Ways, working } from "./working";

const REPLAYS_MOST = 20;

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
		if (
			replays !== undefined &&
			!(Number.isInteger(replays) && replays > 0 && replays <= REPLAYS_MOST)
		)
			return refused(
				context,
				"try",
				`--replays: 1 to ${REPLAYS_MOST} a case, in all`,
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
			key,
		);
	};

/** Said before anything is paid for, never refused: these conversations can read no better, or not any more. */
function tellTooFew(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
): void {
	const { records } = context;
	const { least, conversations } = Compare.evidenceFor(
		{ records },
		judgedNow(records, experiment),
		{ a: originalIn(records, experiment), b: name },
	);
	if (conversations >= least) return;
	const there = `  ${plural(conversations, "conversation")} can't read it as better`;
	context.say?.(
		conversations < CONVERSATIONS_LEAST
			? `${there}, nor as worse: that takes ${CONVERSATIONS_LEAST}. Its outputs, and what its checks pass, can still be read`
			: `${there} any more: after ${triedText(experiment)} that takes ${least}. A worse can still be told`,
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
	const at = Versions.at(context);
	const running = experimentToTry(records);
	const { only } = asked;
	const { tuning } = running.setup.cases;
	const version = versionOf(at, asked.version());
	const { name } = version;
	if (only && !tuning.includes(only))
		throw new Stopped(
			`--only ${only}: no case to work on; they are ${tuning.join(", ")}`,
			[gbenchLine("try", name, "--only", tuning[0] ?? "")],
		);
	const line = asked.lineOf(name);
	const experiment = joined(records, running, name, only, asked.replays);
	context.say?.(headOf(version));
	if (!only) tellTooFew(context, experiment, name);
	const done = await versionReplayed(context, ways, version, {
		experiment,
		againLine: line,
		...(only ? { only, replays: asked.replays ?? 1 } : {}),
	});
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
	await versionJudged(records, ways, at, experiment, name, line);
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
