// Which records a folder opens: its repository's, one project for every checkout, named by the same folder in the main
// checkout. Records kept before that, under a worktree's or a subfolder's own name, are opened where they are: they
// hold absolute paths, so they are never copied or moved.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { checkoutOf, mainFolderOf } from "../lib/repository";
import { RECORDS_SCHEMA_VERSION } from "./consts";
import { heldAt } from "./summary-at";

/** An earlier project of the repository that holds records. */
interface EarlierProject {
	folder: string;
	runs: number;
	schema: number;
}

export interface ProjectPlace {
	/** The folder whose hash names the project's records and its instance. */
	folder: string;
	/** True when that is an earlier project's. */
	isEarlier: boolean;
	/** Earlier projects left as they are: several could be meant, or their schema is another one. */
	notOpened: EarlierProject[];
}

const homeOf = (benchHome: string, folder: string) =>
	join(benchHome, "projects", folderHash(folder));
/** Beside the instance records: the earlier project opened for this one, so the choice never changes later. */
const choicePath = (benchHome: string, folder: string) =>
	join(benchHome, "instances", `${folderHash(folder)}.opens`);

/** Reads only; `keepPlace` writes the choice once an instance starts on it. */
export function placeOf(folder: string, benchHome: string): ProjectPlace {
	const own = mainFolderOf(folder);
	const chosen = choicePath(benchHome, own);
	if (existsSync(chosen))
		return {
			folder: readFileSync(chosen, "utf8"),
			isEarlier: true,
			notOpened: [],
		};
	if (heldAt(homeOf(benchHome, own)))
		return { folder: own, isEarlier: false, notOpened: [] };
	const earlier = earlierProjectsOf(own, benchHome);
	const readable = earlier.filter(
		(each) => each.schema === RECORDS_SCHEMA_VERSION,
	);
	const only = readable.length === 1 ? readable[0] : undefined;
	return {
		folder: only?.folder ?? own,
		isEarlier: only !== undefined,
		notOpened: earlier.filter((each) => each !== only),
	};
}

export function keepPlace(folder: string, benchHome: string): void {
	const place = placeOf(folder, benchHome);
	if (place.isEarlier)
		writeFileSync(choicePath(benchHome, mainFolderOf(folder)), place.folder);
}

/** The projects once started in this folder's other checkouts, or below it: never a sibling app of the same repository. */
function earlierProjectsOf(own: string, benchHome: string): EarlierProject[] {
	const main = checkoutOf(own)?.main;
	if (!main) return [];
	return startedFolders(benchHome).flatMap((folder) => {
		const checkout = folder === own ? undefined : checkoutOf(folder);
		if (checkout?.main !== main) return [];
		const below = relative(own, join(main, relative(checkout.root, folder)));
		const held = below.startsWith("..")
			? undefined
			: heldAt(homeOf(benchHome, folder));
		return held ? [{ folder, ...held }] : [];
	});
}

function startedFolders(benchHome: string): string[] {
	const instances = join(benchHome, "instances");
	if (!existsSync(instances)) return [];
	return readdirSync(instances)
		.filter((name) => name.endsWith(".json"))
		.flatMap((name) => {
			try {
				return [
					JSON.parse(readFileSync(join(instances, name), "utf8"))
						.folder as string,
				];
			} catch {
				return [];
			}
		});
}
