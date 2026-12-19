// `gbench start <file> [--check]`: the file checked, and what it costs said; then the original replayed and its judges
// tried on it. Again after an edit: the questions changed are asked again of every version, on the replays there are. A
// change of the cases, the steps or the original's code is another experiment.
import { basename, join, resolve } from "node:path";
import {
	EXIT,
	type ExperimentFile,
	type Rubric,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { recordedCases } from "../cases";
import { Compare } from "../compare";
import { capGate } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentSetup, Records } from "../records";
import { Versions } from "../versions";
import {
	experimentAddress,
	experimentOfFile,
	type FiledExperiment,
	judgedOf,
	originalIn,
	runningExperiment,
} from "./experiment-state";
import {
	finalStepOf,
	finalUseLine,
	finalUseOf,
	questionsOf,
} from "./final-step";
import { offerLabels } from "./labels";
import { permissionsMissing } from "./permissions";
import { type Plan, planLines, planOf } from "./plan";
import { replaysMissing, replaysText } from "./replays";
import { rubricsOf } from "./rubric-history";
import { scored } from "./scored";
import { splitOf } from "./split";
import { leftText, parentIn } from "./verdict";
import { type Ways, withReplays, working } from "./working";

/** How many replays a case it asks of a version, unless `try --replays` says more. */
const REPLAYS = 3;

export const startVerbOf =
	(ways: Ways = {}) =>
	async (
		context: VerbContext<Records>,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [given] = request.args;
		const typed = request.typed ?? given;
		if (!given || !typed)
			return refused(context, "start", "start takes the experiment's file", [
				"gbench start --help",
			]);
		const path = resolve(context.folder, given);
		const line = gbenchLine("start", typed);
		if (request.flags.check === true)
			return checked(context, request, path, line);
		return working(context, "start", line, () =>
			started(context, request, path, line, ways),
		);
	};

/** What an experiment of this file holds already, when nothing it is made of changed. */
function heldBy(
	records: Records,
	path: string,
	read?: ExperimentFile,
): FiledExperiment | undefined {
	const found = experimentOfFile(records, path);
	const before = found?.setup.file.read;
	return !before ||
		!read ||
		(Bun.deepEquals(before.workOn, read.workOn) &&
			Bun.deepEquals(before.final, read.final) &&
			Bun.deepEquals(before.cases, read.cases) &&
			before.original === read.original)
		? found
		: undefined;
}

/** The file read against the project, the cases its experiment holds kept. */
function plannedOf({ records, folder }: VerbContext<Records>, path: string) {
	const first = planOf(records, folder, path);
	const held = "plan" in first && heldBy(records, path, first.plan.read);
	if (!held) return { planned: first, held: undefined };
	const { tuning, test = [] } = held.setup.cases;
	const pinned = records.versions.get(originalIn(records, held));
	return {
		planned: planOf(records, folder, path, [...tuning, ...test], pinned),
		held,
	};
}

/** What the original's replays cost, what each version does, and what is left. */
function costLine(
	records: Records,
	{ replayCost, recorded, split }: Plan,
	replays: number,
	held: FiledExperiment | undefined,
): string {
	const cases = recorded.cases.filter(({ name }) =>
		split.tuning.includes(name),
	);
	const missing = held
		? replaysMissing(records, {
				n: held.n,
				cases,
				versions: [originalIn(records, held)],
				replays,
				mayPayFor: [],
				againLine: "",
			}).length / Math.max(1, cases.length)
		: replays;
	return `  costs about ${moneyText(replayCost * missing)} for the original, then ${moneyText(replayCost * replays)} a version; never more than the budget: ${leftText(records)}`;
}

function permissionLines(
	{ records, folder }: VerbContext<Records>,
	{ agentConfig }: VerbRequest,
): string[] {
	if (!agentConfig) return [];
	const missing = permissionsMissing(
		{ folder, configFolder: agentConfig },
		Compare.judgesFolder(records.project),
	);
	return missing.length
		? [
				`  the judging agent will ask for permission on these; tell the person: ${missing.join(", ")}`,
			]
		: [];
}

function checked(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	line: string,
): VerbAnswer {
	const { planned, held } = plannedOf(context, path);
	if ("refused" in planned)
		return refused(context, "start", planned.refused, [
			...planned.next,
			`${line} --check`,
		]);
	const { plan } = planned;
	const { records } = context;
	const replays = held?.setup.replays ?? REPLAYS;
	const over = capGate(
		records,
		plan.replayCost * replays,
		"the original's replays",
	);
	return answerOf(
		context,
		"start",
		[
			...planLines(plan),
			costLine(records, plan, replays, held),
			...permissionLines(context, request),
			...(over ? [`  started now it is refused: ${over.refused}`] : []),
		].join("\n"),
		over && !held ? over.next : [line],
		EXIT.done,
		{
			cases: plan.recorded.cases.map(({ name }) => name),
			heldBack: plan.split.test ?? [],
			leftOut: plan.recorded.silent,
			refused: plan.recorded.refused,
		},
	);
}

async function started(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	again: string,
	ways: Ways,
): Promise<VerbAnswer> {
	const { records } = context;
	const { planned, held } = plannedOf(context, path);
	if ("refused" in planned)
		return refused(context, "start", planned.refused, [...planned.next, again]);
	const { plan } = planned;
	const replays = held?.setup.replays ?? REPLAYS;
	const over = capGate(
		records,
		held ? 0 : plan.replayCost * replays,
		`the original's ${plural(plan.split.tuning.length * replays, "replay")}`,
	);
	if (over) return refused(context, "start", over.refused, over.next);
	// said at once, before anything is paid for
	const said = [
		...planLines(plan),
		costLine(records, plan, replays, held),
		...permissionLines(context, request),
	];
	for (const each of said) context.say?.(each);
	const { experiment, changes } = held
		? takenAgain(records, held, plan, context.clock())
		: await begun(context, plan, replays);
	const at = Versions.at(context);
	const original = originalIn(records, experiment);
	// the first run of each case on to the final step, before any other: what is improved may never be seen there
	const useLines = () => {
		const use = finalUseOf(records, experiment);
		return use ? [`  final step  ${finalUseLine(use)}`] : [];
	};
	const done = await withReplays(context, ways, {
		experiment,
		versions: [original],
		againLine: again,
		...(finalStepOf(plan.read)
			? {
					onFirstOfEach: () => {
						for (const each of useLines()) context.say?.(each);
					},
				}
			: {}),
	});
	const judged = judgedOf(records, experiment, plan.references);
	const versions = experiment.setup.versions.filter(
		(name) => name !== original && judged.samplesOf(name, false).length,
	);
	const asked = [
		{ a: original, b: original },
		...versions.flatMap((version) => {
			const parent = parentIn(at, experiment, version);
			return [
				{ a: original, b: version },
				...(parent ? [{ a: parent, b: version }] : []),
			];
		}),
	];
	const [selfCheck] = await scored(records, judged, asked, again, ways.wait);
	offerLabels(records, experiment);
	const next = versions.at(-1);
	const worktree = worktreeOf(context);
	const [askedAgain, dropped] = [false, true].map((isDropped) =>
		changes
			.filter(({ what }) => (what === "dropped") === isDropped)
			.map(({ name }) => name),
	) as [string[], string[]];
	return answerOf(
		context,
		"start",
		[
			`${experimentAddress(experiment.n)} ${held ? "goes on" : "started"}: ${plan.read.see}`,
			...(context.say ? [] : said),
			...(askedAgain.length
				? [`  asked again of every version: ${askedAgain.join(", ")}`]
				: []),
			...(dropped.length ? [`  asked no more: ${dropped.join(", ")}`] : []),
			`  the original: ${replaysText(done)}${crashedText(done.crashed)}`,
			...useLines(),
			...(selfCheck ? judgesLines(records, selfCheck.n) : []),
			...(next
				? []
				: [
						`  a version is a worktree: make one, change it, commit, then gbench try ${worktree.path}`,
					]),
		].join("\n"),
		[next ? `gbench show ${next}` : worktree.line],
		EXIT.done,
		{ experiment: experiment.n },
	);
}

/** A git line, its words quoted as a shell needs. */
const gitLine = (...words: string[]) =>
	gbenchLine(...words).replace(/^gbench/, "git");

export const crashedText = (crashed: readonly { id: string; why: string }[]) =>
	crashed.length
		? ` · ${crashed.length} failed, and count: ${[...new Set(crashed.map(({ why }) => why))].slice(0, 2).join("; ")}`
		: "";

/** The next version's worktree, beside the project, and the line that makes it, on the version built on. */
export function worktreeOf(
	{ records, folder }: VerbContext<Records>,
	from = "",
) {
	const numbers = records.versions
		.list()
		.map(({ name }) => Number(/^v(\d+)$/.exec(name)?.[1] ?? 1));
	const name = `v${Math.max(1, ...numbers) + 1}`;
	const root = basename(folder);
	const path = join("..", `${root}-${name}`).replaceAll("\\", "/");
	const ref = records.versions.get(from)?.ref;
	return {
		path,
		line: gitLine(
			"worktree",
			"add",
			path,
			"-b",
			`${root}-${name}`,
			...(ref ? [ref] : []),
		),
	};
}

/** How far the judges agree with themselves on the original: shown the other way round, or asked twice. */
function judgesLines(records: Records, n: number): string[] {
	const said = (Compare.stateOf(records, n)?.verdicts ?? []).flatMap(
		({ reading, selfCheck }) =>
			selfCheck?.agreement?.of
				? [
						`${reading} ${selfCheck.agreement.count} of ${selfCheck.agreement.of}${selfCheck.state === "fails" ? " (they contradict themselves: word it anew)" : ""}`,
					]
				: [],
	);
	return said.length
		? [`  the judges agree with themselves: ${said.join(" · ")}`]
		: [];
}

const rubricOfFile = (read: ExperimentFile, at: Date): Rubric => ({
	criteria: questionsOf(read),
	at: at.toISOString(),
});

/** A new experiment: its cases kept and split, its original pinned; the one that ran ends, its results stay. */
async function begun(
	context: VerbContext<Records>,
	{ path, read }: Plan,
	replays: number,
): Promise<{ experiment: FiledExperiment; changes: RubricChange[] }> {
	const { records, folder } = context;
	const { cases } = recordedCases(
		records,
		folder,
		read.workOn,
		read.cases,
		true,
	);
	const { tuning, test } = splitOf(records, cases);
	const original = await Versions.pinOriginal(
		Versions.at(context),
		read.original ?? "HEAD",
	);
	endRunning(records);
	const made = records.experiments.add(read.see, {
		file: { path, read },
		replays,
		cases: { tuning, ...(test ? { test } : {}) },
		versions: [original.name],
		rubric: rubricOfFile(read, context.clock()),
	});
	return { experiment: made as FiledExperiment, changes: [] };
}

function endRunning(records: Records, but?: number): void {
	for (const { n, state } of records.experiments.list())
		if (state !== "ended" && n !== but) records.experiments.state(n, "ended");
}

/** The same experiment, its file taken as it is now: questions changed are a new set, and asked again. */
function takenAgain(
	records: Records,
	{ n, setup }: FiledExperiment,
	{ path, read }: Plan,
	at: Date,
): { experiment: FiledExperiment; changes: RubricChange[] } {
	const rubric = rubricOfFile(read, at);
	const isSame = Bun.deepEquals(
		JSON.parse(JSON.stringify(rubric.criteria)),
		setup.rubric.criteria,
	);
	const taken: ExperimentSetup = {
		...setup,
		file: { path, read },
		...(isSame
			? {}
			: { rubric, rubrics: [...(setup.rubrics ?? [setup.rubric]), rubric] }),
	};
	records.experiments.setup(n, taken);
	records.experiments.question(n, read.see);
	if (runningExperiment(records)?.n !== n) {
		endRunning(records, n);
		records.experiments.state(n, "running");
	}
	return {
		experiment: records.experiments.get(n) as FiledExperiment,
		changes: isSame ? [] : (rubricsOf(taken).at(-1)?.changes ?? []),
	};
}
