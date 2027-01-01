// gbench.json's `store.seed` placeholders (T76): `{<path>}` a dotted path into the invocation's input (`{owner.person}`,
// `{items.0.id}`), `{configurable.<key>}` into its config. The hook's twin is `seedNamespaceOf` in
// capture/node/replay-store.mjs, both tested on the same cases; one that resolves to nothing takes the default seed, told.
// A taken seed names the run's own thread and run id by their placeholders (records/seed-templated.ts, T82).

import { REPLAYABLE_GRAPHS_HINT } from "../../lib/replayable-graphs-hint";
import {
	type CaseSeed,
	type EntryRecord,
	eachNamespace,
	type RecordsReader,
} from "../../records/reader";
import { VersionsReading } from "../../versions/reading";

const PLACEHOLDER = /\{([^{}]+)\}/g;

interface SeedInvocation {
	input: unknown;
	configurable?: unknown;
}

/** A declaration's namespace for one invocation; else the first placeholder path that resolves to nothing. */
export function seedNamespaceOf(
	declared: readonly string[],
	{ input, configurable }: SeedInvocation,
): { namespace: string[] } | { missing: string } {
	let missing: string | undefined;
	const namespace = declared.map((part) =>
		part.replace(PLACEHOLDER, (_, path: string) => {
			const keys = path.split(".");
			const isConfig = keys[0] === "configurable";
			const value = (isConfig ? keys.slice(1) : keys).reduce<unknown>(
				(at, key) => (at as Record<string, unknown> | null | undefined)?.[key],
				isConfig ? configurable : input,
			);
			if (["string", "number", "boolean"].includes(typeof value))
				return String(value);
			missing ??= path;
			return "";
		}),
	);
	return missing === undefined ? { namespace } : { missing };
}

/** What a search outside the seed's walked prefixes leaves out (T94 #1): the seed holds only what the original read,
 * so a version's search there may find nothing of what it would. Said by start and by a miss alike. */
export const undeclaredSearchHint = (namespace: readonly string[]) =>
	`a version's search on ${JSON.stringify(namespace)} may need items the original never read: declare it under store.seed`;

/** V8-5: the same search under a prefix the seed in force declares, its run recorded before it was: recorded again, seeded. */
const recordedBeforeDeclaredHint = (namespace: readonly string[]) =>
	`a version's search on ${JSON.stringify(namespace)} may need items the original never read: store.seed declares it since this was recorded; record it again to seed it`;

/** The project's `store.seed` declarations in force, from its gbench.json; none where gbench.json is refused. */
export function seedDeclaredIn(records: {
	project: { folder: string };
}): string[][] {
	try {
		return (
			VersionsReading.placeOf(records.project.folder).config.store?.seed ?? []
		);
	} catch {
		return [];
	}
}

/** What a search outside the seed a run took is told: declare it, or, the seed in force declaring it already, record again. */
export const searchOutsideSeedHint = (
	declarations: readonly (readonly string[])[],
	namespace: readonly string[],
) =>
	declarations.some((declared) => isUnder(namespace, literalOf(declared)))
		? recordedBeforeDeclaredHint(namespace)
		: undeclaredSearchHint(namespace);

/** A seed's placeholders filled with a run's own values, a namespace that names a value it lacks kept as it is: as the
 * hook's private store reads its seed file (replay-store.mjs `seedOnInvocation`). */
export function seedResolved<Seed extends CaseSeed>(
	seed: Seed,
	ran: SeedInvocation,
): Seed {
	return eachNamespace(seed, (namespace) => {
		const resolved = seedNamespaceOf(namespace, ran);
		return "namespace" in resolved ? resolved.namespace : namespace;
	});
}

const literalOf = (declared: readonly string[]) => {
	const first = declared.findIndex((part) => part.includes("{"));
	return first < 0 ? declared : declared.slice(0, first);
};
/** Whether a namespace lies under a prefix (the prefix itself included). */
export const isUnder = (
	namespace: readonly string[],
	prefix: readonly string[],
) =>
	prefix.length <= namespace.length &&
	prefix.every((part, i) => namespace[i] === part);

/**
 * `store.seed ["documents","{owner.person}"]: owner.person missing in 2 of 5 runs (default seed taken)`, a line per
 * declaration of the project's gbench.json a placeholder of failed for: counted over the entries whose root call took a
 * namespace under its prefix, as the hook resolved it on the root's invoke line (else on its recorded input and config);
 * first, each declaration whose prefix the store could not list (T101); none where gbench.json is refused.
 */
export function seedMissLines(
	records: RecordsReader,
	entries: readonly EntryRecord[],
): string[] {
	const declarations = seedDeclaredIn(records);
	const roots = [
		...new Map(
			entries.map((entry) => [
				entry.root,
				records.entries.get(entry.root) ?? entry,
			]),
		).values(),
	];
	// T101: a declared prefix the store could not list, said where these entries touched under it
	const unlistable = records.hookStatuses.unlistable();
	const unlistableLines = declarations.flatMap((declared) => {
		const said = unlistable.find((text) =>
			text.startsWith(`store.seed ${JSON.stringify(declared)}:`),
		);
		const literal = literalOf(declared);
		const isTouched = roots.some((root) =>
			touchedUnder(records, root, literal),
		);
		return said && isTouched ? [`${said} ${REPLAYABLE_GRAPHS_HINT}`] : [];
	});
	// T124: a scope these runs' seeds hold nothing under, whatever its placeholders gave: said, never left out silently
	const emptyLines = declarations.flatMap((declared) => {
		const literal = literalOf(declared);
		// m1: a run that read something under it is none, whatever its seed holds
		const empty = roots.filter(
			(root) =>
				!touchedUnder(records, root, literal) &&
				!readUnder(records, root, literal),
		).length;
		return empty
			? [
					`store.seed ${JSON.stringify(declared)}: resolved to nothing in ${empty} of ${roots.length} runs (they read nothing under it)`,
				]
			: [];
	});
	return [
		...unlistableLines,
		...placeholderLines(records, declarations, roots),
		...emptyLines,
	];
}

/** Whether the root call's tree read something under the prefix: a get that found its item, a search that found any. */
const readUnder = (
	records: RecordsReader,
	root: EntryRecord,
	prefix: readonly string[],
) =>
	records.entries
		.treeOf(root)
		.flatMap((entry) => records.entries.storeOps(entry))
		.some(
			(line) =>
				(line.op === "get"
					? line.result !== null
					: line.op === "search" && line.result.length > 0) &&
				isUnder(line.namespace, prefix),
		);

/** Whether the root call's seed holds a namespace under the prefix, taken whole or only in part (T94). */
const touchedUnder = (
	records: RecordsReader,
	root: EntryRecord,
	prefix: readonly string[],
) => {
	const seed = records.entries.seedOf(root);
	return [...seed.namespaces, ...seed.items.map((item) => item.namespace)].some(
		(namespace) => isUnder(namespace, prefix),
	);
};

/** The declarations a placeholder of failed for, each with how many of the roots touching its prefix it failed in. */
function placeholderLines(
	records: RecordsReader,
	declarations: string[][],
	roots: EntryRecord[],
): string[] {
	return declarations.flatMap((declared) => {
		if (!declared.some((part) => part.includes("{"))) return [];
		const literal = literalOf(declared);
		const touching = roots.filter((root) =>
			touchedUnder(records, root, literal),
		);
		const missing = new Map<string, number>();
		for (const root of touching) {
			// as the hook resolved it; recomputed only for a line of an older hook that carries no outcome
			const resolved =
				root.seedResolved?.find(
					(each) => JSON.stringify(each.declared) === JSON.stringify(declared),
				) ??
				seedNamespaceOf(declared, {
					input: root.input,
					// the run ids the hook dropped from the record, the thread kept on its own
					configurable: { ...root.configurable, thread_id: root.thread },
				});
			if ("missing" in resolved)
				missing.set(resolved.missing, (missing.get(resolved.missing) ?? 0) + 1);
		}
		return [...missing].map(
			([path, count]) =>
				`store.seed ${JSON.stringify(declared)}: ${path} missing in ${count} of ${touching.length} runs (default seed taken)`,
		);
	});
}
