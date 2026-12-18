// What one browser history entry holds, and the URL's hash says: the page's place and, off the Experiments screen, its
// tool (call-labs#D36). A reload, Back or a typed address reads it back, so the screen lands where the hash says
// (experience-fixes#D16, v2-F14).
import { isLabPlace, type PageAddress } from "../attention";
import { isExperimentsAddress } from "../experiment";
import { EXPERIMENTS_ADDRESS, labScreenAddressOf } from "../lab";
import { PAGE_TOOLS, type PageTool } from "./page-tools";

export interface HistoryPlace {
	address?: PageAddress;
	/** Absent on the Experiments screen, which has no tool: the address keeps no stale one. */
	tool?: PageTool;
}

/** A lab's place names no tool. */
export const historyPlaceOf = (
	address: PageAddress | undefined,
	tool: PageTool,
): HistoryPlace =>
	address && isLabPlace(address) ? { address } : { address, tool };

/** The Experiments screen's address is the words a human says and types; any other place is written whole. */
export function historyKeyOf(place: HistoryPlace): string {
	const { address } = place;
	if (address && isLabPlace(address) && isExperimentsAddress(address.lab))
		return address.lab;
	return address && isLabPlace(address)
		? labScreenAddressOf(address)
		: JSON.stringify(place);
}

/** The place a hash key names; `undefined` for one the page never wrote. */
export function historyPlaceOfKey(key: string): HistoryPlace | undefined {
	if (key === EXPERIMENTS_ADDRESS) return { address: { lab: "" } };
	// node-replay#D14, T11: a calibration, a comparison, a sample's run, the call labs: at the address the bench prints
	if (isExperimentsAddress(key)) return { address: { lab: key } };
	const lab = /^lab:([^/]+)$/.exec(key)?.[1];
	if (lab) return { address: { lab } };
	try {
		const held = JSON.parse(key) as Partial<HistoryPlace>;
		const address = isPageAddress(held.address) ? held.address : undefined;
		if (address && isLabPlace(address))
			return { address: { lab: address.lab } };
		const tool = PAGE_TOOLS.find((each) => each.tool === held.tool)?.tool;
		return tool ? (address ? { address, tool } : { tool }) : undefined;
	} catch {
		return undefined;
	}
}

const isPageAddress = (read: unknown): read is PageAddress =>
	typeof read === "object" &&
	read !== null &&
	(typeof (read as { graphId?: unknown }).graphId === "string" ||
		typeof (read as { lab?: unknown }).lab === "string");
