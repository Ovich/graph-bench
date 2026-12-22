// T59a, T63: the copies the bench keeps of a project's records before it changes them, a gather's and an upgrade's, and
// when each goes on its own: one rule for both kinds (COPIES_KEPT_DAYS), each copy dated by its making.
import { existsSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { COPIES_KEPT_DAYS, type CopyKind } from "@graph-bench/contracts";
import { sizeOnDisk } from "../lib/folder-size";
import { upgradeCopiesIn } from "./copy-before-upgrade";

const DAY_MS = 86_400_000;

/** Where a gather copies every project it gathers, in the key's home. */
export const CHECKOUT_COPIES = "checkout-copies";

/** The copies gathers made into the project whose records are in `recordsFolder`. */
export const checkoutCopiesOf = (recordsFolder: string): string =>
	join(recordsFolder, CHECKOUT_COPIES);

/** Where the blocks upgrade moves the lab folders of the rows it clears (`labs` beside it): an upgrade's copy too. */
export const labsBeforeBlocksOf = (recordsFolder: string): string =>
	join(recordsFolder, "labs-before-schema8");

/** A copy the bench keeps, and when it goes (ms). */
interface KeptCopy {
	path: string;
	kind: CopyKind;
	goesAt: number;
}

/** The entries of the records folder that are copies, as `projects` splits a home and `purge --all` removes them. */
export const copyFoldersIn = (recordsFolder: string): string[] =>
	existsSync(recordsFolder)
		? [
				checkoutCopiesOf(recordsFolder),
				...upgradeCopiesIn(recordsFolder),
				labsBeforeBlocksOf(recordsFolder),
			].filter(existsSync)
		: [];

/** Every copy kept, each dated by its file's last write: a gather's each one it made, an upgrade's each one whole. */
function keptCopiesIn(recordsFolder: string): KeptCopy[] {
	const kept = (kind: CopyKind, path: string): KeptCopy => ({
		path,
		kind,
		goesAt: statSync(path).mtimeMs + COPIES_KEPT_DAYS[kind] * DAY_MS,
	});
	return copyFoldersIn(recordsFolder).flatMap((path) =>
		path === checkoutCopiesOf(recordsFolder)
			? readdirSync(path).map((name) => kept("gather", join(path, name)))
			: [kept("upgrade", path)],
	);
}

/** T63: when the last copy of each kind goes, ISO; a kind with none absent. */
export function copiesKeptUntil(
	recordsFolder: string,
): Partial<Record<CopyKind, string>> {
	const until: Partial<Record<CopyKind, string>> = {};
	for (const { kind, goesAt } of keptCopiesIn(recordsFolder)) {
		const at = new Date(goesAt).toISOString();
		if (!until[kind] || at > until[kind]) until[kind] = at;
	}
	return until;
}

/** T59a, T63: the copies whose time is up at `now`, removed; the bytes each kind held. */
export function dropExpiredCopies(
	recordsFolder: string,
	now: Date,
): Record<CopyKind, number> {
	const freed: Record<CopyKind, number> = { gather: 0, upgrade: 0 };
	for (const { path, kind, goesAt } of keptCopiesIn(recordsFolder)) {
		if (goesAt > now.getTime()) continue;
		freed[kind] += sizeOnDisk(path);
		rmSync(path, { recursive: true, force: true });
	}
	const gathers = checkoutCopiesOf(recordsFolder);
	if (existsSync(gathers) && readdirSync(gathers).length === 0)
		rmSync(gathers, { recursive: true });
	return freed;
}

/**
 * T63: a copy keeps records, never what git makes again: each gather's copy loses what `dropRegenerable` removes from it
 * (its versions' worktrees and their installs), its date kept; the bytes freed.
 */
export function dropRegenerableInCopies(
	recordsFolder: string,
	dropRegenerable: (copy: string) => number,
): number {
	const gathers = checkoutCopiesOf(recordsFolder);
	let freed = 0;
	for (const name of existsSync(gathers) ? readdirSync(gathers) : []) {
		const copy = join(gathers, name);
		const made = statSync(copy);
		if (!made.isDirectory()) continue;
		const bytes = dropRegenerable(copy);
		if (bytes) utimesSync(copy, made.atime, made.mtime);
		freed += bytes;
	}
	return freed;
}
