// What `/` takes (see-graph#D27, prototype p-find): a canonical address, `<graph_id>[/<run>[/<call>]]`, a lab's address, read by `lab/` (call-labs#D15), a comparison's, `compare:<n>[/<pair>]`, or an experiment's, `exp:<n>` and `@exp`, read into where the page goes (calls#D21).
import type {
	ComparisonDetail,
	ExperimentComparisons,
	ExperimentSummary,
	LabDetail,
} from "@graph-bench/contracts";
import type { LabPlace, PageAddress } from "../attention";
import { comparisonOfTyped, labOfTyped } from "../lab";
import { readJson } from "../lib/read-json";

/** What only the bench can tell: that a comparison, a variant or a version of the experiment shown is there. */
type AddressCheck =
	| { comparison: number }
	| { variant: string }
	| { version: string };
type AddressReading =
	| {
			goTo: PageAddress;
			check?: AddressCheck;
			/** What was read, where the address alone does not say it: `v7 of exp:9`. */
			said?: string;
	  }
	| { problem: string };

/** What the page holds to tell an address that opens nothing: the labs outside experiments, and the shown graph's runs when it has read them all. */
export interface HeldPlaces {
	labsOutside: string[];
	shownRuns?: { graphId: string; names: string[] };
}

export function addressFrom(
	typed: string,
	projectName: string,
	graphIds: string[],
	experiments: ExperimentSummary[],
	held: HeldPlaces = { labsOutside: [] },
	/** The experiment shown, or open: `v7` and `original` are its versions. */
	current?: string,
): AddressReading {
	const parts = typed
		.trim()
		.replace(/^gbench:\/\//, "")
		.split("/")
		.filter(Boolean);
	if (parts[0] === projectName && parts.length > 1) parts.shift();
	// whose comparison it is the page reads from the comparison itself
	const comparison = comparisonOfTyped(parts.join("/"));
	if (comparison)
		return {
			goTo: { lab: "", comparison },
			check: { comparison: comparison.n },
		};
	const [version, ...after] = parts;
	if (current && after.length === 0 && /^(v\d+|original)$/.test(version ?? ""))
		return {
			goTo: { lab: "", experiment: current },
			check: { version: version ?? "" },
		};
	const experiment = experimentAddressed(parts, experiments);
	if (experiment) return experiment;
	const lab = labOfTyped(parts.join("/"));
	if (lab !== undefined) {
		const sentIn = experiments.find((each) => each.labs.includes(lab));
		if (!sentIn && !held.labsOutside.includes(lab))
			return {
				problem: `no lab ${lab} in this project`,
			};
		const variant = /^v:([^/]+)/.exec(parts.join("/"))?.[1];
		return {
			goTo: sentIn ? { lab: "", experiment: sentIn.id } : { lab },
			...(variant ? { check: { variant } } : {}),
		};
	}
	const [graphId, run, call, ...rest] = parts;
	if (!graphId) return { problem: "type an address: <graph_id>/<run>" };
	if (!graphIds.includes(graphId))
		return {
			problem: `no graph ${graphId} attached; attached: ${graphIds.join(", ") || "none"}`,
		};
	if (rest.length > 0 || (call !== undefined && !/^\d{4}$/.test(call)))
		return {
			problem: `${typed.trim()}: an address is <graph_id>/<run>/<call>, a call as 0001`,
		};
	if (
		run &&
		held.shownRuns?.graphId === graphId &&
		!held.shownRuns.names.includes(run)
	)
		return { problem: `no run ${run} in ${graphId}` };
	if (call && run) return { goTo: { graphId, run, call } };
	return { goTo: run ? { graphId, run } : { graphId } };
}

/** `exp:<n>`, or `@exp` for the open one (else the newest): the Experiments screen at it; undefined for any other address. */
function experimentAddressed(
	parts: string[],
	experiments: ExperimentSummary[],
): AddressReading | undefined {
	const [first, ...rest] = parts;
	if (first !== "@exp" && !first?.startsWith("exp:")) return undefined;
	if (rest.length > 0)
		return {
			problem: `${parts.join("/")}: an experiment's address is exp:<n>`,
		};
	if (first === "@exp")
		return experiments.length > 0
			? { goTo: { lab: "" } }
			: { problem: "no experiment yet" };
	return experiments.some((each) => each.id === first)
		? { goTo: { lab: "", experiment: first } }
		: {
				problem: `no experiment ${first}; the project has: ${experiments.map((each) => each.id).join(", ") || "none"}`,
			};
}

/** The one read an address asks for, made when it is entered: a version is opened, what is not there is said. */
export async function checkedAddress(
	reading: AddressReading,
): Promise<AddressReading> {
	if (!("goTo" in reading) || !reading.check) return reading;
	const { check } = reading;
	const goTo = reading.goTo as LabPlace;
	if ("comparison" in check) {
		const read = await readJson<ComparisonDetail>(
			`/api/comparisons/${check.comparison}`,
		);
		if ("problem" in read)
			return { problem: `no comparison compare:${check.comparison}` };
		const pair = goTo.comparison?.pair;
		// its pairs are there once it ended, and while its judges are at work
		return pair === undefined ||
			read.value.pairs.length === 0 ||
			read.value.pairs.some(({ n }) => n === pair)
			? { goTo }
			: { problem: `no pair ${pair} in compare:${check.comparison}` };
	}
	if ("variant" in check) {
		const lab = check.variant.replace(/-\d+$/, "");
		const read = await readJson<LabDetail>(
			`/api/labs/${encodeURIComponent(lab)}`,
		);
		const round =
			"value" in read
				? read.value.rounds.findLast(({ variant }) => variant === check.variant)
				: undefined;
		return round
			? {
					goTo: {
						...goTo,
						round: { variant: round.variant, round: round.round },
					},
				}
			: { problem: `no version v:${check.variant} in lab ${lab}` };
	}
	const read = await readJson<ExperimentComparisons>(
		`/api/experiments/${encodeURIComponent(goTo.experiment ?? "")}/comparisons`,
	);
	const found =
		"value" in read
			? read.value.versions.find(({ key, number }) =>
					check.version === "original"
						? key === "original"
						: `v${number}` === check.version,
				)
			: undefined;
	// the variant opens its version; which round of it, the screen reads from the version
	return found
		? {
				goTo: { ...goTo, round: { variant: found.variant, round: 0 } },
				said: `${check.version} of ${goTo.experiment}`,
			}
		: { problem: `no ${check.version} in ${goTo.experiment}` };
}
