// What one browser history entry holds, and the URL's hash says: the page's place and its tool (call-labs#D36).
// A reload reads it back, so the screen lands where the hash says (experience-fixes#D16, v2-F14).
import type { PageAddress } from "../attention";
import { keyAtLoad } from "../lib/browser-history";
import { PAGE_TOOLS, type PageTool } from "./page-tools";

export interface HistoryPlace {
	address?: PageAddress;
	tool: PageTool;
}

export const historyKeyOf: (place: HistoryPlace) => string = JSON.stringify;

/** The place the URL's hash names as the page loads; `undefined` without one, or with one the page never wrote. */
export function historyPlaceAtLoad(): HistoryPlace | undefined {
	const key = keyAtLoad();
	if (key === undefined) return undefined;
	try {
		const read = JSON.parse(key) as Partial<HistoryPlace>;
		const tool = PAGE_TOOLS.find((each) => each.tool === read.tool)?.tool;
		if (!tool) return undefined;
		return isPageAddress(read.address)
			? { address: read.address, tool }
			: { tool };
	} catch {
		return undefined;
	}
}

const isPageAddress = (read: unknown): read is PageAddress =>
	typeof read === "object" &&
	read !== null &&
	(typeof (read as { graphId?: unknown }).graphId === "string" ||
		typeof (read as { lab?: unknown }).lab === "string");
