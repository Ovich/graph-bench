import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";
import { replaysText, Stopped } from "./replays";
import { caseLines } from "./show-case";
import { crashedText, worktreeOf } from "./start-verb";
import {
	experimentToTry,
	headOf,
	joined,
	versionAsked,
	versionJudged,
	versionReplayed,
} from "./trying";
import {
	nextOfVerdict,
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
			return refused(context, "try", "try takes a version's worktree", [
				worktreeOf(context).line,
			]);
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
		const line = gbenchLine(
			"try",
			typed,
			...(only ? ["--only", only] : []),
			...(flags.until ? ["--until", "replays"] : []),
			...(replays ? ["--replays", String(replays)] : []),
		);
		return working(context, "try", line, () =>
			tried(context, ways, {
				typed,
				worktree: resolve(context.folder, path ?? typed),
				line,
				isReplaysOnly: flags.until !== undefined,
				...(only ? { only } : {}),
				...(replays ? { replays } : {}),
			}),
		);
	};

interface TryAsked {
	typed: string;
	worktree: string;
	line: string;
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
	const { only, line } = asked;
	const { tuning } = running.setup.cases;
	if (only && !tuning.includes(only))
		throw new Stopped(
			`--only ${only}: no case to work on; they are ${tuning.join(", ")}`,
			[gbenchLine("try", asked.typed, "--only", tuning[0] ?? "")],
		);
	const version = await versionAsked(records, at, asked);
	const { name } = version;
	const experiment = joined(records, running, name, only, asked.replays);
	context.say?.(headOf(version));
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
			[gbenchLine("try", asked.typed)],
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
			[gbenchLine("try", asked.typed)],
			EXIT.done,
			{ version: name },
		);
	if (done.sent) context.say?.(`${spent.trim()}; its judge files are next`);
	await versionJudged(records, ways, at, experiment, name, line);
	const verdict = verdictOf(records, at, experiment, name) as VersionVerdict;
	return answerOf(
		context,
		"try",
		verdictLines(records, verdict).join("\n"),
		[nextOfVerdict(verdict, (from) => worktreeOf(context, from).line)],
		EXIT.done,
		{ verdict },
	);
}
