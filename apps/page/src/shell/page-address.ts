// What `/` takes (see-graph#D27, prototype p-find): a canonical address, `<graph_id>[/<run>[/<call>]]`, or a lab's
// address, read by `lab/` (call-labs#D15), read into where the page goes (calls#D21).
import type { PageAddress } from "../attention";
import { isExperimentsAddress } from "../experiment";
import { EXPERIMENTS_ADDRESS, labOfTyped } from "../lab";

/** The CLI's address of a version's replay: `v1/r12`, `original/r3`. */
const VERSION_REPLAY = /^(?:v\d+|original)\/r\d+$/;

type AddressReading = { goTo: PageAddress } | { problem: string };

/** What a person types for the Runs page, and its address says. */
export const RUNS_ADDRESS = "runs";

/** Agent feedback's. */
export const FEEDBACK_ADDRESS = "feedback";

export function addressFrom(
	typed: string,
	projectName: string,
	graphIds: string[],
): AddressReading {
	const parts = typed
		.trim()
		.replace(/^gbench:\/\//, "")
		.split("/")
		.filter(Boolean);
	if (parts[0] === projectName && parts.length > 1) parts.shift();
	if (parts.join("/") === RUNS_ADDRESS && !graphIds.includes(RUNS_ADDRESS))
		return { goTo: { runs: true } };
	if (
		parts.join("/") === FEEDBACK_ADDRESS &&
		!graphIds.includes(FEEDBACK_ADDRESS)
	)
		return { goTo: { feedback: true } };
	if (parts.join("/") === EXPERIMENTS_ADDRESS) return { goTo: { lab: "" } };
	if (isExperimentsAddress(parts.join("/")))
		return { goTo: { lab: parts.join("/") } };
	const lab = labOfTyped(parts.join("/"));
	if (lab !== undefined) return { goTo: { lab } };
	// a graph's id may hold a `/` of its own
	const named = graphIds.find(
		(id) => id.includes("/") && `${parts.join("/")}/`.startsWith(`${id}/`),
	);
	const [graphId, run, call, ...rest] = named
		? [named, ...parts.slice(named.split("/").length)]
		: parts;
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
	if (call && run) return { goTo: { graphId, run, call } };
	return { goTo: run ? { graphId, run } : { graphId } };
}
