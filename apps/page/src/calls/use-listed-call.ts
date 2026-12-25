// The call the address names, as a view of the range's calls has it: the row it is listed as, and the call itself whole.
import type { CallRow } from "@graph-bench/contracts";
import { useEffect, useMemo } from "react";
import { holderOf, type ListedRun, type RunsPlace } from "../runs";
import { useOpenedCall } from "./use-run-calls";

/** What a call's address names: `intake`, `r812`, `0003`. */
export interface CallPlace {
	graphId: string;
	run: string;
	call: string;
}

/** A row of a call: `key` is its address, `number` null for a tool's. */
interface CallLine {
	key: string;
	row: Pick<CallRow, "number" | "nestedRun">;
}

/** `intake/r812/0003` in its parts; a graph's id may hold a `/` of its own. */
function placeOfKey(address: string): CallPlace {
	const parts = address.split("/");
	const [run = "", call = ""] = parts.splice(-2);
	return { graphId: parts.join("/"), run, call };
}

export function useListedCall<Row extends CallLine>(
	place: RunsPlace,
	runs: ListedRun<Row>[] | undefined,
	liveSeq: number,
	onOpen: (call: CallPlace | undefined) => void,
) {
	const { at } = place;
	const rows = useMemo(() => (runs ?? []).flatMap(({ rows }) => rows), [runs]);
	const detail = useOpenedCall(at?.graphId, at?.run, at?.call, liveSeq);
	const key = at?.call && `${at.graphId}/${at.run}/${at.call}`;
	// a call of a run called by another is in the list as that one's: its address is said as the list has it
	const holder =
		at &&
		runs &&
		holderOf(
			runs.map(({ run }) => run),
			at.graphId,
			at.run,
		);
	const within =
		holder && at && holder.address !== `${at.graphId}/${at.run}`
			? (runs
					?.find(({ run }) => run === holder)
					?.rows.filter(
						({ row }) => row.nestedRun === `${at.graphId}/${at.run}`,
					) ?? [])
			: undefined;
	const asListed =
		at?.call &&
		within?.filter(({ row }) => row.number !== null)[Number(at.call) - 1]?.row
			.number;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once each time such an address is met.
	useEffect(() => {
		if (asListed && holder)
			onOpen({ graphId: holder.graphId, run: holder.name, call: asListed });
	}, [asListed, holder?.address]);
	return {
		rows,
		key,
		row: key ? rows.find((each) => each.key === key) : undefined,
		detail,
		/** The call as a row, while no list has it: a filter hides it, or its run is not read yet. */
		unlisted: (): CallRow =>
			detail?.reading === "done"
				? detail.detail.row
				: {
						seq: 0,
						kind: "model",
						number: at?.call ?? null,
						node: "",
						path: [],
						step: 0,
						state: "ended",
						tags: [],
						source: "live",
					},
		/** The first row of the nested run the address names. */
		standsAtRow: within?.[0]?.key,
		open: (opened: string | undefined) =>
			onOpen(opened ? placeOfKey(opened) : undefined),
		/** Opened, and gone to, in any part of the range. */
		goTo: (opened: string) => place.onGoTo(placeOfKey(opened)),
	};
}
