// A taken seed names the run's own thread and run id by their placeholders (T82), each replay reading them as its own;
// the case an entry is hashes it so (T89). `capture/seed-placeholders.ts` fills them again for one run.
import type { CaseSeed } from "./cases-records";
import type { EntryRecord } from "./entries-records";

/** The ids a run is given that a namespace may be keyed by (an offer's `["profile","thread",<thread_id>]`). */
interface RunIds {
	thread_id?: string;
	run_id?: string;
}

/** The thread and run ids an entry ran under, what its seed's namespaces may be keyed by. */
export const runIdsOf = (entry: EntryRecord): RunIds => ({
	thread_id: entry.thread,
	run_id: entry.runId,
});

/** A seed with each namespace mapped, and each item's key by its namespace's mapping of that key alone (T94: a key
 * that is the run's own id): its namespaces, subtrees, absent reads and items alike. */
export function eachNamespace<Seed extends CaseSeed>(
	seed: Seed,
	to: (namespace: string[]) => string[],
): Seed {
	const toKey = (key: string) => to([key])[0] ?? key;
	return {
		...seed,
		namespaces: seed.namespaces.map(to),
		...(seed.subtrees ? { subtrees: seed.subtrees.map(to) } : {}),
		...(seed.absent
			? {
					absent: seed.absent.map((read) => ({
						...read,
						namespace: to(read.namespace),
						key: toKey(read.key),
					})),
				}
			: {}),
		items: seed.items.map((item) => ({
			...item,
			namespace: to(item.namespace),
			key: toKey(item.key),
		})),
	};
}

/** A taken seed, each namespace part or item key that is the run's thread or run id named by its placeholder
 * (`{configurable.thread_id}`). */
export function seedTemplated<Seed extends CaseSeed>(
	seed: Seed,
	ran: RunIds,
): Seed {
	const placeholders = new Map(
		Object.entries(ran).flatMap(([key, id]) =>
			id ? [[id, `{configurable.${key}}`] as const] : [],
		),
	);
	return eachNamespace(seed, (namespace) =>
		namespace.map((part) => placeholders.get(part) ?? part),
	);
}
