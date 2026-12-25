// The totals of made-up stores, for the tests that draw them.
import {
	opKindsOf,
	type RangeStoreTotals,
	type StoreView,
} from "@graph-bench/contracts";

/** What the bench says of these stores together. */
export function storeTotalsOf(
	...views: StoreView[]
): Pick<
	RangeStoreTotals,
	"changes" | "ops" | "misses" | "searchedOutside" | "kinds"
> {
	const count = <Of extends string>(names: Of[], all: Of[]) =>
		Object.fromEntries(
			names.map((name) => [name, all.filter((each) => each === name).length]),
		) as Record<Of, number>;
	const ops = views.flatMap((view) => view.ops);
	return {
		changes: count(
			["add", "edit", "remove", "write"],
			views.flatMap((view) => view.changes.map(({ change }) => change)),
		),
		ops: count(
			["get", "search", "put", "delete"],
			ops.map(({ op }) => op),
		),
		misses: ops.filter(({ miss }) => miss).length,
		searchedOutside: views.flatMap((view) => view.searchedOutside ?? []).length,
		kinds: count(
			["added", "edited", "removed", "written", "read", "missed"],
			views.flatMap((view) => opKindsOf(view).map(({ kind }) => kind)),
		),
	};
}
