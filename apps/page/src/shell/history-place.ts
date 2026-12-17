// What one browser history entry holds, and the URL's hash says: the page's place and, off the Experiments screen, its
// tool (call-labs#D36). A reload, Back or a typed address reads it back, so the screen lands where the hash says
// (experience-fixes#D16, v2-F14).
import { isLabPlace, type PageAddress } from "../attention";
import { comparisonOfTyped, labScreenAddressOf } from "../lab";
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

/** An experiment's and a comparison's are the addresses a human says and types; any other place is written whole. */
export function historyKeyOf(place: HistoryPlace): string {
	const { address } = place;
	if (!address || !isLabPlace(address) || (address.lab && address.round))
		return JSON.stringify(place);
	if (address.comparison?.reads)
		return `${labScreenAddressOf(address)}/${address.comparison.reads}`;
	if (address.calibration && address.experiment)
		return `${address.experiment}/calibration`;
	// which is judged, and nothing that tells its sides
	if (address.comparison?.calibrating)
		return `calibrate:${address.comparison.n}`;
	// a version's says its experiment too: the variant alone does not
	const { round } = address;
	return round && address.experiment
		? `${address.experiment}/${labScreenAddressOf(address)}/r:${round.round}${round.try ? `/t:${round.try}` : ""}${round.case ? "/case" : ""}`
		: labScreenAddressOf(address);
}

/** The place a hash key names; `undefined` for one the page never wrote. */
export function historyPlaceOfKey(key: string): HistoryPlace | undefined {
	if (/^exp:\d+$/.test(key)) return { address: { lab: "", experiment: key } };
	const calibrated = /^(exp:\d+)\/calibration$/.exec(key)?.[1];
	if (calibrated)
		return { address: { lab: "", experiment: calibrated, calibration: true } };
	const version = /^(exp:\d+)\/v:([^/]+)\/r:(\d+)(?:\/t:(\d+))?(\/case)?$/.exec(
		key,
	);
	if (version?.[2])
		return {
			address: {
				lab: "",
				experiment: version[1],
				round: {
					variant: version[2],
					round: Number(version[3]),
					...(version[4] ? { try: Number(version[4]) } : {}),
					...(version[5] ? { case: true as const } : {}),
				},
			},
		};
	const lab = /^lab:([^/]+)$/.exec(key)?.[1];
	if (lab) return { address: { lab } };
	const judged = /^(?:calibrate|judge):(\d+)$/.exec(key)?.[1];
	if (judged)
		return {
			address: {
				lab: "",
				comparison: { n: Number(judged), calibrating: true },
			},
		};
	const read = /^compare:(\d+)\/(v:[^/]+\/t:\d+)$/.exec(key);
	if (read)
		return {
			address: { lab: "", comparison: { n: Number(read[1]), reads: read[2] } },
		};
	const comparison = comparisonOfTyped(key);
	if (comparison) return { address: { lab: "", comparison } };
	try {
		const held = JSON.parse(key) as Partial<HistoryPlace>;
		const address = isPageAddress(held.address) ? held.address : undefined;
		if (address && isLabPlace(address)) return { address };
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
