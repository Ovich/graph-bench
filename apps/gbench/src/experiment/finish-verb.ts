// `gbench finish [<version>] [--confirm]`: the version's report on what is in, nothing sent; `--confirm` replays and judges
// it on the conversations held back from the start, and at the final step, a confirmed one ending the experiment. With no
// version the experiment ends with what was learnt. The same line again goes on, and once it is done says the same.
import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { CONVERSATIONS_LEAST, Compare } from "../compare";
import { gbenchLine, RECORD_ON_LINE } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import {
	CASES_FORM,
	type CasesThere,
	type CasesTyped,
	casesPicked,
	casesPinned,
	casesThere,
	casesTyped,
} from "./cases-picked";
import {
	experimentOfVersion,
	originalIn,
	referenceOf,
	triedText,
} from "./experiment-state";
import {
	confirmingOf,
	confirmingSet,
	type Finished,
	finishedOf,
	type Unsettled,
} from "./finished";
import { changedSince } from "./first-asked";
import { replaysText } from "./replays-text";
import { finishedLines, learntLines, writeReport } from "./report";
import { judged, judgingAgentBeside, scored } from "./scored";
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
	withWave,
} from "./trying";
import { comparisonOf, line as lineOf, pageOf } from "./verdict";
import { judgingIn, replaysStandingOf } from "./version-standing";
import { confirmingOn, isGrowing, wantedOf } from "./waves";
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
		if (!typed)
			return working(context, "finish", line, async () => ended(context), {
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
			async () =>
				isConfirming
					? confirmedOn(context, ways, version(), cases)
					: finished(context, version()),
			{ key, wait: request.flags.wait },
		);
	};

/** Ending sends nothing: the experiment's cost line above stays the one figure (final-walk, v4). */
const ENDED_FREE = "  ended with nothing replayed: finishing sent nothing";

/** It ends with no version confirmed by this line: what each one showed. */
function ended(context: VerbContext<Records>): VerbAnswer {
	const { records } = context;
	const [newest] = records.experiments.list();
	if (!newest)
		throw new Stopped("no experiment to finish", ["gbench start --help"]);
	if (newest.state !== "ended") records.experiments.state(newest.n, "ended");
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

/** The version as it stands, nothing sent: its verdict on what is in, what confirmed it, or that nothing did. */
async function finished(
	context: VerbContext<Records>,
	asked: VersionAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const version = versionOf(context, asked, (twin) =>
		gbenchLine("finish", twin),
	);
	const { name } = version;
	const experiment =
		experimentOfVersion(records, name) ?? records.experiments.list()[0];
	if (!experiment)
		throw new Stopped("no experiment to finish", ["gbench start --help"]);
	const stands = standsOn(records, experiment, name);
	const result = finishedOf(records, experiment, name, stands);
	const beside = besideIt(version, asked);
	if (result) {
		decided(records, experiment, result);
		if (result.isConfirmed) records.experiments.state(experiment.n, "ended");
		return withBeside(beside, finishedAnswer(context, experiment, result));
	}
	decided(records, experiment, {
		version: name,
		isConfirmed: false,
		why: stands.why,
	});
	const path = writeReport(records, experiment, undefined);
	return withBeside(
		beside,
		answerOf(
			context,
			"finish",
			[
				`${headOf(version)} · not confirmed: ${stands.why}`,
				lineOf("report", path),
			].join("\n"),
			[gbenchLine("try", name)],
			EXIT.done,
			{ report: path },
		),
	);
}

/** `141 of 141 replays, 1511 of 1718 judgments; the 8 conversations held back not checked`, and what checks them. */
function standsOn(
	records: Records,
	experiment: ExperimentRecord,
	name: string,
): Unsettled {
	const { setup } = experiment;
	const replays = replaysStandingOf(
		records,
		experiment,
		name,
		wantedOf(setup, name),
		2,
	);
	const judged = comparisonOf(
		records,
		experiment,
		referenceOf(records, experiment, name),
		name,
	);
	const judging = judgingIn(records, judged ? [judged] : [], 0);
	const heldBack = Cases.countedOf(
		Cases.named(records, setup.cases.test ?? []),
	).threads;
	const [unchecked, on] = isGrowing(setup)
		? ["not checked on other cases", "recorded cases no version has run on"]
		: heldBack
			? [
					`the ${plural(heldBack, "conversation")} held back not checked`,
					"them",
				]
			: ["not checked on new replays", "new ones"];
	return {
		why: `${replays.done} of ${plural(replays.of, "replay")}, ${judging.done} of ${plural(judging.of, "judgment")}; ${unchecked}`,
		toSettle: `${gbenchLine("finish", name, "--confirm", ...(isGrowing(setup) ? ["--cases", "<n>"] : []))} replays and judges it on ${on}`,
	};
}

/** Asked for: the version replayed and judged on what confirms it, then its report. */
async function confirmedOn(
	context: VerbContext<Records>,
	ways: Ways,
	asked: VersionAsked,
	cases: CasesTyped | undefined,
): Promise<VerbAnswer> {
	const { records } = context;
	const version = versionOf(context, asked, (twin) =>
		gbenchLine("finish", twin, "--confirm"),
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
	Work.pickedUpBy(line);
	const experiment = confirmingAsked(
		context,
		joined(context, await experimentToTry(context), name),
		name,
		cases,
	);
	for (const each of [...beside, headOf(version), judgingAgentBeside()])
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
		});
		await versionJudged(context, ways, experiment, name, line);
	}
	const unsettled = await confirmed(context, ways, experiment, name, line);
	const result = finishedOf(records, experiment, name, unsettled) as Finished;
	decided(records, experiment, result);
	if (result.isConfirmed) records.experiments.state(experiment.n, "ended");
	return withBeside(beside, finishedAnswer(context, experiment, result));
}

/**
 * What confirms a version of an experiment whose cases grow as asked: recorded cases no version of it has run on, those of
 * conversations none was run on first; so many as the line says, more once typed again with more.
 */
function confirmingAsked(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
	cases: CasesTyped | undefined,
): ExperimentRecord {
	const { records } = context;
	const { n, setup } = experiment;
	if (!isGrowing(setup)) return experiment;
	const its = [...confirmingOn(setup, name).keys()];
	if (cases === undefined && its.length) return experiment;
	const own = new Set(its);
	const ranOn = new Set([
		...setup.cases.tuning,
		...records.experiments.held(n).map(({ caseName }) => caseName),
	]);
	const there = casesThere(context, experiment);
	const isUsed = ({ name: each }: { name: string }) =>
		ranOn.has(each) && !own.has(each);
	const usedConversations = new Set(
		there.listed.filter(isUsed).map(({ conversation }) => conversation),
	);
	const conversationOf = new Map(
		there.listed.map((each) => [each.name, each.conversation]),
	);
	const isSeen = (each: string) =>
		usedConversations.has(conversationOf.get(each) ?? "");
	const free = there.order.filter(
		(each) => !isUsed({ name: each }) && !own.has(each),
	);
	const order = [
		...its,
		...free.filter((each) => !isSeen(each)),
		...free.filter(isSeen),
	];
	const unused: CasesThere = {
		...there,
		order,
		listed: there.listed.filter((each) => !isUsed(each)),
	};
	const again = gbenchLine("finish", name, "--confirm", "--cases", "<n>");
	if (!free.length && !own.size)
		throw new Stopped(
			`every recorded case of ${there.of} was run on by a version of exp:${n}: none is left to confirm ${name} on; record new conversations, then the same line takes them`,
			[RECORD_ON_LINE, again],
		);
	if (cases === undefined)
		throw new Stopped(
			`on how many cases? ${plural(order.length, "recorded case")} of ${there.of} no version of exp:${n} has run on: --cases <n> takes n in all, --cases all every one`,
			[again],
		);
	const names = casesPicked(unused, cases);
	casesPinned(context, experiment, names);
	const asked = setup.asked?.[name] ?? { waves: [] };
	records.experiments.setup(n, {
		...setup,
		cases: { ...setup.cases, order: there.order },
		asked: {
			...setup.asked,
			[name]: {
				...asked,
				confirm: withWave(
					asked.confirm ?? [],
					{ cases: names, replays: setup.replays },
					context.clock(),
				),
			},
		},
	});
	return records.experiments.get(n) as ExperimentRecord;
}

/** The version and the original replayed on what confirms it, and judged there; or why that could tell nothing, unsent. */
async function confirmed(
	context: VerbContext<Records>,
	ways: Ways,
	experiment: ExperimentRecord,
	name: string,
	line: string,
): Promise<Unsettled | undefined> {
	const { records } = context;
	const { setup } = experiment;
	const set = confirmingSet(experiment);
	const asked = judgedNow(records, experiment);
	const of = { a: originalIn(records, experiment), b: name, set };
	const drawn = confirmingOf(records, experiment, name);
	const cases = Compare.casesOf(asked, of);
	const isOnAll =
		!isGrowing(setup) ||
		cases.every((each) =>
			drawn?.setup.pairs.some((pair) => pair.case === each),
		);
	if (drawn && isOnAll) {
		// asked again, it is the same look
		await judged(context, [drawn], line, ways.wait);
		return undefined;
	}
	const bar = Compare.evidenceFor({ records }, asked, of);
	// those chosen at the start can grow no more: nothing is spent on what could tell nothing
	if (!isGrowing(setup) && bar.conversations < bar.least)
		return unsettledOf(records, experiment, bar);
	const wanted = confirmingOn(setup, name);
	const done = await versionReplayed(
		context,
		ways,
		Versions.named(Versions.at(context), name),
		{
			experiment,
			againLine: line,
			set,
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
		[of],
		line,
		ways.wait,
	);
	return undefined;
}

/** Too few conversations for the evidence asked by now: each look at them, and with none held back each version, asks for more. */
function unsettledOf(
	records: Records,
	experiment: ExperimentRecord,
	bar: ReturnType<typeof Compare.evidenceFor>,
): Unsettled {
	const { setup } = experiment;
	const { conversations, least } = bar;
	const isLookedAt = records.comparisons
		.of(experiment.n)
		.some(({ setup: { set } }) => set === confirmingSet(experiment));
	const why = setup.cases.test
		? "held back can't settle it at another look"
		: conversations < CONVERSATIONS_LEAST
			? "can't settle it"
			: `can't settle it ${isLookedAt ? "at another look" : `after ${triedText(bar)}`}`;
	const more = CONVERSATIONS_LEAST - conversations;
	return {
		why: `${plural(conversations, "conversation")} ${why}, it takes ${least}; nothing was sent`,
		toSettle: setup.cases.test
			? "record new conversations, each look at the same ones asks for more"
			: `record ${more > 0 ? `${more} more to settle one version` : "more conversations"}, then start another experiment: every recorded case is there to try and confirm on`,
	};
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
	const judgedOn = records.comparisons.get(
		(held ?? workedOn).comparison,
	) as ComparisonRecord;
	const [lost] = held?.lost ?? [];
	// one held back is never opened: it may confirm another version yet
	const isHeldBack = experiment.setup.cases.test !== undefined;
	const next: { line: string; how?: string } = isConfirmed
		? { line: `gbench show ${version}` }
		: lost && !isHeldBack
			? { line: `gbench show ${version}/${lost.case}` }
			: nextVersionOn(context, version);
	return {
		...answerOf(
			context,
			"finish",
			[
				...finishedLines(records, experiment, result),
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
