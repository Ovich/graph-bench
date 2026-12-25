// A run's store and a pair's, made up as a whole-graph replay would leave them: for the Store tool's and the pair page's
// tests, and the page's own spec, which stands them in for the instance's answers.
import {
	opKindsOf,
	type RangeStoreTotals,
	type StoreItem,
	type StoreOp,
	type StoreView,
} from "@graph-bench/contracts";

const USER = "u-7f3a";
const PROFILE = ["profile_writes", USER];
const DOCUMENTS = ["documents", USER];
const PREFS = ["prefs", USER];
const AUDIT = ["audit", USER];

const BIO =
	"Ada works on the billing team. She likes hiking and reads on the train.";

const SEED: StoreItem[] = [
	{ namespace: PROFILE, key: "bio", value: { text: BIO, lang: "en" } },
	{ namespace: PREFS, key: "theme", value: "dark" },
	{ namespace: PREFS, key: "digest", value: { every: "week", at: "08:00" } },
	{ namespace: PREFS, key: "locale", value: "en-GB" },
];

const op = (seq: number, step: number, node: string, rest: Partial<StoreOp>) =>
	({ seq, step, node, op: "get", namespace: PROFILE, ...rest }) as StoreOp;

/** The run the spec reads: 3 written of 4 items, 6 operations, 1 miss. */
export const RUN_STORE: StoreView = {
	seed: SEED,
	seedNamespaces: [
		{ namespace: PROFILE, size: 1 },
		{ namespace: PREFS, size: 3 },
		{ namespace: DOCUMENTS, size: 2000 },
	],
	changes: [
		{
			namespace: PROFILE,
			key: "bio",
			change: "edit",
			before: { text: BIO, lang: "en" },
			after: {
				text: BIO.replace("likes hiking", "likes sailing"),
				lang: "en",
			},
		},
		{
			namespace: PROFILE,
			key: "tier",
			change: "add",
			after: { tier: "gold", since: "2026-12-01" },
		},
		{ namespace: PREFS, key: "theme", change: "remove", before: "dark" },
	],
	misses: [],
	ops: [
		op(1, 1, "load_profile", { key: "bio", found: 1 }),
		op(2, 1, "load_profile", {
			op: "search",
			namespace: DOCUMENTS,
			found: 2000,
		}),
		op(3, 2, "enrich", { op: "put", key: "bio" }),
		op(4, 2, "enrich", { op: "put", key: "tier" }),
		op(5, 4, "cleanup", { op: "delete", namespace: PREFS, key: "theme" }),
		op(6, 4, "cleanup", {
			namespace: AUDIT,
			key: "last_seen",
			found: 0,
			miss: true,
		}),
	],
	seededFrom: "c-0412",
};

/** The steps the run's root tasks ran at. */
export const RUN_TASK_STEPS = [0, 1, 2, 3, 4, 5];

/** The same run with many documents read one by one: the reads fold, fifty at a time. */
export const MANY_READS: StoreView = {
	...RUN_STORE,
	seededFrom: undefined,
	seedTakenAt: "2026-12-22T09:41:07.000Z",
	ops: [
		...RUN_STORE.ops,
		...Array.from({ length: 120 }, (_, at) =>
			op(7 + at, 3, "rank", {
				namespace: DOCUMENTS,
				key: `doc-${String(at + 1).padStart(3, "0")}`,
				found: 1,
			}),
		),
	],
};

/** The original and the version of one case, from the same seed. */
export const PAIR_ORIGINAL: StoreView = {
	...RUN_STORE,
	changes: [
		...RUN_STORE.changes,
		{
			namespace: PREFS,
			key: "digest",
			change: "edit",
			before: { every: "week", at: "08:00" },
			after: { every: "day", at: "08:00" },
		},
	],
};

export const PAIR_VERSION: StoreView = {
	...RUN_STORE,
	changes: [
		{
			namespace: PROFILE,
			key: "bio",
			change: "edit",
			before: { text: BIO, lang: "en" },
			after: {
				text: BIO.replace("likes hiking", "likes sailing"),
				lang: "en",
			},
		},
		{
			namespace: PROFILE,
			key: "tier",
			change: "add",
			after: { tier: "silver", since: "2026-12-01" },
		},
		{
			namespace: PREFS,
			key: "digest",
			change: "edit",
			before: { every: "week", at: "08:00" },
			after: { every: "day", at: "08:00" },
		},
	],
};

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
