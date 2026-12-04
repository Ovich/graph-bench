// What `/` takes (see-graph#D27, prototype p-find): a canonical address, `<graph_id>[/<run>[/<call>]]`, or `lab:<name>` / `v:<variant>` (call-labs#D15), read into where the page goes (calls#D21).
import type { PageAddress } from "../attention";
import { labAddressOf, labOfTyped } from "../lab";

type AddressReading = { goTo: PageAddress } | { problem: string };

export function addressFrom(
	typed: string,
	projectName: string,
	graphIds: string[],
): AddressReading {
	const lab = labOfTyped(typed);
	if (lab !== undefined) return { goTo: { graphId: labAddressOf(lab) } };
	const parts = typed
		.trim()
		.replace(/^gbench:\/\//, "")
		.split("/")
		.filter(Boolean);
	if (parts[0] === projectName && parts.length > 1) parts.shift();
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
	if (call && run) return { goTo: { graphId, run, call } };
	return { goTo: run ? { graphId, run } : { graphId } };
}
