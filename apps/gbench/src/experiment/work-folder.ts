// The one folder an agent works in: each of its commits can be a version, and the bench replays them from a copy of its own,
// so the folder is never needed again for one that was tried.
import { existsSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { gbenchLine } from "../lib/command-lines";
import { checkoutOf, mainFolderOf } from "../lib/repository";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";

interface NextVersion {
	/** What to run next: make the folder, take it back to the version built on, or try what it has committed. */
	line: string;
	/** What to do, in words. */
	how: string;
}

/** A git line, its words quoted as a shell needs. */
const gitLine = (...words: string[]) =>
	gbenchLine(...words).replace(/^gbench/, "git");

/** The folder a checkout's agent last tried a version from, kept by that checkout. */
const triedFromKey = (folder: string) => `tried_from:${folder}`;

/** The folder of a version this checkout's agent tried, its next ones written there too; never a checkout a person works in. */
export function keepWorkFolder(
	{ records, folder }: VerbContext<Records>,
	tried: string,
): void {
	const checkout = checkoutOf(tried);
	const isTheirs =
		!checkout ||
		checkout.root === checkout.main ||
		checkout.root === checkoutOf(folder)?.root;
	if (!isTheirs) records.meta.set(triedFromKey(folder), tried);
}

/** Where this checkout's agent last tried a version from, while it is a checkout still; else a folder beside the project, not there yet. */
export function workFolderOf({
	records,
	folder,
}: VerbContext<Records>): string {
	const tried = records.meta.get(triedFromKey(folder));
	if (tried && Versions.isCheckout(tried)) return tried;
	const main = mainFolderOf(folder);
	const beside = join(dirname(main), `${basename(main)}-work`);
	for (let n = 1; ; n++) {
		const free = n > 1 ? `${beside}-${n}` : beside;
		if (!existsSync(free)) return free;
	}
}

/** The next version, built on this one. */
export function nextVersionOn(
	context: VerbContext<Records>,
	from: string,
): NextVersion {
	const { records, folder } = context;
	const { commit } = Versions.named(Versions.at(context), from);
	const work = workFolderOf(context);
	const path = relative(folder, work).replaceAll("\\", "/") || ".";
	const tryLine = gbenchLine("try", path);
	const branch = Versions.freeBranch(folder, basename(work));
	const short = commit.slice(0, 7);
	if (!Versions.isCheckout(work))
		return {
			line: gitLine("worktree", "add", path, "-b", branch, short),
			how: `a version is a commit: make one folder to work in, change it, commit, then ${tryLine}; the same again for each next one`,
		};
	const isOriginal = records.versions.get(from)?.original === true;
	// a folder left on other code than what is measured from now: taken back to it
	return Versions.isBuiltOn(work, commit)
		? {
				line: tryLine,
				how: `the next version: change ${path}, commit, then the same line`,
			}
		: {
				line: gitLine("-C", path, "checkout", "-b", branch, short),
				how: `the next version, built on ${isOriginal ? "the original" : from}: in ${path} on a branch of its own, change it, commit, then ${tryLine}`,
			};
}
