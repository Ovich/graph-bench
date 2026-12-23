// What `/` takes (see-graph#D27, prototype p-find): a canonical address, `<graph_id>[/<run>[/<call>]]`, or a lab's
// address, read by `lab/` (call-labs#D15), read into where the page goes (calls#D21).
import { NOW_PLACE, type PageAddress } from "../attention";
import { isExperimentsAddress } from "../experiment";
import { EXPERIMENTS_ADDRESS, labOfTyped } from "../lab";
import { NOW_ADDRESS } from "./history-place";

/** The CLI's address of a version's replay: `v1/r12`, `original/r3`. */
const VERSION_REPLAY = /^(?:v\d+|original)\/r\d+$/;

type AddressReading = { goTo: PageAddress } | { problem: string };

/** What the page holds to tell an address that opens nothing: the shown graph's runs when it has read them all. */
export interface HeldPlaces {
	shownRuns?: { graphId: string; names: string[] };
}

export function addressFrom(
	typed: string,
	projectName: string,
	graphIds: string[],
	held: HeldPlaces = {},
): AddressReading {
	const parts = typed
		.trim()
		.replace(/^gbench:\/\//, "")
		.split("/")
		.filter(Boolean);
	if (parts[0] === projectName && parts.length > 1) parts.shift();
	if (parts.join("/") === EXPERIMENTS_ADDRESS) return { goTo: { lab: "" } };
	if (parts.join("/") === NOW_ADDRESS) return { goTo: NOW_PLACE };
	if (isExperimentsAddress(parts.join("/")))
		return { goTo: { lab: parts.join("/") } };
	const lab = labOfTyped(parts.join("/"));
	if (lab !== undefined) return { goTo: { lab } };
	const [graphId, run, call, ...rest] = parts;
	if (!graphId) return { problem: "type an address: <graph_id>/<run>" };
	// T127 (V2-24): the CLI's `v1/r12` names a replay without its experiment: said, the page's way to it named
	if (!graphIds.includes(graphId) && VERSION_REPLAY.test(parts.join("/")))
		return {
			problem: `${parts.join("/")} is the CLI's address of a version's replay: open its experiment (exp:<n>) and the version there`,
		};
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
