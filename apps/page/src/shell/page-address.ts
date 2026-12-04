// What `/` takes (see-graph#D27, prototype p-find): a canonical address or `<graph_id>[/<run>]`, read into where the page goes.
import type { PageAddress } from "../attention";

export type AddressReading = { goTo: PageAddress } | { problem: string };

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
	const [graphId, run, ...rest] = parts;
	if (!graphId) return { problem: "type an address: <graph_id>/<run>" };
	if (!graphIds.includes(graphId))
		return {
			problem: `no graph ${graphId} attached; attached: ${graphIds.join(", ") || "none"}`,
		};
	if (rest.length > 0)
		return { problem: `${typed.trim()}: an address is <graph_id>/<run>` };
	return { goTo: run ? { graphId, run } : { graphId } };
}
