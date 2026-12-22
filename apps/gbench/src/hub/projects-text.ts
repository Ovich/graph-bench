// `gbench projects` as text (index slice #1242 §6): the index's rows, one per line, and the app data's path and size.
import type { ProjectEntry, ProjectsAnswer } from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";

export function sizeWords(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function stateWords(entry: ProjectEntry): string {
	if (entry.newer) return "from a newer gbench";
	if (entry.state === "gone") return "folder gone";
	if (entry.state === "running")
		return entry.graphRunning ? "running · a graph is running" : "running";
	return "stopped";
}

function row(entry: ProjectEntry): string {
	const last = entry.lastRun
		? `last ${entry.lastRun.graph}/${entry.lastRun.run} ${localTimeText(entry.lastRun.startedAt)} · ${entry.lastRun.status}`
		: "no run";
	const where = entry.folderGone
		? (entry.folder ?? "no instance record")
		: `${entry.url ?? "no port yet"}  ${entry.folder}`;
	return `  ${entry.name}${entry.within ? ` · ${entry.within}` : ""}  ${stateWords(entry)} · ${entry.runs} run${entry.runs === 1 ? "" : "s"} · ${sizeWords(entry.bytes)} · ${last}\n    ${where}  (${entry.key})`;
}

export function projectsText(listing: ProjectsAnswer): string {
	const head = `app data ${listing.home} · ${sizeWords(listing.totalBytes)} on disk · ${listing.projects.length} project home${listing.projects.length === 1 ? "" : "s"}`;
	return listing.projects.length === 0
		? `${head}\n  none yet: gbench <url> in a project folder starts one`
		: [head, ...listing.projects.map(row)].join("\n");
}
