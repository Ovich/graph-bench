// What one browser history entry holds, and the URL's hash says: the page's place and, off the Experiments screen, its
// tool and the runs it is asked for (call-labs#D36). A reload, Back or a typed address reads it back, so the screen lands
// where the hash says (experience-fixes#D16, v2-F14): `runs?tool=calls&when=today`, and with something of it opened, as
// the address bar says it, `<graph>/<run>/<call>?tool=calls&when=today` (L-5).
import {
	isFeedbackPlace,
	isLabPlace,
	isOffRuns,
	type PageAddress,
} from "../attention";
import { isExperimentsAddress } from "../experiment";
import { EXPERIMENTS_ADDRESS, labScreenAddressOf } from "../lab";
import { rangeInAddress, rangeOfAddress, type TimeRange } from "../runs";
import { FEEDBACK_ADDRESS, RUNS_ADDRESS } from "./page-address";
import { PAGE_TOOLS, type PageTool } from "./page-tools";

/** Which runs the Runs page shows. */
export interface RunsAsked {
	range: TimeRange;
	/** Runs of these graphs, or holding one of theirs; none, every graph. */
	graphs: string[];
	/** That thread's runs only. */
	thread?: string;
	/** What is typed in the shown view's filter. */
	filter?: string;
	/** The order the shown view lists in, where it is not its first. */
	order?: string;
}

export interface HistoryPlace {
	address?: PageAddress;
	/** Absent on the Experiments screen, which has no tool: the address keeps no stale one. */
	tool?: PageTool;
	/** Absent there too, and from a link kept from before there were ranges, or one the CLI prints: the run then says it. */
	asked?: RunsAsked;
	/** What the shown view has opened of the run, where that is no call. */
	opened?: string;
}

/** A place off the Runs page names no tool, and no runs. */
export const historyPlaceOf = (
	address: PageAddress | undefined,
	tool: PageTool,
	asked: RunsAsked,
	opened?: string,
): HistoryPlace =>
	address && isOffRuns(address)
		? { address }
		: { address, tool, asked, ...(opened !== undefined && { opened }) };

/** The Experiments screen's address is the words a human says and types; a run's, its address bar's words and its tool. */
export function historyKeyOf(place: HistoryPlace): string {
	const { address, asked: runs } = place;
	if (address && isFeedbackPlace(address)) return FEEDBACK_ADDRESS;
	if (address && isLabPlace(address) && isExperimentsAddress(address.lab))
		return address.lab;
	if (address && isLabPlace(address)) return labScreenAddressOf(address);
	const asked = new URLSearchParams();
	if (place.tool) asked.set("tool", place.tool);
	if (runs) {
		for (const [name, value] of Object.entries(rangeInAddress(runs.range)))
			asked.set(name, value);
		if (runs.graphs.length > 0)
			asked.set(
				"graph",
				runs.graphs.map((id) => id.replaceAll(",", "%2C")).join(","),
			);
		if (runs.thread) asked.set("thread", runs.thread);
		if (runs.order) asked.set("order", runs.order);
		if (runs.filter) asked.set(FILTER, runs.filter);
	}
	if (!address) return `?${readable(asked)}`;
	if ("runs" in address) return `${RUNS_ADDRESS}?${readable(asked)}`;
	if (address.pane) asked.set("pane", address.pane);
	if (place.opened !== undefined) asked.set("open", place.opened);
	if (address.fromClient) {
		asked.set("channel", address.fromClient.channel);
		asked.set("step", String(address.fromClient.step));
		asked.set("row", String(address.fromClient.row));
	}
	const path = [address.graphId, address.run, address.call]
		.filter((part) => part !== undefined)
		.map((part) => encodeURIComponent(part).replaceAll("%3A", ":"))
		.join("/");
	return `${path}?${readable(asked)}`;
}

const FILTER = "filter";

/** Two addresses that differ in nothing but the text typed in the filter, or how many of the last minutes: one place, for Back. */
export const isSamePlace = (one: string, other: string): boolean =>
	placeIn(one) === placeIn(other);
const placeIn = (key: string) =>
	key
		.replace(new RegExp(`&${FILTER}=[^&]*`), "")
		.replace(/\bwhen=last-\d+-minutes\b/, "when=last-minutes");

/** `:` and `,` as typed: they need no escape in a query, and an address is read by a person. */
const readable = (asked: URLSearchParams): string =>
	String(asked).replaceAll("%3A", ":").replaceAll("%2C", ",");

/** The place a hash key names; `undefined` for one the page never wrote. */
export function historyPlaceOfKey(key: string): HistoryPlace | undefined {
	if (key === EXPERIMENTS_ADDRESS) return { address: { lab: "" } };
	if (key === FEEDBACK_ADDRESS) return { address: { feedback: true } };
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
	const runs = askedOf(asked);
	const [graphId, run, call] = parts.map(decodeURIComponent);
	const given = { tool, ...(runs && { asked: runs }) };
	if (graphId === undefined) return given;
	if (graphId === RUNS_ADDRESS && run === undefined)
		return { address: { runs: true }, ...given };
	const fromClient = fromClientOf(asked);
	const opened = asked.get("open");
	return {
		address: {
			graphId,
			...(run !== undefined ? { run } : {}),
			...(call !== undefined ? { call } : {}),
			...(run !== undefined && !call && asked.get("pane") === "run"
				? { pane: "run" as const }
				: {}),
			...(fromClient ? { fromClient } : {}),
		},
		...given,
		...(opened !== null && { opened }),
	};
}

/** The runs an address asks for; none when it names no range. */
function askedOf(asked: URLSearchParams): RunsAsked | undefined {
	const range = rangeOfAddress(asked);
	const thread = asked.get("thread");
	const filter = asked.get(FILTER);
	const order = asked.get("order");
	return (
		range && {
			range,
			graphs: (asked.get("graph") ?? "")
				.split(",")
				.filter(Boolean)
				.map((id) => id.replaceAll("%2C", ",")),
			...(thread && { thread }),
			...(filter && { filter }),
			...(order && { order }),
		}
	);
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
