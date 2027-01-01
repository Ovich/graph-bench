// The one folder an agent works in: each of its commits can be a version, and the bench replays them from a copy of its own,
// so the folder is never needed again for one that was tried.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { checkoutOf } from "../lib/repository";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";
import { originalIn } from "./reading/experiment-state";

export interface NextVersion {
	/** What to run next: make the folder, take it back to the version built on, or try what it has committed. */
	line: string;
	/** What to do, in words. */
	how: string;
}

/** A git line, its words quoted as a shell needs. */
const gitLine = (...words: string[]) =>
	gbenchLine(...words).replace(/^gbench/, "git");

/** `start` proposes a folder to this checkout's agent: the one it goes on in once made. */
export function keepProposedFolder(context: VerbContext<Records>): void {
	const { records, folder } = context;
	Versions.workFolders.propose(
		records,
		workFolderOf(context),
		Versions.workFolders.ownerOf(records, folder),
	);
}

/**
 * The folder of a version this checkout's agent tried, its next ones written there too, typed from inside it or not;
 * never the repository's main checkout, which a person works in.
 */
export function keepWorkFolder(
	{ records, folder: typedIn }: VerbContext<Records>,
	tried: string,
): void {
	const folder = Versions.workFolders.ownerOf(records, typedIn);
	const checkout = checkoutOf(tried);
	const isTheirs = !checkout || checkout.root === checkout.main;
	if (!isTheirs) Versions.workFolders.keepTriedFrom(records, tried, folder);
}

/** The graph the experiment running, else the last one, works on. */
const graphWorkedOn = (records: Records): string | undefined =>
	(records.experiments.running() ?? records.experiments.list().at(-1))?.setup
		.file.read.workOn.graph;

/**
 * Where this checkout's agent last tried a version from, typed inside its work folder too, while it is a checkout still;
 * else a folder beside the repository's main checkout, never inside the person's tree (`../<repo>-<graph>-work`, T72): the one proposed to it, made
 * since or not, else one not there yet that no other checkout was proposed.
 */
export function workFolderOf(
	{ records, folder: typedIn }: VerbContext<Records>,
	graph = graphWorkedOn(records),
): string {
	const folder = Versions.workFolders.ownerOf(records, typedIn);
	const tried = Versions.workFolders.triedFrom(records, folder);
	if (tried && Versions.isCheckout(tried)) return tried;
	const project = checkoutOf(folder);
	const repo = project?.main ?? folder;
	const beside = join(
		dirname(repo),
		[basename(repo), graph, "work"].filter(Boolean).join("-"),
	);
	for (let n = 1; ; n++) {
		const work = n > 1 ? `${beside}-${n}` : beside;
		const proposedTo = Versions.workFolders.proposedTo(records, work);
		const isUsable = existsSync(work)
			? proposedTo === folder &&
				Versions.isCheckout(work) &&
				checkoutOf(work)?.common === project?.common
			: !proposedTo || proposedTo === folder;
		if (isUsable) return work;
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
				how: `the next version, built on ${isOriginal ? "the original" : from}: in ${path} on a branch of its own, change it, commit, then ${tryLine}`,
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
