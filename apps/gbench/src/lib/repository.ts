// The git repository a folder is in, read from git's own files: every command asks it, and a git process costs 30 ms.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

interface Checkout {
	/** The folder holding `.git`. */
	root: string;
	gitDir: string;
	/** The repository's main checkout, itself when this is it; none for a bare repository's worktree. */
	main?: string;
	/** The git folder the repository's checkouts share. */
	common: string;
}

function textOf(path: string): string | undefined {
	try {
		return readFileSync(path, "utf8").trim();
	} catch {
		return undefined;
	}
}

/** The checkout holding `folder`, which may be gone from disk; undefined outside git, or once its worktree is pruned. */
export function checkoutOf(folder: string): Checkout | undefined {
	for (let root = resolve(folder); ; ) {
		const dotGit = join(root, ".git");
		const found = statSync(dotGit, { throwIfNoEntry: false });
		if (found?.isDirectory())
			return { root, gitDir: dotGit, main: root, common: dotGit };
		if (found) return linkedCheckout(root, dotGit);
		const parent = dirname(root);
		if (parent === root) return undefined;
		root = parent;
	}
}

/** A `.git` file: a linked worktree's names its folder in the shared one; a submodule's has no `commondir`. */
function linkedCheckout(root: string, dotGit: string): Checkout | undefined {
	const named = /^gitdir:\s*(.+)$/m.exec(textOf(dotGit) ?? "")?.[1];
	const gitDir = named && resolve(root, named.trim());
	if (!gitDir || !existsSync(gitDir)) return undefined;
	const shared = textOf(join(gitDir, "commondir"));
	if (!shared) return { root, gitDir, main: root, common: gitDir };
	const common = resolve(gitDir, shared);
	const isBare = /^\s*bare\s*=\s*true/m.test(
		textOf(join(common, "config")) ?? "",
	);
	return {
		root,
		gitDir,
		common,
		...(basename(common) === ".git" && !isBare
			? { main: realpathSync.native(dirname(common)) }
			: {}),
	};
}

/** The same folder in the repository's main checkout, there or not; `folder` itself where git names none. */
export function mainFolderOf(folder: string): string {
	const checkout = checkoutOf(folder);
	return checkout?.main && checkout.main !== checkout.root
		? join(checkout.main, relative(checkout.root, resolve(folder)))
		: folder;
}

/** One folder however it is written: separators, a trailing one, and on Windows its letters' case (T132). */
export const isSameFolder = (one: string, other: string): boolean => {
	const plain = (folder: string) => {
		const resolved = resolve(folder);
		return process.platform === "win32" ? resolved.toLowerCase() : resolved;
	};
	return plain(one) === plain(other);
};

/** The same folder as `folder` in the checkout holding `inside`, of one repository (T15b); `folder` itself otherwise. */
export function sameFolderIn(inside: string, folder: string): string {
	const [there, here] = [checkoutOf(inside), checkoutOf(folder)];
	return there && here && there.common === here.common
		? join(there.root, relative(here.root, resolve(folder)))
		: folder;
}

/** The branch checked out in `folder`; undefined when detached or outside git. */
export function branchOf(folder: string): string | undefined {
	return /^ref: refs\/heads\/(.+)$/.exec(headTextOf(folder))?.[1];
}

function headTextOf(folder: string): string {
	const checkout = checkoutOf(folder);
	return (checkout && textOf(join(checkout.gitDir, "HEAD"))) ?? "";
}

/** A checkout in a word: its branch, its short commit when detached, its folder's name outside git. */
export const checkoutNameOf = (folder: string): string =>
	branchOf(folder) ||
	/^[0-9a-f]{7}/.exec(headTextOf(folder))?.[0] ||
	basename(folder);
