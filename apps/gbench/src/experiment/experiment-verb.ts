// `gbench experiment` (node-replay §3 experiment/, the prototype's CLI draft): the draft and its wizard, cases → versions
// → rubric → mandate → start, one step at a time, each closed by the person's ok in their words (`--ok '<their words>'`,
// SH-3), `--step` opening one again; then pause, continue, a budget changed, end, list.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	EXIT,
	type ExperimentMandate,
	type VerbAnswer,
	type VerbRequest,
	WIZARD_STEPS,
	type WizardStep,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { gbenchLine, roundLineOf } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, ExperimentSetup, Records } from "../records";
import { Replay } from "../replay";
import { DRAFT_LINE } from "./consts";
import { ExperimentRefused } from "./experiment-refused";
import {
	RUBRIC_FORM,
	type RubricReading,
	readRubric,
} from "./experiment-rubric";
import {
	nextLinesOf,
	okLineOf,
	setLineOf,
	stateMarkdown,
	stateText,
} from "./experiment-show";
import {
	experimentAddress,
	isStepSet,
	openStepOf,
	stateOf,
	versionsOf,
	withOriginalAlone,
} from "./experiment-state";
import { rubricChangesOf, rubricLines, rubricsOf } from "./rubric-history";

export type ExperimentContext = VerbContext<Records>;

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value : undefined;

/** The flags that set a step's part, by step. */
const PART_FLAGS: Record<Exclude<WizardStep, "start">, string[]> = {
	cases: ["cases", "test"],
	versions: ["versions"],
	rubric: ["rubric"],
	mandate: ["budget", "mandate"],
};

/** What experiment/ is given of compare/, which it never imports: what is wrong with a check, in this project (SH-1). */
export interface RubricChecks {
	faultOf: (recordsFolder: string, check: string) => string | undefined;
}

/** The nodes a rubric may name, read before the (synchronous) wizard when a rubric is given (NEW-2). */
type KnownNodes = RubricReading["graphNodes"];

export function experimentVerbOf(checks: RubricChecks) {
	return async (
		context: ExperimentContext,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		try {
			const knownNodes =
				request.flags.rubric === undefined
					? undefined
					: await knownNodesOf(context.records, request.args[0]);
			return experimentAnswer(context, request, checks, knownNodes);
		} catch (error) {
			if (error instanceof ExperimentRefused)
				return refused(context, "experiment", error.message, error.next);
			throw error;
		}
	};
}

/** The experiment a verb is about: `exp:<n>` named, else the open one. */
export function addressedExperiment(
	records: Records,
	typed: string | undefined,
): ExperimentRecord {
	const named = /^exp:(\d+)$/.exec(typed ?? "");
	const found = named
		? records.experiments.get(Number(named[1]))
		: records.experiments.open();
	if (!found)
		throw new ExperimentRefused(
			named ? `no experiment ${typed}` : "no experiment open",
			named ? ["gbench experiment --list"] : [DRAFT_LINE],
		);
	return found;
}

/** The draft's tuning cases' graph and its nodes; none when there is no draft with cases. */
async function knownNodesOf(
	records: Records,
	typed: string | undefined,
): Promise<KnownNodes> {
	const named = /^exp:(\d+)$/.exec(typed ?? "");
	const experiment = named
		? records.experiments.get(Number(named[1]))
		: records.experiments.open();
	const tag = experiment?.setup.cases?.tuning;
	return tag
		? Replay.graphNodes(records, Cases.tagged(records, tag))
		: undefined;
}

function experimentAnswer(
	context: ExperimentContext,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): VerbAnswer {
	const { flags } = request;
	if (flags.list === true) return listAnswer(context);
	const [first] = request.args;
	if (first !== undefined && !/^exp:\d+$/.test(first))
		return draftAnswer(context, first, request);
	const experiment = addressedExperiment(context.records, first);
	const address = experimentAddress(experiment.n);
	if (flags.reopen === true) return reopened(context, experiment);
	if (experiment.state === "ended")
		throw new ExperimentRefused(`${address} ended ${experiment.ended}`, [
			`gbench show ${address}`,
		]);
	if (flags.end === true) return moved(context, experiment, "ended");
	if (flags.pause === true) {
		if (experiment.state !== "running")
			throw new ExperimentRefused(
				`${address} is ${experiment.state}: only a running one pauses`,
				nextOf(context, experiment),
			);
		return moved(context, experiment, "paused");
	}
	if (flags.continue === true) {
		if (experiment.state !== "paused")
			throw new ExperimentRefused(
				`${address} is ${experiment.state}, not paused`,
				nextOf(context, experiment),
			);
		return moved(context, experiment, "running");
	}
	if (experiment.state !== "draft")
		return runningChanged(context, experiment, request, checks, knownNodes);
	return wizardAnswer(context, experiment, request, checks, knownNodes);
}

/** `experiment "<question>" --cases <tag> [--test <tag>] --why '<why>'`: the draft, its cases set; one open at a time. */
function draftAnswer(
	context: ExperimentContext,
	question: string,
	request: VerbRequest,
): VerbAnswer {
	const { records } = context;
	const open = records.experiments.open();
	if (open)
		throw new ExperimentRefused(
			`${experimentAddress(open.n)} is open (${open.state}): one at a time`,
			[`gbench experiment ${experimentAddress(open.n)} --end`],
		);
	const why = text(request.flags.why);
	if (!text(request.flags.cases) || !why)
		throw new ExperimentRefused(
			"a draft starts with its question, its cases and why",
			[DRAFT_LINE],
		);
	const setup = withCases(records, { oks: [] }, request);
	const experiment = records.experiments.add({ question, why, setup });
	return stateAnswer(
		context,
		experiment,
		`${experimentAddress(experiment.n)} drafted`,
	);
}

/** A draft's step set, opened again or closed with the person's ok, in that order when one command does several. */
function wizardAnswer(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): VerbAnswer {
	const { records } = context;
	const { flags } = request;
	const at = context.clock().toISOString();
	const settled = (of: ExperimentSetup) => withOriginalAlone(records, of, at);
	// opened again by hand, the step waits to be set
	let { setup } = experiment;
	if (!setup.versions) setup = settled(setup);
	const said: string[] = [];
	if (flags.ok !== undefined && !text(flags.ok))
		// NEW-3a: an empty ok closes nothing, said so
		throw new ExperimentRefused(
			"--ok takes the person's words, as they said them: none given",
			[okLineOf(experimentAddress(experiment.n))],
		);
	const ok = text(flags.ok);
	const named = text(flags.step);
	// with --ok, --step names the step the ok closes, opened again first when it was closed
	const isClosed = setup.oks.some((each) => each.step === named);
	const reopened = named && (!ok || isClosed) ? named : "";
	if (reopened) {
		setup = stepOpened(experiment, reopened as WizardStep);
		said.push(
			`step ${reopened} open again: its ok and the later ones dropped, their parts kept`,
		);
	}
	for (const step of WIZARD_STEPS.slice(0, -1) as Exclude<
		WizardStep,
		"start"
	>[]) {
		if (!PART_FLAGS[step].some((flag) => flags[flag] !== undefined)) continue;
		refuseClosedStep(experiment, setup, step);
		setup = partSet(context, setup, step, request, checks, knownNodes);
		said.push(`${step} set`);
	}
	if (flags.versions !== undefined) setup = settled(setup);
	const closed = ok
		? stepClosed(records, experiment, setup, {
				named: named || undefined,
				words: ok,
				at,
			})
		: undefined;
	if (closed) {
		setup = settled(closed.setup);
		said.push(
			closed.step === "start"
				? `started: the person's yes, “${ok}”`
				: `${closed.step} ok: “${ok}”`,
		);
		if (setup !== closed.setup)
			said.push("the original alone: each version joins with its first round");
	}
	if (!said.length) return stateAnswer(context, experiment, "nothing changed");
	records.experiments.setup(experiment.n, setup);
	// cases changed with why: the draft's own, said again
	const why = text(flags.why);
	if (flags.cases !== undefined && why)
		records.experiments.why(experiment.n, why);
	if (closed?.step === "start")
		records.experiments.state(experiment.n, "running");
	const now = records.experiments.get(experiment.n) as ExperimentRecord;
	return stateAnswer(
		context,
		now,
		`${experimentAddress(now.n)}: ${said.join(" · ")}`,
		closed?.step === "start" ? [SELF_CHECK_FIRST] : [],
	);
}

/** SK-1: after the start, the judges' self-check comes before the first comparison of two versions. */
const SELF_CHECK_FIRST =
	"once the round is in: gbench compare original original first (the judges' self-check), then gbench compare original <version>";

function refuseClosedStep(
	experiment: ExperimentRecord,
	setup: ExperimentSetup,
	step: Exclude<WizardStep, "start">,
): void {
	const open = openStepOf(setup);
	const address = experimentAddress(experiment.n);
	if (setup.oks.some((each) => each.step === step))
		throw new ExperimentRefused(
			`step ${step} of ${address} is closed with the person's ok`,
			[`gbench experiment ${address} --step ${step}`],
		);
	if (open !== step)
		throw new ExperimentRefused(
			`one step at a time: ${address} is at step ${open}`,
			open && open !== "start" ? [setLineOf(open)] : [okLineOf(address)],
		);
}

function partSet(
	context: ExperimentContext,
	setup: ExperimentSetup,
	step: Exclude<WizardStep, "start">,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): ExperimentSetup {
	switch (step) {
		case "cases":
			return withCases(context.records, setup, request);
		case "versions":
			return {
				...setup,
				versions: versionsNamed(
					context.records,
					String(request.flags.versions),
				),
			};
		case "rubric":
			return {
				...setup,
				rubric: rubricGiven(context, request, checks, knownNodes),
			};
		case "mandate":
			return { ...setup, mandate: mandateGiven(request) };
	}
}

/** The line as typed, every flag kept (FIX5 NEW-8), the tags made bare. */
function bareTagLineOf(
	request: VerbRequest,
	bare: (tag: string) => string,
): string {
	const flagWords = Object.entries(request.flags).flatMap(([name, value]) => {
		if (value === false) return [];
		if (value === true) return [`--${name}`];
		const isTag = name === "cases" || name === "test";
		return [`--${name}`, isTag ? bare(value) : value];
	});
	return gbenchLine("experiment", ...request.args, ...flagWords);
}

function withCases(
	records: Records,
	setup: ExperimentSetup,
	request: VerbRequest,
): ExperimentSetup {
	const tuning = text(request.flags.cases);
	const test = text(request.flags.test);
	if (!tuning)
		throw new ExperimentRefused("--cases <tag>: the tuning cases' tag", [
			setLineOf("cases"),
		]);
	// SH-4: a tag, not the address that shows it
	const bare = (tag: string) => tag.replace(/^tag:/, "");
	const prefixed = [tuning, test].find((tag) => tag?.startsWith("tag:"));
	if (prefixed)
		throw new ExperimentRefused(
			`${prefixed}: --cases and --test take the bare tag, ${bare(prefixed)}`,
			[bareTagLineOf(request, bare)],
		);
	for (const tag of [tuning, ...(test ? [test] : [])])
		if (!Cases.tagged(records, tag).length)
			throw new ExperimentRefused(`no cases tagged ${tag}`, [
				`gbench lab --from-runs <graph_id> --node <node> --tag ${tag}`,
			]);
	if (test === tuning)
		throw new ExperimentRefused(
			"the test cases are kept apart: another tag than the tuning ones",
			[setLineOf("cases")],
		);
	return { ...setup, cases: { tuning, ...(test ? { test } : {}) } };
}

/** `--versions original,v2`: each a version known, the pinned original among them. */
export function versionsNamed(records: Records, typed: string): string[] {
	const names = [
		...new Set(
			typed
				.split(",")
				.map((each) => each.trim())
				.filter(Boolean),
		),
	];
	for (const name of names)
		if (!records.versions.get(name))
			throw new ExperimentRefused(`no version ${name}`, [
				"gbench version list",
			]);
	if (!names.some((name) => records.versions.get(name)?.original))
		throw new ExperimentRefused(
			"the pinned original is compared too: name it",
			records.versions.list().some((each) => each.original)
				? [setLineOf("versions")]
				: ["gbench version pin <ref>"],
		);
	return names;
}

function rubricGiven(
	context: ExperimentContext,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): ExperimentSetup["rubric"] {
	if (request.inputText === undefined)
		throw new ExperimentRefused(`--rubric <file|->: ${RUBRIC_FORM}`, [
			setLineOf("rubric"),
		]);
	const { recordsFolder } = context.records.project;
	const read = readRubric(request.inputText, context.clock().toISOString(), {
		readFile: (path) => readFileSync(resolve(context.folder, path), "utf8"),
		checkFault: (check) => checks.faultOf(recordsFolder, check),
		...(knownNodes ? { graphNodes: knownNodes } : {}),
	});
	if ("refused" in read)
		throw new ExperimentRefused(`rubric refused: ${read.refused}`, [
			setLineOf("rubric"),
		]);
	const why = text(request.flags.why);
	return why && !read.rubric.why ? { ...read.rubric, why } : read.rubric;
}

/** `--budget <dollars> --why '<why>'`, or `--mandate <file|->` holding `{ "budget", "why" }`. */
function mandateGiven(request: VerbRequest): ExperimentMandate {
	let given: { budget?: unknown; why?: unknown } = {
		budget:
			request.flags.budget === undefined
				? undefined
				: Number(request.flags.budget),
		why: text(request.flags.why),
	};
	if (request.flags.mandate !== undefined) {
		try {
			given = JSON.parse(request.inputText ?? "");
		} catch {
			throw new ExperimentRefused(
				'--mandate <file|->: { "budget": <dollars>, "why": "<why>" }',
				[setLineOf("mandate")],
			);
		}
	}
	const { budget, why } = given;
	// SH-5: 0 is a $0 experiment; a paid send is then refused as over budget
	if (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0)
		throw new ExperimentRefused(
			"budget: dollars, 0 or more, across the experiment's samples, both sides (0: nothing paid is sent)",
			[setLineOf("mandate")],
		);
	return { budget, ...(typeof why === "string" && why.trim() ? { why } : {}) };
}

/**
 * `--ok '<their words>'` (SH-3): the person's ok on the open step (`--step` may name it), its part set, closed with their
 * words; versions left to their default are fixed as they are now. A step's name alone is not words.
 */
function stepClosed(
	records: Records,
	experiment: ExperimentRecord,
	setup: ExperimentSetup,
	{ named, words, at }: { named?: string; words: string; at: string },
): { setup: ExperimentSetup; step: WizardStep } {
	const address = experimentAddress(experiment.n);
	const open = openStepOf(setup);
	if (WIZARD_STEPS.includes(words.trim() as WizardStep))
		throw new ExperimentRefused(
			`--ok takes the person's words, as they said them; the step is the open one (${open}), or --step`,
			[okLineOf(address)],
		);
	if (!open || (named !== undefined && named !== open))
		throw new ExperimentRefused(
			`${address} is at step ${open ?? "none"}${named ? `, not ${named}` : ""}`,
			[okLineOf(address)],
		);
	if (!isStepSet(records, setup, open))
		throw new ExperimentRefused(
			open === "start"
				? `${address} is not complete: ${WIZARD_STEPS.filter((each) => !isStepSet(records, setup, each)).join(", ")} missing`
				: `step ${open} is not set`,
			open === "start" ? [`gbench show ${address}`] : [setLineOf(open)],
		);
	const versions = versionsOf(records, setup);
	const isVersions = open === "versions";
	const ok = {
		step: open,
		at,
		words: words.trim(),
		...(isVersions ? { versions: versions.length } : {}),
	};
	return {
		step: open,
		setup: {
			...setup,
			...(isVersions ? { versions } : {}),
			oks: [...setup.oks, ok],
		},
	};
}

/** `--step <step>`: a closed step open again; its ok and every later one dropped, the parts kept. */
function stepOpened(
	experiment: ExperimentRecord,
	typed: WizardStep,
): ExperimentSetup {
	const at = WIZARD_STEPS.indexOf(typed);
	const address = experimentAddress(experiment.n);
	if (
		at < 0 ||
		typed === "start" ||
		!experiment.setup.oks.some((each) => each.step === typed)
	)
		throw new ExperimentRefused(
			`--step opens a closed step again: ${
				experiment.setup.oks
					.map((each) => each.step)
					.filter((each) => each !== "start")
					.join(", ") || "none closed yet"
			}`,
			[`gbench show ${address}`],
		);
	return {
		...experiment.setup,
		oks: experiment.setup.oks.filter(
			(each) => WIZARD_STEPS.indexOf(each.step) < at,
		),
	};
}

/**
 * Running: `--rubric <file> --why` proposes a rubric, the person's `--ok` puts it in force, `--rubric keep --ok` is their no;
 * with both in one line they asked for it themselves. A comparison stays with the rubric that judged it.
 */
function rubricChanged(
	context: ExperimentContext,
	{ n, setup }: ExperimentRecord,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): VerbAnswer {
	const { rubric: typed, ok } = request.flags;
	const words = text(ok);
	const held = rubricsOf(setup);
	const changed = (next: Partial<ExperimentSetup>, said: string) => {
		const { experiments } = context.records;
		experiments.setup(n, { ...setup, proposal: undefined, ...next });
		return stateAnswer(context, experiments.get(n) as ExperimentRecord, said);
	};
	const at = context.clock().toISOString();
	if (typed === "keep" && setup.proposal && words) {
		const no = { rubric: setup.proposal, words, at, held: held.length };
		return changed(
			{ turnedDown: [...(setup.turnedDown ?? []), no] },
			`the rubric stays as it is: “${words}”`,
		);
	}
	const given =
		typed === undefined || typed === "keep"
			? setup.proposal
			: rubricGiven(context, request, checks, knownNodes);
	const wrong =
		typed === "keep" || !given
			? "--rubric keep --ok '<their words>' is the person's no to a proposed rubric"
			: !rubricChangesOf(setup.rubric, given).length
				? "nothing changes: the rubric given is the one in force"
				: !given.why && "a rubric changes with why: --why '<why>'";
	if (wrong || !given)
		throw new ExperimentRefused(wrong || "", ["gbench show '@exp' --rubrics"]);
	if (!words)
		return changed(
			{ proposal: given },
			"a change of the rubric proposed: nothing changes before the person's yes; show them both (gbench show '@exp' --rubrics)",
		);
	const proposed = typed === undefined ? { proposed: given.at } : {};
	return changed(
		{ rubric: given, rubrics: [...held, { ...given, at, words, ...proposed }] },
		`rubric ${held.length + 1} in force from the next comparison on: “${words}”`,
	);
}

/** Running: the budget changes with why, the rubric with the person's yes; its cases stay, a version joins with a round. */
function runningChanged(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	request: VerbRequest,
	checks: RubricChecks,
	knownNodes: KnownNodes,
): VerbAnswer {
	const address = experimentAddress(experiment.n);
	const { flags } = request;
	if (flags.budget !== undefined || flags.mandate !== undefined) {
		if (!text(flags.why))
			throw new ExperimentRefused(
				"a budget changed while running is the person's: --why '<their words>'",
				["gbench experiment --budget <dollars> --why '<their words>'"],
			);
		const mandate = {
			...mandateGiven(request),
			changed: context.clock().toISOString(),
		};
		context.records.experiments.setup(experiment.n, {
			...experiment.setup,
			mandate,
		});
		const now = context.records.experiments.get(
			experiment.n,
		) as ExperimentRecord;
		return stateAnswer(
			context,
			now,
			`${address}: budget now ${moneyText(mandate.budget)}`,
		);
	}
	if (flags.rubric !== undefined || (flags.ok && experiment.setup.proposal))
		return rubricChanged(context, experiment, request, checks, knownNodes);
	const parts = Object.values(PART_FLAGS)
		.flat()
		.filter((flag) => flags[flag] !== undefined);
	if (parts.length || flags.ok !== undefined || flags.step !== undefined)
		throw new ExperimentRefused(
			`${address} started: its cases are fixed, end it and draft another to change them; the rubric changes with --rubric <file> --why '<why>', a version joins with its first round`,
			[
				roundLineOf(experiment.setup.cases?.tuning, "<version>"),
				`gbench experiment ${address} --end`,
			],
		);
	return stateAnswer(context, experiment, "");
}

/** `--reopen`: an ended experiment running again, its samples, comparisons and decisions kept; one open at a time. */
function reopened(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): VerbAnswer {
	const address = experimentAddress(experiment.n);
	if (experiment.state !== "ended")
		throw new ExperimentRefused(
			`${address} is ${experiment.state}: only an ended one reopens`,
			nextOf(context, experiment),
		);
	const open = context.records.experiments.open();
	if (open)
		throw new ExperimentRefused(
			`${experimentAddress(open.n)} is open: one experiment at a time; end it first`,
			[`gbench experiment ${experimentAddress(open.n)} --end`],
		);
	return moved(context, experiment, "running");
}

function moved(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	state: "ended" | "paused" | "running",
): VerbAnswer {
	context.records.experiments.state(experiment.n, state);
	const now = context.records.experiments.get(experiment.n) as ExperimentRecord;
	const words = {
		ended: "ended",
		paused: "paused: nothing is sent until --continue",
		running: experiment.state === "ended" ? "reopened" : "continues",
	}[state];
	return stateAnswer(context, now, `${experimentAddress(now.n)} ${words}`);
}

function listAnswer(context: ExperimentContext): VerbAnswer {
	const { records } = context;
	const states = records.experiments
		.list()
		.map((each) => stateOf(records, each));
	return answerOf(
		context,
		"experiment",
		states.length
			? states
					.map(
						(each) =>
							`${each.address} ${each.phase} · ${moneyText(each.spent)}${each.mandate ? ` of ${moneyText(each.mandate.budget)}` : ""} · "${each.question}"`,
					)
					.join("\n")
			: "no experiments yet",
		states.length ? [`gbench show ${states[0]?.address}`] : [DRAFT_LINE],
		EXIT.done,
		{ experiments: states },
	);
}

function nextOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] {
	return nextLinesOf(stateOf(context.records, experiment));
}

function stateAnswer(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	head: string,
	moreNext: string[] = [],
): VerbAnswer {
	const state = stateOf(context.records, experiment);
	return answerOf(
		context,
		"experiment",
		[
			...(head ? [head] : []),
			stateText(state, context.records.project.recordsFolder),
		].join("\n"),
		[...nextLinesOf(state), ...moreNext],
		EXIT.done,
		{ experiment: state },
	);
}

/** `show '@exp' | '@draft' | exp:<n> [--md]`: the experiment as the page shows it; `--md` to paste into the chat. */
export function showExperimentAnswer(
	context: ExperimentContext,
	typed: string,
	/** As markdown or not, or its rubrics alone. */
	as: boolean | "rubrics",
): VerbAnswer {
	try {
		const experiment = addressedExperiment(
			context.records,
			typed.startsWith("@") ? undefined : typed,
		);
		if (typed === "@draft" && experiment.state !== "draft")
			throw new ExperimentRefused(
				`${experimentAddress(experiment.n)} started: no draft open`,
				["gbench show '@exp'"],
			);
		const state = stateOf(context.records, experiment);
		return answerOf(
			context,
			"show",
			as === "rubrics"
				? rubricLines(state, (n) =>
						context.records.comparisons
							.of(experiment.n)
							.filter((each) => (each.setup.rubric ?? 1) === n)
							.map((each) => `compare:${each.n}`)
							.join(", "),
					).join("\n")
				: as === true
					? stateMarkdown(state)
					: stateText(state, context.records.project.recordsFolder),
			nextLinesOf(state),
			EXIT.done,
			{ experiment: state },
		);
	} catch (error) {
		if (error instanceof ExperimentRefused)
			return refused(context, "show", error.message, error.next);
		throw error;
	}
}
