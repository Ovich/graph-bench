// The project's display name (see-graph#D10): its repository's, one project for all its checkouts; `<repository>@<worktree>`
// for a bare repository's worktree, a project of its own; else the folder's name.
import { basename, dirname } from "node:path";
import { checkoutOf } from "../lib/repository";

export function projectDisplayName(folder: string): string {
	const checkout = checkoutOf(folder);
	if (!checkout) return basename(folder);
	return checkout.main
		? basename(checkout.main)
		: `${basename(dirname(checkout.common))}@${basename(checkout.root)}`;
}
