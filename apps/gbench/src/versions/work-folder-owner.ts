// Whose a work folder is (runs-cases-waves): the one a checkout was proposed, or last tried a version from, is that
// checkout's own, so a line typed from inside it is served with that checkout's files. Any other folder is its own.
import { existsSync, realpathSync } from "node:fs";
import { checkoutOf } from "../lib/repository";
import type { Records } from "../records";

type Kept = { meta: Pick<Records["meta"], "get"> };

/** The folder a checkout's agent last tried a version from, kept by that checkout. */
const triedFromKey = (checkout: string) => `tried_from:${checkout}`;
/** The same, kept by that folder. */
const triedByKey = (work: string) => `tried_by:${work}`;
/** The checkout a work folder was proposed to, by that folder: made since, it is still that one's, tried from or not. */
const proposedToKey = (work: string) => `work_proposed_to:${work}`;

export const WorkFolders = {
	propose: ({ meta }: Records, work: string, checkout: string): void =>
		meta.set(proposedToKey(work), checkout),
	proposedTo: ({ meta }: Kept, work: string): string | undefined =>
		meta.get(proposedToKey(work)),
	keepTriedFrom: ({ meta }: Records, work: string, checkout: string): void => {
		meta.set(triedFromKey(checkout), work);
		meta.set(triedByKey(work), checkout);
	},
	triedFrom: ({ meta }: Kept, checkout: string): string | undefined =>
		meta.get(triedFromKey(checkout)),
	/** The checkout folder a line typed in `folder` speaks for: the one whose work folder that is, else `folder` itself. */
	ownerOf: (records: Kept, folder: string): string => {
		const here = checkoutOf(folder);
		if (!here || !existsSync(here.root)) return folder;
		for (const work of new Set([here.root, realpathSync.native(here.root)])) {
			const triedBy = records.meta.get(triedByKey(work));
			const owner =
				triedBy && WorkFolders.triedFrom(records, triedBy) === work
					? triedBy
					: WorkFolders.proposedTo(records, work);
			const its = owner && existsSync(owner) ? checkoutOf(owner) : undefined;
			if (owner && its?.common === here.common && its.root !== here.root)
				return owner;
		}
		return folder;
	},
};
