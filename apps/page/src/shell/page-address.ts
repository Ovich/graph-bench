// What `/` takes (see-graph#D27, prototype p-find): a canonical address, `<graph_id>[/<run>[/<call>]]`, a lab's address, read by `lab/` (call-labs#D15), a comparison's, `compare:<n>[/<pair>]`, or an experiment's, `exp:<n>` and `@exp`, read into where the page goes (calls#D21).
import type { ExperimentSummary } from "@graph-bench/contracts";
import type { PageAddress } from "../attention";
import { comparisonOfTyped, labOfTyped } from "../lab";

type AddressReading = { goTo: PageAddress } | { problem: string };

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
): AddressReading {
	const parts = typed
		.trim()
		.replace(/^gbench:\/\//, "")
		.split("/")
		.filter(Boolean);
	if (parts[0] === projectName && parts.length > 1) parts.shift();
	// whose comparison it is the page reads from the comparison itself
	const comparison = comparisonOfTyped(parts.join("/"));
	if (comparison) return { goTo: { lab: "", comparison } };
	const experiment = experimentAddressed(parts, experiments);
	if (experiment) return experiment;
	const lab = labOfTyped(typed);
	if (lab !== undefined) {
		const sentIn = experiments.find((each) => each.labs.includes(lab));
		if (!sentIn && !held.labsOutside.includes(lab))
			return {
				problem: `no lab ${lab} in this project`,
			};
		return { goTo: sentIn ? { lab: "", experiment: sentIn.id } : { lab } };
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
