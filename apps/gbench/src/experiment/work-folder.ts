// The one folder an agent works in: each of its commits can be a version, and the bench replays them from a copy of its own,
// so the folder is never needed again for one that was tried.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { checkoutOf } from "../lib/repository";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";
import { originalIn } from "./experiment-state";

interface NextVersion {
	/** What to run next: make the folder, take it back to the version built on, or try what it has committed. */
	line: string;
	/** What to do, in words. */
	how: string;
	/** Said when the line is not in the experiment's permissions: the person is asked once. */
	asks?: string;
}

const ASKS_ONCE =
	"(this asks the person once: it isn't in the experiment's permissions)";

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

/** The graph the experiment running, else the last one, works on. */
const graphWorkedOn = (records: Records): string | undefined =>
	(records.experiments.running() ?? records.experiments.list().at(-1))?.setup
		.file.read.workOn.graph;

/**
 * Where this checkout's agent last tried a version from, while it is a checkout still; else a folder beside the
 * repository's main checkout, never inside the person's tree (`../<repo>-<graph>-work`, T72), not there yet.
 */
export function workFolderOf(
	{ records, folder }: VerbContext<Records>,
	graph = graphWorkedOn(records),
): string {
	const tried = records.meta.get(triedFromKey(folder));
	if (tried && Versions.isCheckout(tried)) return tried;
	const repo = checkoutOf(folder)?.main ?? folder;
	const beside = join(
		dirname(repo),
		[basename(repo), graph, "work"].filter(Boolean).join("-"),
	);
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
	const path = pathFromCaller(context, work);
	const tryLine = gbenchLine("try", path);
	const branch = Versions.freeBranch(folder, basename(work));
	const short = commit.slice(0, 7);
	if (!Versions.isCheckout(work))
		return {
			line: gitLine("worktree", "add", path, "-b", branch, short),
			how: `a version is a commit: make one folder to work in, beside your repository, change it, commit, then ${tryLine} (try takes that folder, the worktree's root); the same again for each next one`,
		};
	const isOriginal = records.versions.get(from)?.original === true;
	// a folder left on other code than what is measured from now: taken back to it
	return Versions.isBuiltOn(work, commit)
		? {
				line: tryLine,
				// V7-7: the line meant is the try, whichever verb says this
				how: `the next version: change ${path}, commit, then ${tryLine}`,
			}
		: {
				// switch never touches paths; the permissions hold no checkout (T72b)
				line: gitLine("-C", path, "switch", "-c", branch, short),
				how: `the next version, built on ${isOriginal ? "the original" : from}: in ${path} on a branch of its own, change it, commit, then ${tryLine} ${ASKS_ONCE}`,
				asks: ASKS_ONCE,
			};
}

/** What shows where a version lost a step: what it changes; for the original, its graph. */
export function lostStepLine(
	context: VerbContext<Records>,
	version: string,
): string {
	const { records } = context;
	const running = records.experiments.running();
	const original = running && originalIn(records, running);
	if (!original || version === original)
		return gbenchLine(
			"show",
			...(running ? [running.setup.file.read.workOn.graph] : []),
		);
	const shortOf = (name: string) =>
		Versions.named(Versions.at(context), name).commit.slice(0, 7);
	return gitLine("diff", shortOf(original), shortOf(version));
}
