// `gbench finish [<version> --confirm]`: with a version, it is replayed and judged on conversations no version ran on, and
// at the final step; the experiment goes on. With none the experiment ends with what was learnt. The same line again goes
// on, and once it is done says the same.
import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { CONVERSATIONS_LEAST, Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { casesChecked } from "./cases-checked";
import {
	CASES_FORM,
	type CasesTyped,
	casesPicked,
	casesTyped,
	casesUnmet,
	playNext,
	untaggedWhy,
} from "./cases-picked";
import {
	experimentOfVersion,
	originalIn,
	referenceOf,
} from "./experiment-state";
import { selfCheckIn, stopKeptServers } from "./file-taken";
import { confirmingOf, type Finished, finishedOf } from "./finished";
import { changedSince } from "./first-asked";
import { REPLAYS } from "./replays";
import { replaysText } from "./replays-text";
import { finishedLines, learntLines, writeReport } from "./report";
import { judged, judgingAgentBeside, scored } from "./scored";
import { comparisonOf } from "./standing-comparison";
import { Stopped } from "./stopped";
import {
	besideIt,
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
	withWave,
} from "./trying";
import { line as lineOf, pageOf } from "./verdict";
import { confirmingOn, wantedOf } from "./waves";
import { Work } from "./work";
import { nextVersionOn } from "./work-folder";
import { type Ways, working } from "./working";

export const finishVerbOf =
	(ways: Ways = {}) =>
	async (
		context: VerbContext<Records>,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [path] = request.args;
		const typed = request.typed ?? path;
		const isConfirming = request.flags.confirm === true;
		const cases =
			typeof request.flags.cases === "string"
				? casesTyped(request.flags.cases)
				: undefined;
		if (request.flags.cases !== undefined && !(isConfirming && cases))
			return refused(
				context,
				"finish",
				isConfirming ? CASES_FORM : "--cases goes with --confirm",
				["gbench finish --help"],
			);
		const line = gbenchLine(
			"finish",
			...(typed ? [typed] : []),
			...(isConfirming ? ["--confirm"] : []),
			...(cases === undefined ? [] : ["--cases", String(cases)]),
		);
		if (typed && !isConfirming)
			return refused(
				context,
				"finish",
				"finish takes a version only with --confirm; gbench show <version> says where one stands, gbench finish ends the experiment",
				["gbench finish --help"],
			);
		if (!typed)
			return working(context, "finish", line, () => ended(context), {
				wait: request.flags.wait,
			});
		const { key, version } = readNow(
			context.records,
			typed,
			resolve(context.folder, path ?? typed),
		);
		return working(
			context,
			"finish",
			line,
			async () => confirmedOn(context, ways, version(), cases),
			{ key, wait: request.flags.wait },
		);
	};

/** Ending sends nothing: the experiment's cost line above stays the one figure (final-walk, v4). */
const ENDED_FREE = "  finishing sent nothing";

/** It ends with no version confirmed by this line: what each one showed. */
async function ended(context: VerbContext<Records>): Promise<VerbAnswer> {
	const { records } = context;
	const [newest] = records.experiments.list();
	if (!newest)
		throw new Stopped("no experiment to finish", ["gbench start --help"]);
	if (newest.state !== "ended") records.experiments.state(newest.n, "ended");
	await stopKeptServers(context);
	const experiment = records.experiments.get(newest.n) as ExperimentRecord;
	// what was found of it last
	const confirmed = records.decisions
		.of(experiment.n)
		.findLast(
			({ version, kind }, _, all) =>
				kind === "confirmed" &&
				all.findLast((each) => each.version === version)?.kind === kind,
		);
	const result =
		confirmed && finishedOf(records, experiment, confirmed.version);
	const path = writeReport(records, experiment, result);
	// m6: with no version, what was learnt, the version confirmed named, never its confirmation said again
	if (result && confirmed)
		return answerOf(
			context,
			"finish",
			[
				`exp:${experiment.n} ended: ${experiment.setup.file.read.see}`,
				`  ${confirmed.version} confirmed on ${result.on}: ${gbenchLine("show", confirmed.version)}`,
				lineOf("report", path),
				ENDED_FREE,
			].join("\n"),
			[gbenchLine("show", confirmed.version)],
			EXIT.done,
			{ report: path },
		);
	return answerOf(
		context,
		"finish",
		[
			...learntLines(records, experiment),
			lineOf("report", path),
			ENDED_FREE,
		].join("\n"),
		["gbench show"],
		EXIT.done,
		{ report: path },
	);
}

/** Asked for: the version replayed and judged on what confirms it, then its report. */
async function confirmedOn(
	context: VerbContext<Records>,
	ways: Ways,
	asked: VersionAsked,
	cases: CasesTyped | undefined,
): Promise<VerbAnswer> {
	const { records } = context;
	const version = versionOf(
		context,
		asked,
		records.experiments.running()?.setup.versions ?? [],
		(twin) => gbenchLine("finish", twin, "--confirm"),
	);
	const { name } = version;
	const before = experimentOfVersion(records, name);
	const beside = besideIt(version, asked);
	const isDone =
		cases === undefined &&
		before?.state === "ended" &&
		confirmingOf(records, before, name) !== undefined &&
		!records.experiments.running();
	const held = isDone && finishedOf(records, before, name);
	if (held) return withBeside(beside, finishedAnswer(context, before, held));
	const line = gbenchLine(
		"finish",
		name,
		"--confirm",
		...(cases === undefined ? [] : ["--cases", String(cases)]),
	);
	Work.worksOn(name, line);
	const running = await experimentToTry(context, { name });
	if (version.original)
		throw new Stopped(
			`${name} is what a version is confirmed against: finish takes a version`,
			[gbenchLine("show", `exp:${running.n}`)],
		);
	if (!running.setup.rubric.criteria.length)
		throw new Stopped(
			`no question yet to confirm ${name} by: write them in ${running.setup.file.path}, then the same line`,
			[line],
		);
	const undoIfNoneHeld = undoneIfNoneHeld(records, running, name);
	const experiment = confirmingAsked(
		context,
		joined(context, running, name),
		name,
		cases,
	);
	const short = shortToConfirm(context, experiment, name);
	for (const each of [
		...beside,
		headOf(version),
		...(short ? [`  ${short.text}`] : []),
		judgingAgentBeside(),
	])
		context.say?.(each);
	const worked = wantedOf(experiment.setup, name);
	// what it is to confirm: where nothing of it was judged, what `try` does comes first
	if (
		!comparisonOf(
			records,
			experiment,
			referenceOf(records, experiment, name),
			name,
		)
	) {
		await versionReplayed(context, ways, version, {
			experiment,
			cases: [...worked.keys()],
			replaysOf: (_, each) => worked.get(each) ?? 0,
			againLine: line,
		}).catch(undoIfNoneHeld);
		await versionJudged(context, ways, experiment, name, line);
	}
	await confirmed(context, ways, experiment, name, line);
	const result = finishedOf(records, experiment, name) as Finished;
	decided(records, experiment, result);
	return withBeside(beside, finishedAnswer(context, experiment, result));
}

/**
 * What confirms a version: conversations no version of its experiment ran on, so many as the line says, more once typed
 * again with more.
 */
function confirmingAsked(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
	cases: CasesTyped | undefined,
): ExperimentRecord {
	const { records } = context;
	const { n, setup } = experiment;
	if (cases === undefined && confirmingOn(setup, name).size) return experiment;
	const unmet = casesUnmet(context, experiment, name);
	const again = gbenchLine("finish", name, "--confirm", "--cases", "<n>");
	const untagged = untaggedWhy(records, experiment);
	if (!unmet.order.length)
		throw new Stopped(
			`no conversation of ${unmet.of} is left to confirm ${name} on: a version of exp:${n} ran on each; the same line takes those played from now on${untagged ? `; case tags: ${untagged.fault}` : ""}`,
			[
				...(untagged ? [untagged.repair] : []),
				playNext(records, unmet.lacking),
				again,
			],
		);
	if (cases === undefined)
		throw new Stopped(
			`on how many cases? ${plural(unmet.order.length, "conversation")} of ${unmet.of} no version of exp:${n} ran on: --cases <n> takes n in all, --cases all every one`,
			[again],
		);
	const names = casesPicked(unmet, cases);
	casesChecked(context, experiment, names);
	const asked = setup.asked?.[name] ?? { waves: [] };
	records.experiments.setup(n, {
		...setup,
		asked: {
			...setup.asked,
			[name]: {
				...asked,
				confirm: withWave(
					asked.confirm ?? [],
					{ cases: names, replays: REPLAYS },
					context.clock(),
				),
			},
		},
	});
	return records.experiments.get(n) as ExperimentRecord;
}

/**
 * SH-9: it is asked to confirm on fewer conversations than any result is read on: said before it is paid for and beside
 * its answer, never refused; the line that adds enough, where enough are left.
 */
function shortToConfirm(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
): { text: string; more: string; line?: string } | undefined {
	const names = [...confirmingOn(experiment.setup, name).keys()];
	const { threads } = Cases.countedOf(Cases.named(context.records, names));
	if (threads >= CONVERSATIONS_LEAST) return undefined;
	const text = `${plural(threads, "conversation")} can only answer "too few conversations": a result takes ${CONVERSATIONS_LEAST}`;
	const { order } = casesUnmet(context, experiment, name);
	return order.length >= CONVERSATIONS_LEAST
		? {
				text,
				more: "the same line with more adds up",
				line: gbenchLine(
					"finish",
					name,
					"--confirm",
					"--cases",
					String(CONVERSATIONS_LEAST),
				),
			}
		: {
				text,
				more: `no other is recorded, ${CONVERSATIONS_LEAST - order.length} more to record`,
			};
}

/** The version and the original replayed on what confirms it, and judged there. */
async function confirmed(
	context: VerbContext<Records>,
	ways: Ways,
	experiment: ExperimentRecord,
	name: string,
	line: string,
): Promise<void> {
	const { records } = context;
	const asked = judgedNow(records, experiment);
	const of = {
		a: originalIn(records, experiment),
		b: name,
		isConfirming: true,
	};
	const drawn = confirmingOf(records, experiment, name);
	const cases = Compare.casesOf(asked, of);
	const isOnAll = cases.every((each) =>
		drawn?.setup.pairs.some((pair) => pair.case === each),
	);
	if (drawn && isOnAll) {
		// asked again, it is the same look, beside the original against itself there
		const itself = records.comparisons
			.of(experiment.n)
			.findLast(({ setup }) => setup.selfCheck && setup.isConfirming);
		await judged(
			context,
			[...(itself ? [itself] : []), drawn],
			line,
			ways.wait,
		);
		return;
	}
	const wanted = confirmingOn(experiment.setup, name);
	const done = await versionReplayed(
		context,
		ways,
		Versions.named(Versions.at(context), name),
		{
			experiment,
			againLine: line,
			isConfirming: true,
			cases,
			replaysOf: (_, each) => wanted.get(each) ?? 0,
		},
	);
	context.say?.(
		`to confirm it: ${replaysText(done)}; its outputs wait for the judging agent`,
	);
	await scored(
		context,
		{
			...asked,
			criteria: [...asked.criteria, ...changedSince(experiment.setup)],
		},
		[...selfCheckIn(records, experiment, true), of],
		line,
		ways.wait,
	);
}

/** What came of it, once a look. */
function decided(
	records: Records,
	{ n }: ExperimentRecord,
	{
		version,
		isConfirmed,
		why,
		held,
	}: Pick<Finished, "version" | "isConfirmed" | "why" | "held">,
): void {
	const kind = isConfirmed ? "confirmed" : "not confirmed";
	const comparison = held ? { comparison: held.comparison } : {};
	const isToldAlready = records.decisions
		.of(n)
		.some(
			(each) =>
				each.version === version &&
				each.kind === kind &&
				each.reason === why &&
				each.comparison === held?.comparison,
		);
	if (isToldAlready) return;
	records.decisions.add(n, { version, kind, reason: why, ...comparison });
}

function finishedAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	result: Finished,
): VerbAnswer {
	const { records } = context;
	const path = writeReport(records, experiment, result);
	const { version, isConfirmed, held, workedOn } = result;
	const short = shortToConfirm(context, experiment, version);
	const judgedOn = records.comparisons.get(
		(held ?? workedOn).comparison,
	) as ComparisonRecord;
	const [lost] = held?.lost ?? [];
	const next: { line: string; how?: string } = short?.line
		? { line: short.line }
		: isConfirmed
			? { line: `gbench show ${version}` }
			: lost
				? { line: `gbench show ${version}/${lost.case}` }
				: nextVersionOn(context, version);
	return {
		...answerOf(
			context,
			"finish",
			[
				...finishedLines(records, experiment, result),
				...(short ? [`  ${short.text}; ${short.more}`] : []),
				lineOf("report", path),
				...(next.how ? [`  ${next.how}`] : []),
			].join("\n"),
			[next.line],
			EXIT.done,
			{ finished: result, report: path },
		),
		...pageOf(context, judgedOn),
	};
}
