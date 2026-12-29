// Runs given to an experiment's cases (runs-page, Cases are named): by `gbench case`, or by a case's `run:` in the file.
// Nothing else fills one. A name is its graph's: what an earlier experiment filled is filled in the next that lists it.
import type { CaseAsked, ExperimentFile } from "@graph-bench/contracts";
import { type RunAsCase, runAsCase } from "../cases";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import {
	type CaseRecord,
	type ExperimentRecord,
	isListedIn,
	type Records,
} from "../records";
import { experimentAddress, originalIn } from "./experiment-state";

type Context = Pick<VerbContext<Records>, "records" | "folder">;
type Listing = Pick<ExperimentFile, "workOn" | "cases">;

/** `support/r41` under the name it is to fill. */
export interface RunNamed {
	name: string;
	run: string;
}

/** A case with what its run gives it, still to be kept. */
export interface CaseToFill {
	made: Omit<CaseRecord, "added">;
	/** How many times the step called a model in the run, where more than once: the last is taken. */
	times?: number;
}

/** The runs a line names, all taken or none: with a fault, nothing is to be kept. */
export interface Filling {
	fills: CaseToFill[];
	faults: { name: string; why: string }[];
}

const RUN_ADDRESS = /^([^/\s]+)\/([^/\s]+)$/;

export const runAddressOf = ({
	graph,
	sourceRun,
}: Pick<CaseRecord, "graph" | "sourceRun">): string => `${graph}/${sourceRun}`;

export const caseLine = (name = "<name>", run = "<graph>/<run>"): string =>
	gbenchLine("case", name, run);

/** What a name of this graph was filled with, whichever of its steps it was for. */
const filledWith = (
	records: Records,
	graph: string,
	name: string,
): CaseRecord | undefined => records.cases.ofGraph(graph, name)[0];

/** `v1 in exp:7`: who ran on a case first, which holds it to its run; none while nobody did, or only before it was started over. */
function ranOn(
	records: Records,
	graph: string,
	name: string,
): string | undefined {
	for (const experiment of records.experiments.list().toReversed()) {
		const { n, setup } = experiment;
		if (setup.file.read.workOn.graph !== graph) continue;
		const version =
			records.experiments
				.heldEver(n)
				.find(
					({ caseName, k }) =>
						caseName === name && k > (setup.startedOver?.replays[name] ?? 0),
				)?.version ??
			Object.entries(setup.asked ?? {}).find(([, { waves, confirm = [] }]) =>
				[...waves, ...confirm].some(({ cases }) => cases.includes(name)),
			)?.[0];
		if (version)
			return `${version === originalIn(records, experiment) ? "the original" : version} in ${experimentAddress(n)}`;
	}
	return undefined;
}

/** Held by the open experiment's original and nobody else: a reset frees it. */
const isOpenAlone = (records: Records, by: string): boolean => {
	const open = records.experiments.running();
	return (
		open !== undefined &&
		open.setup.versions.length <= 1 &&
		by === `the original in ${experimentAddress(open.n)}`
	);
};

/** What these runs make of these cases, each held against the list and against what its name has already. */
export function runsNamed(
	{ records, folder }: Context,
	{ workOn, cases }: Listing,
	named: readonly RunNamed[],
): Filling {
	const { graph, step = graph } = workOn;
	const fills: CaseToFill[] = [];
	const faults: Filling["faults"] = [];
	const nameOfRun = new Map(
		Object.keys(cases).flatMap((name) => {
			const its = filledWith(records, graph, name);
			return its ? [[its.sourceRun, name] as const] : [];
		}),
	);
	for (const { name, run: address } of named) {
		const fill = (): CaseToFill | string | undefined => {
			if (!(name in cases))
				return `not in the file's list: ${Object.keys(cases).join(", ") || "it is empty"}`;
			const [, ofGraph, run = ""] = RUN_ADDRESS.exec(address) ?? [];
			if (!ofGraph) return `${address} is no run: ${graph}/<run>`;
			if (ofGraph !== graph)
				return `${address} is a run of ${ofGraph}, and the experiment works on ${graph}`;
			const taken = nameOfRun.get(run);
			if (taken && taken !== name)
				return `${address} is ${taken}'s already: a run fills one case`;
			const held = filledWith(records, graph, name);
			if (held?.sourceRun === run && held.node === step) return undefined;
			const by =
				held && held.sourceRun !== run
					? ranOn(records, graph, name)
					: undefined;
			if (held && by)
				return `filled by ${runAddressOf(held)}, and ${by} ran on it: another run is another case, with a name of its own${isOpenAlone(records, by) ? `; or, before any version is tried, ${gbenchLine("try", "original", "--reset")} first` : ""}`;
			const recorded = records.runs.get({ graphId: graph, name: run });
			if (!recorded) return `there is no run ${address}`;
			const read: RunAsCase = runAsCase(records, folder, workOn, recorded);
			if ("why" in read) return `${address} can't be replayed: ${read.why}`;
			nameOfRun.set(run, name);
			const { made, times } = read;
			return { made: { ...made, name }, ...(times ? { times } : {}) };
		};
		const filled = fill();
		if (typeof filled === "string") faults.push({ name, why: filled });
		else if (filled) fills.push(filled);
	}
	return { fills, faults };
}

/** The runs a file's list says, and those its names have from another step of the graph; refused where file and command differ. */
export function runsOfList(context: Context, listing: Listing): Filling {
	const { records } = context;
	const { graph, step = graph } = listing.workOn;
	const faults: Filling["faults"] = [];
	const named = Object.entries(listing.cases).flatMap(
		([name, { run }]): RunNamed[] => {
			const its = records.cases.ofGraph(graph, name);
			const [held] = its;
			const heldRun = held && runAddressOf(held);
			if (run && heldRun && run !== heldRun) {
				faults.push({
					name,
					why: `run: ${run} here, and it is filled by ${heldRun}: write that one, or give it this one with ${caseLine(name, run)}, or give this one a name of its own`,
				});
				return [];
			}
			// filled for this very step: nothing to read again
			if (its.some(({ node }) => node === step)) return [];
			const address = run ?? heldRun;
			return address ? [{ name, run: address }] : [];
		},
	);
	const read = runsNamed(context, listing, named);
	return { fills: read.fills, faults: [...faults, ...read.faults] };
}

export const casesKept = (
	records: Records,
	fills: readonly CaseToFill[],
): void => {
	for (const { made } of fills) records.cases.fill(made);
};

/** `the file says run: support/r41`: a case the command can't fill, as its line holds another run. */
export const runInFile = (
	{ run }: CaseAsked,
	named: string,
): string | undefined =>
	run && run !== named
		? `its line in the file says run: ${run}: change it there, or take it out`
		: undefined;

/**
 * `refund-refused is filled since exp:7, by support/r41, on 9b81f20`: the cases an earlier experiment listed too, each
 * with its run, a line each.
 */
export function filledBeforeLines(
	records: Records,
	{ n, setup }: ExperimentRecord,
): string[] {
	const { workOn, cases } = setup.file.read;
	const earlier = records.experiments
		.list()
		.filter(
			(each) =>
				each.n < n && each.setup.file.read.workOn.graph === workOn.graph,
		)
		.toReversed();
	const lines = Object.keys(cases).flatMap((name) => {
		const found = records.cases.get(n, name);
		const since =
			found && earlier.find((each) => isListedIn(each.setup.file.read)(name));
		if (!since) return [];
		const { commit = "" } =
			records.runs.factsOf({ graphId: found.graph, name: found.sourceRun }) ??
			{};
		const [sha] = /^[0-9a-f]{7}/.exec(commit) ?? [];
		return [
			`${name}: filled since ${experimentAddress(since.n)}, by ${runAddressOf(found)}${sha ? `, on ${sha}` : ""}`,
		];
	});
	return lines.length
		? [...lines, "for a fresh run of one, give it another name"]
		: [];
}
