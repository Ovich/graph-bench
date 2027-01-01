// What an experiment's file asks, held against the project as it opens or is read again: its steps, its questions, what its
// versions are measured from, the runs its list names. What replaying the cases needs is looked at once a line asks for
// some (`cases-checked.ts`). Every fault at once, each at its line.
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { ExperimentFile } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ExperimentSetup, Records, ScriptPlaces } from "../records";
import { VersionRefused, Versions } from "../versions";
import { type CaseToFill, runsOfList } from "./case-naming";
import { FROM_NO_MORE, readExperimentFile } from "./experiment-file";
import { Faults, faultyFile } from "./file-faults";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import { experimentAddress, stepText } from "./reading/experiment-state";
import { questionsOf } from "./reading/final-step";
import { stepsBetween } from "./recorded-steps";
import { reportBeside } from "./report";
import { storeLines, unservedText } from "./store-plan";

/** The newest runs of a graph its steps are read from. */
const RUNS_FOR_STEPS = 50;

export interface Plan {
	path: string;
	read: ExperimentFile;
	/** What a good answer holds, by case. */
	references?: Record<string, unknown>;
	/** The commit its versions are measured from. */
	original: string;
	/** The cases its list gives a run, to keep once the file is taken. */
	fills: CaseToFill[];
	/** What is no fault, and the agent's to weigh, each in a line. */
	told: string[];
}

export type Planned = { plan: Plan } | { refused: string; next: string[] };

export async function planOf(
	records: Records,
	folder: string,
	path: string,
	/** The experiment that goes on with this file: its original stays, whatever came since. */
	held?: Pick<ExperimentSetup, "original" | "rubric">,
	/** A graph's steps as its server draws them; none where no server answers. */
	stepsServed?: (graph: string) => Promise<readonly string[] | undefined>,
): Promise<Planned> {
	if (!existsSync(path)) return { refused: `no file ${path}`, next: [] };
	const { file, lines, unfilled, ...given } = readExperimentFile(
		readFileSync(path, "utf8"),
	);
	const faults = [
		...given.faults,
		// left out while none was ever asked; then one emptied is one lost
		...(held?.rubric.criteria.length ? unfilled : []),
	];
	if (!file) {
		const refused = faultyFile(path, faults);
		return faults.some(({ why }) => why.includes(FROM_NO_MORE))
			? {
					...refused,
					refused: [refused.refused, ...listToPaste(records, path)].join("\n"),
				}
			: refused;
	}
	const places = scriptPlacesOf(records, path);
	const read = withPrograms(file, places);
	const found = new Faults(read, lines, faults);
	await stepFaults(found, read, records, folder, stepsServed);
	questionFaults(found, read, places);
	const isStepKnown = !found.faults.length;
	const { fills, faults: ofRuns } = runsOfList({ records, folder }, read);
	// a step that isn't there ran in none of them: said once, at its own line
	for (const { name, why } of isStepKnown ? ofRuns : [])
		found.at("cases", why, name);
	const references = referencesOf(found, read, dirname(path));
	const named = Versions.refNamed(
		folder,
		held?.original ?? read.original ?? "HEAD",
	);
	if (!named) originalFault(found, read, held?.original);
	packagesFault(found, folder, named?.commit);
	if (found.faults.length) return faultyFile(path, found.faults);
	const questions = questionsOf(read);
	return {
		plan: {
			path,
			read,
			original: named?.commit ?? "",
			fills,
			...(references ? { references } : {}),
			told: [
				...found.facts,
				...(questions.length && questions.every(({ guardrail }) => guardrail)
					? [
							"nothing is asked under better: a version is only checked for getting worse, nothing says what it is to improve",
						]
					: []),
				...(named && !held ? twinLines(records, named.commit) : []),
				...(named && !held && !read.original
					? uncommittedLines(folder, path)
					: []),
				...storeLines(read, records),
			],
		},
	};
}

/** The list of the experiment this file opened before its cases were named, to stand in it in the place of `from:`. */
function listToPaste(records: Records, path: string): string[] {
	const opened = records.experiments
		.list()
		.find(({ setup }) => setup.file.path === path);
	const listed = Object.entries(opened?.setup.file.read.cases ?? {});
	return listed.length
		? [
				`the cases of ${experimentAddress(opened?.n ?? 0)}, to write there instead:`,
				"  cases:",
				...listed.map(
					([name, { run }]) =>
						`    ${name}: { shows: "…"${run ? `, run: ${run}` : ""} }`,
				),
			]
		: [];
}

/** What the versions would be measured from is not there. */
function originalFault(
	found: Faults,
	{ original }: ExperimentFile,
	pinned: string | undefined,
): void {
	if (pinned)
		found.at(
			"original",
			`${pinned.slice(0, 7)}, what it was measured from when it opened, is no longer in this repository`,
		);
	else if (original) found.at("original", `no branch or commit ${original}`);
	else found.at("work_on", "this folder has no commit yet to measure from");
}

/** The original is a version's own commit: the versions to come would be measured against that one. */
const twinLines = (records: Records, commit: string): string[] => {
	const twin = records.versions
		.list()
		.find(
			(each) => !each.original && Versions.isSameCommit(each.commit, commit),
		);
	return twin
		? [
				`the original is ${twin.name}'s own commit: versions would be measured against ${twin.name}; name another with original: <branch or commit>`,
			]
		: [];
};

/** The original is the last commit: what this folder holds beside it, the experiment's own file and its report aside. */
function uncommittedLines(folder: string, path: string): string[] {
	const { folder: root, uncommitted } = Versions.committedIn(folder);
	const own = relative(root, path).replaceAll("\\", "/");
	const beside = uncommitted.filter(
		(each) => each !== own && each !== reportBeside(own),
	);
	return beside.length
		? [
				`${Versions.uncommittedText(beside)}. The original is the last commit, without ${beside.length > 1 ? "them" : "it"}`,
			]
		: [];
}

/** Packages of a commit that nothing says how to install are a fault: no server would start in the bench's copy. */
function packagesFault(
	found: Faults,
	folder: string,
	commit: string | undefined,
): void {
	if (!commit) return;
	try {
		const lacking = Versions.packagesLacking(folder, commit);
		if (lacking) found.at("work_on", lacking);
	} catch (error) {
		if (!(error instanceof VersionRefused)) throw error;
		found.at("work_on", error.message);
	}
}

/**
 * The steps the file names, held against those recorded, whenever that was: one that ran in none may be new, so it is told,
 * unless the graph's server draws no such step (runs-cases-waves, rule 9): then no run can fill a case of it.
 * A graph nobody serves and nobody recorded is no graph.
 */
async function stepFaults(
	found: Faults,
	{ workOn, final }: ExperimentFile,
	records: Records,
	folder: string,
	stepsServed?: Parameters<typeof planOf>[4],
): Promise<void> {
	const { graph, step } = workOn;
	const runs = records.runs.list({ graphId: graph, limit: RUNS_FOR_STEPS });
	if (!step || !runs.length) found.atIf("work_on", unservedText(folder, graph));
	if (!step) return;
	if (final && final.graph !== graph)
		found.at(
			"final",
			`${stepText(final)} is in another graph than ${stepText(workOn)}: join the two in one small graph and record its runs`,
		);
	const tasks = runs.map((run) => records.state.tasksOf(run));
	const steps = new Set(tasks.flat().map((task) => task.node));
	steps.delete("__start__");
	const unknown = [step, ...(final ? [final.step] : [])].filter(
		(each) => !steps.has(each),
	);
	const served = unknown.length ? await stepsServed?.(graph) : undefined;
	if (served)
		for (const [line, each] of [
			["work_on", step],
			["final", final?.graph === graph ? final.step : undefined],
		] as const)
			if (each && !steps.has(each) && !served.includes(each))
				found.at(
					line,
					`${graph} has no step ${each}; its steps: ${served.join(", ")}`,
				);
	if (!runs.length) return;
	// its runs failed before any: one line for every step the file names
	if (!steps.size)
		found.facts.push(
			`no run recorded of ${graph} came to a step yet: ${[...new Set(unknown)].join(", ")} known by the file alone`,
		);
	else
		for (const each of new Set(unknown))
			found.facts.push(
				`${each} ran in nothing recorded of ${graph}; the steps that did: ${[...steps].join(", ")}`,
			);
	if (
		final &&
		final.step !== step &&
		!unknown.length &&
		!tasks.some((each) => stepsBetween(each, step, final.step))
	)
		found.facts.push(
			`${final.step} never ran after ${step} in what is recorded: what is improved there may never be seen at the end`,
		);
}

/** What is wrong with the checks and the readers, run on nothing. */
function questionFaults(
	found: Faults,
	read: ExperimentFile,
	places: ScriptPlaces,
): void {
	const { better, mustNotWorsen, atFinal } = read;
	const checked = [
		...better.map((each) => [["better"], each] as const),
		...mustNotWorsen.map((each) => [["must not worsen"], each] as const),
		...(atFinal?.better ?? []).map(
			(each) => [["at the final step", "better"], each] as const,
		),
		...(atFinal?.mustNotWorsen ?? []).map(
			(each) => [["at the final step", "must not worsen"], each] as const,
		),
	];
	for (const [[line, ...inside], { name, check, reader }] of checked) {
		const fault = check && Compare.checkFault(places, check);
		if (fault) found.at(line as string, fault, ...inside, name);
		// the file's own reader is said once, at its line
		const common = line === "at the final step" ? read.readAtFinal : read.read;
		const own =
			reader && reader !== common && Compare.readerFault(places, reader);
		if (own) found.at(line as string, own, ...inside, name, "read");
	}
	for (const [reader, line, ...inside] of [
		[read.read, "read"],
		[read.readAtFinal, "at the final step", "read"],
	] as const) {
		const fault = reader && Compare.readerFault(places, reader);
		if (fault) found.at(line, fault, ...inside);
	}
}

/** What each case should hold, by case, as the file it names says it. */
function referencesOf(
	found: Faults,
	{ references, cases }: ExperimentFile,
	folder: string,
): Record<string, unknown> | undefined {
	if (!references) return undefined;
	let held: unknown;
	try {
		held = Bun.YAML.parse(readFileSync(resolve(folder, references), "utf8"));
	} catch (error) {
		found.at("references", `${references}: ${(error as Error).message}`);
		return undefined;
	}
	if (typeof held === "object" && held !== null && !Array.isArray(held)) {
		const strangers = Object.keys(held).filter((name) => !(name in cases));
		if (strangers.length)
			found.at(
				"references",
				`${references}: ${strangers.join(", ")}: no such case under cases:`,
			);
		return held as Record<string, unknown>;
	}
	found.at("references", `${references}: what each case should hold, by case`);
	return undefined;
}

/** The references as their file holds them now, for a run already started. */
export function referencesNow(
	path: string,
	{ references }: ExperimentFile,
): Record<string, unknown> | undefined {
	if (!references) return undefined;
	try {
		return Bun.YAML.parse(
			readFileSync(resolve(dirname(path), references), "utf8"),
		) as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

/** Where no question is graded: that one can be, and what it tells more. */
export const noGradeLines = (file: ExperimentFile): string[] =>
	questionsOf(file).some(({ grader }) => grader === "single")
		? []
		: [
				"  none is graded: a grade 1 to 5 also says how good each version is, and by how much (grade: in gbench start --help)",
			];

/** The questions, a line for each step they are asked at where both have some: never read as the final step's alone. */
export function askedLines({
	better,
	mustNotWorsen,
	atFinal,
	workOn,
}: ExperimentFile) {
	const final = [...(atFinal?.better ?? []), ...(atFinal?.mustNotWorsen ?? [])];
	const namesOf = (questions: readonly { name: string }[]) =>
		questions.map(({ name }) => name).join(", ");
	const own = [
		...(better.length ? [`better: ${namesOf(better)}`] : []),
		...(mustNotWorsen.length
			? [`must not worsen: ${namesOf(mustNotWorsen)}`]
			: []),
	].join(" · ");
	return [
		...(own ? [`  ${final.length ? `at ${workOn.step}: ` : ""}${own}`] : []),
		...(final.length ? [`  at the final step: ${namesOf(final)}`] : []),
	];
}
