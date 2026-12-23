// What one browser history entry holds, and the URL's hash says: the page's place and, off the Experiments screen, its
// tool (call-labs#D36). A reload, Back or a typed address reads it back, so the screen lands where the hash says
// (experience-fixes#D16, v2-F14). A graph's place is written as the address bar says it, `<graph>/<run>/<call>?tool=<tool>`
// (L-5): the run shown is in it even when the page chose it, so a reload keeps the run.
import {
	isLabPlace,
	isNowPlace,
	NOW_PLACE,
	type PageAddress,
} from "../attention";
import { isExperimentsAddress } from "../experiment";
import { EXPERIMENTS_ADDRESS, labScreenAddressOf } from "../lab";
import { PAGE_TOOLS, type PageTool } from "./page-tools";

export interface HistoryPlace {
	address?: PageAddress;
	/** Absent on the Experiments screen, which has no tool: the address keeps no stale one. */
	tool?: PageTool;
}

/** Now's word (doc 1374), as `experiments` is the Experiments screen's. */
export const NOW_ADDRESS = "now";

/** A lab's place and Now name no tool. */
export const historyPlaceOf = (
	address: PageAddress | undefined,
	tool: PageTool,
): HistoryPlace =>
	address && (isLabPlace(address) || isNowPlace(address))
		? { address }
		: { address, tool };

/** The Experiments screen's address is the words a human says and types; a graph's, its address bar's words and its tool. */
export function historyKeyOf(place: HistoryPlace): string {
	const { address } = place;
	if (address && isNowPlace(address)) return NOW_ADDRESS;
	if (address && isLabPlace(address) && isExperimentsAddress(address.lab))
		return address.lab;
	if (address && isLabPlace(address)) return labScreenAddressOf(address);
	const asked = new URLSearchParams();
	if (place.tool) asked.set("tool", place.tool);
	if (address?.fromClient) {
		asked.set("channel", address.fromClient.channel);
		asked.set("step", String(address.fromClient.step));
		asked.set("row", String(address.fromClient.row));
	}
	const path = address
		? [address.graphId, address.run, address.call]
				.filter((part) => part !== undefined)
				.map(encodeURIComponent)
				.join("/")
		: "";
	return `${path}?${asked}`;
}

/** The place a hash key names; `undefined` for one the page never wrote. */
export function historyPlaceOfKey(key: string): HistoryPlace | undefined {
	if (key === EXPERIMENTS_ADDRESS) return { address: { lab: "" } };
	if (key === NOW_ADDRESS) return { address: NOW_PLACE };
	// node-replay#D14, T11: a calibration, a comparison, a sample's run, the call labs: at the address the bench prints
	if (isExperimentsAddress(key)) return { address: { lab: key } };
	const lab = /^lab:([^/]+)$/.exec(key)?.[1];
	if (lab) return { address: { lab } };
	if (key.startsWith("{")) return placeOfWrittenJson(key);
	const asked = key.indexOf("?");
	if (asked < 0) return undefined;
	return placeOfAddressKey(
		key.slice(0, asked),
		new URLSearchParams(key.slice(asked + 1)),
	);
}

/** `<graph>/<run>/<call>?tool=<tool>`: a tool the page knows, the path at most three parts. */
function placeOfAddressKey(
	path: string,
	asked: URLSearchParams,
): HistoryPlace | undefined {
	const tool = toolNamed(asked.get("tool"));
	if (!tool) return undefined;
	const parts = path.split("/").filter(Boolean);
	if (parts.length > 3) return undefined;
	const [graphId, run, call] = parts.map(decodeURIComponent);
	if (graphId === undefined) return { tool };
	const fromClient = fromClientOf(asked);
	return {
		address: {
			graphId,
			...(run !== undefined ? { run } : {}),
			...(call !== undefined ? { call } : {}),
			...(fromClient ? { fromClient } : {}),
		},
		tool,
	};
}

function fromClientOf(asked: URLSearchParams) {
	const channel = asked.get("channel");
	const step = Number(asked.get("step"));
	const row = Number(asked.get("row"));
	return channel !== null && Number.isInteger(step) && Number.isInteger(row)
		? { channel, step, row }
		: undefined;
}

/** The hash an earlier page wrote, its place as JSON: a link kept from before L-5 still opens. */
function placeOfWrittenJson(key: string): HistoryPlace | undefined {
	try {
		const held = JSON.parse(key) as Partial<HistoryPlace>;
		const address = isPageAddress(held.address) ? held.address : undefined;
		if (address && isLabPlace(address))
			return { address: { lab: address.lab } };
		const tool = toolNamed(held.tool);
		return tool ? (address ? { address, tool } : { tool }) : undefined;
	} catch {
		return undefined;
	}
}

const toolNamed = (named: unknown): PageTool | undefined =>
	PAGE_TOOLS.find((each) => each.tool === named)?.tool;

const isPageAddress = (read: unknown): read is PageAddress =>
	typeof read === "object" &&
	read !== null &&
	(typeof (read as { graphId?: unknown }).graphId === "string" ||
		typeof (read as { lab?: unknown }).lab === "string");
