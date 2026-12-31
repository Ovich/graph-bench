// The Activity as the page reads it: its rows, each with where it leads.
import type { ActivityRow } from "@graph-bench/contracts";
import { labLinkedBy } from "../../lab/reading";
import type { RecordsReader } from "../../records/reader";

/** The rows one answer holds at most. */
const ACTIVITY_PAGE_MAX = 500;
const ACTIVITY_TAIL_SIZE = 50;

/** `gbench://<project>/lab:<name>` → its lab; `gbench://<project>/<graph_id>/<run>` → its graph and run, as far as it goes. */
export function addressedPlace(address: string): {
	graphId?: string;
	run?: string;
	lab?: string;
} {
	const lab = labLinkedBy(address);
	if (lab !== undefined) return { lab };
	const [, graphId, run] = address.replace(/^gbench:\/\//, "").split("/");
	return { graphId: graphId || undefined, run: run || undefined };
}

/** Where a row leads: a read of a variant was filed with its address as a graph; it leads to its lab. */
export function placedRow(
	records: RecordsReader,
	row: ActivityRow,
): ActivityRow {
	const { graphId = "", run: _, ...rest } = row;
	const lab = /^v:/.test(graphId)
		? records.variants.get(graphId.slice(2))?.lab
		: undefined;
	return lab ? { ...rest, lab } : row;
}

/** The rows after `seq`, oldest first. */
export const activitySince = (
	records: RecordsReader,
	seq: number,
): ActivityRow[] =>
	records.activity
		.since(Number.isFinite(seq) ? seq : 0, ACTIVITY_PAGE_MAX)
		.map((row) => placedRow(records, row));

/** The newest rows, oldest first. */
export const activityTail = (records: RecordsReader): ActivityRow[] =>
	records.activity
		.tail(ACTIVITY_TAIL_SIZE)
		.map((row) => placedRow(records, row));
