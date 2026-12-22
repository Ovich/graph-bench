// `gbench projects` as text (index slice #1242 §6): the index's rows, one per line, and the app data's path and size.
import type { ProjectEntry, ProjectsAnswer } from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";
import { sizeWords } from "../lib/size-words";

function stateWords(entry: ProjectEntry): string {
	if (entry.newer) return "from a newer gbench";
	if (entry.state === "gone") return "folder gone";
	if (entry.state === "running")
		return entry.graphRunning ? "running · a graph is running" : "running";
	return "stopped";
}

/** T59a: what the size is made of, its parts that hold anything: ` (records 1.2 GB, captures 40 MB, …)`. */
function splitWords({ split }: ProjectEntry): string {
	const parts = Object.entries(split ?? {}).filter(([, bytes]) => bytes > 0);
	return parts.length
		? ` (${parts.map(([part, bytes]) => `${part} ${sizeWords(bytes)}`).join(", ")})`
		: "";
}

function row(entry: ProjectEntry): string {
	const last = entry.lastRun
		? `last ${entry.lastRun.graph}/${entry.lastRun.run} ${localTimeText(entry.lastRun.startedAt)} · ${entry.lastRun.status}`
		: "no run";
	const where = entry.folderGone
		? (entry.folder ?? "no instance record")
		: `${entry.url ?? "no port yet"}  ${entry.folder}`;
	return `  ${entry.name}${entry.within ? ` · ${entry.within}` : ""}  ${stateWords(entry)} · ${entry.runs} run${entry.runs === 1 ? "" : "s"} · ${sizeWords(entry.bytes)}${splitWords(entry)} · ${last}\n    ${where}  (${entry.key})`;
}

export function projectsText(listing: ProjectsAnswer): string {
	const head = `app data ${listing.home} · ${sizeWords(listing.totalBytes)} on disk · ${listing.projects.length} project home${listing.projects.length === 1 ? "" : "s"}`;
	return listing.projects.length === 0
		? `${head}\n  none yet: gbench <url> in a project folder starts one`
		: [head, ...listing.projects.map(row)].join("\n");
}
