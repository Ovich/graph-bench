// `gbench projects` as text (index slice #1242 §6): the index's rows, one per line, and the app data's path and size.
import type {
	ProjectEntry,
	ProjectGoes,
	ProjectsAnswer,
} from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { sizeWords } from "../lib/size-words";
import { hubPort, hubUrlOf } from "./hub-record";

function stateWords(entry: ProjectEntry): string {
	if (entry.newer) return "from a newer gbench";
	if (entry.state === "gone") return "folder gone";
	if (entry.state === "running")
		return entry.graphRunning ? "running · a graph is running" : "running";
	return "stopped";
}

const dayOf = (iso: string) => localTimeText(iso).slice(0, 10);

/** T63: when a part goes on its own: `3 worktrees, 2 go after 14 days unused, from 2027-01-03`. */
function goesWords(part: string, goes: ProjectGoes | undefined): string {
	if (part === "versions" && goes?.worktrees) {
		const { worktrees, unneeded, unusedDays, firstAt } = goes;
		const going = unneeded
			? `${unneeded} go${unneeded === 1 ? "es" : ""} after ${unusedDays} days unused${firstAt ? `, from ${dayOf(firstAt)}` : ""}`
			: "each needed by an unfinished experiment";
		return `: ${plural(worktrees, "worktree")}, ${going}`;
	}
	const { gather, upgrade } = goes?.copiesUntil ?? {};
	if (part !== "copies" || !(gather || upgrade)) return "";
	const kept = [
		gather && `gather copies kept until ${dayOf(gather)}`,
		upgrade && `upgrade copies kept until ${dayOf(upgrade)}`,
	].filter(Boolean);
	return `: ${kept.join(", ")}`;
}

/** T59a, T63: what the size is made of, its parts that hold anything, and when what goes on its own goes:
 * ` (records 1.2 GB; versions 2 GB: 3 worktrees, …; …)`. */
function splitWords({ split, goes }: ProjectEntry): string {
	const parts = Object.entries(split ?? {}).filter(([, bytes]) => bytes > 0);
	return parts.length
		? ` (${parts.map(([part, bytes]) => `${part} ${sizeWords(bytes)}${goesWords(part, goes)}`).join("; ")})`
		: "";
}

function row(entry: ProjectEntry): string {
	const last = entry.lastRun
		? `last ${entry.lastRun.graph}/${entry.lastRun.run} ${localTimeText(entry.lastRun.startedAt)} · ${entry.lastRun.status}`
		: "no run";
	const where = entry.folderGone
		? `${entry.folder ?? "no instance record"} · delete it on the index: ${hubUrlOf(hubPort())}`
		: `${entry.url ?? "no port yet"}  ${entry.folder}`;
	return `  ${entry.name}${entry.within ? ` · ${entry.within}` : ""}  ${stateWords(entry)} · ${entry.runs} run${entry.runs === 1 ? "" : "s"} · ${sizeWords(entry.bytes)}${splitWords(entry)} · ${last}\n    ${where}  (${entry.key})`;
}

export function projectsText(listing: ProjectsAnswer): string {
	const head = `app data ${listing.home} · ${sizeWords(listing.totalBytes)} on disk · ${listing.projects.length} project home${listing.projects.length === 1 ? "" : "s"}`;
	return listing.projects.length === 0
		? `${head}\n  none yet: gbench <url> in a project folder starts one`
		: [head, ...listing.projects.map(row)].join("\n");
}
