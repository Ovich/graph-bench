// A project's display name (see-graph#D10), the same on its own page and in every list: its repository's, one project for
// all its checkouts; `<repository>@<worktree>` for a bare repository's worktree, a project of its own; else the folder's.
import { basename, dirname, relative } from "node:path";
import { checkoutOf } from "../lib/repository";

/** `repository`: its main checkout, where it is known though the project's own folder may be gone. */
export function projectDisplayName(
	folder: string,
	repository = checkoutOf(folder)?.main,
): string {
	if (repository) return basename(repository);
	const checkout = checkoutOf(folder);
	return checkout
		? `${basename(dirname(checkout.common))}@${basename(checkout.root)}`
		: basename(folder);
}

/** A project's folder inside its repository, `packages/graph`; empty at its root, and where git no longer says. */
export function folderInRepository(folder: string): string {
	const root = checkoutOf(folder)?.root;
	return root ? relative(root, folder).replaceAll("\\", "/") : "";
}
