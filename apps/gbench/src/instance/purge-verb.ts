// `gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>] [--all]` (capture-hook#D14, #D24): the captured calls deleted, all, one graph's, or every
// record of the folder; the answer says what was removed. It reads the capture files first, so nothing the hook just
// wrote comes back after.

import { EXIT } from "@graph-bench/contracts";
import { Calls, type CapturedPurge } from "../calls";
import { Capture, type ProcessProbe } from "../capture";
import { Discovery } from "../discovery";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { Runs } from "../runs";
import { removeRecordedFiles } from "./recorded-files";
import type { VerbHandler } from "./verb-routes";

const plural = (count: number, word: string) =>
	`${count} ${word}${count === 1 ? "" : "s"}`;

export const purgeVerb: VerbHandler = async (context, request) => {
	const { records } = context;
	const graphId = request.args[0];
	const all = request.flags.all === true;
	if (graphId !== undefined && all)
		return refused(
			context,
			"purge",
			"--all takes no target: it purges every record of this folder",
			[gbenchLine("purge", "--all"), gbenchLine("purge", graphId)],
		);
	if (request.args.length > 1)
		return refused(context, "purge", "purge takes one target at most", [
			gbenchLine("purge", "<graph_id>"),
		]);
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock: context.clock,
	});
	if (all) return purgedEverything(context);
	if (graphId !== undefined && isRunOrThreadAddress(graphId))
		return purgedRuns(context, graphId);
	if (graphId === undefined) {
		const purge = withWriters(records, Calls.captured.purgeAll(records));
		records.reclaimSpace();
		return answerOf(
			context,
			"purge",
			purgedLines(
				`purged ${plural(purge.calls, "captured call")} (every graph's)`,
				purge,
			),
			["gbench"],
			EXIT.done,
			{ removed: purge.calls, files: purge.files },
		);
	}
	const known =
		records.graphs.get(graphId) !== undefined ||
		records.runs.countOf(graphId) > 0;
	if (!known)
		return refused(context, "purge", `no graph ${graphId} here`, [
			gbenchLine("brief"),
		]);
	const purge = withWriters(
		records,
		Calls.captured.purgeOfGraph(records, {
			graphId,
			assistantIds: assistantIdsOf(context, graphId),
		}),
	);
	records.reclaimSpace();
	return answerOf(
		context,
		"purge",
		purgedLines(
			`purged ${plural(purge.calls, "captured call")} of ${graphId}`,
			purge,
		),
		["gbench"],
		EXIT.done,
		{ removed: purge.calls, graphId, files: purge.files },
	);
};

/** `<graph_id>/<run>`, `<graph_id>/thread:<id>`, `<graph_id>/@last` or a bare `@last`, as against a graph_id alone. */
const isRunOrThreadAddress = (typed: string) =>
	typed.includes("/") || typed.startsWith("@");

/** `purge <graph_id>/<run>` and `<graph_id>/thread:<id>`: the captured calls of that run, or of every run of that thread. */
function purgedRuns(context: Parameters<VerbHandler>[0], typed: string) {
	const addressed = Runs.addressed(context, "purge", typed);
	if ("exit" in addressed) return addressed;
	const { address, runIds } = addressed;
	const purge = Calls.captured.purgeOfRuns(context.records, runIds);
	context.records.reclaimSpace();
	return answerOf(
		context,
		"purge",
		purge.calls === 0
			? `nothing captured for ${address}`
			: [
					`purged ${plural(purge.calls, "captured call")} of ${address}`,
					`rewrote ${plural(purge.rewritten.length, "capture file")} without their lines`,
				].join("\n"),
		["gbench"],
		EXIT.done,
		{ removed: purge.calls, address, files: { rewritten: purge.rewritten } },
	);
}

/** What a purge removed, each kind on a line: the rows, the raw capture files, and the files it had to leave (D34d). */
function purgedLines(rows: string, purge: CapturedPurge): string {
	const { removed, kept } = purge.files;
	return [
		rows,
		`removed ${plural(removed.length, "capture file")} from the capture folder`,
		...kept.map(
			(file) =>
				`left ${file.name}: ${file.why}; its calls are deleted from the records only`,
		),
	].join("\n");
}

/** `purge --all`: every record of the folder, its capture files, its lab folders; the attached servers stay. */
function purgedEverything(context: Parameters<VerbHandler>[0]) {
	const { records } = context;
	const runs = records.runs.list({ limit: Number.MAX_SAFE_INTEGER }).length;
	const removal = removeRecordedFiles(records);
	const { labs, labsFolder } = removal;
	const purge = withWriters(records, removal.captured);
	records.purgeEverything();
	return answerOf(
		context,
		"purge",
		[
			`purged every record of this folder: ${plural(runs, "run")}, ${plural(purge.calls, "captured call")} and the rest of what the bench kept; the attached servers stay`,
			`removed ${plural(purge.files.removed.length, "capture file")} and ${plural(labs, "lab folder")} (${labsFolder})`,
			...purge.files.kept.map((file) => `left ${file.name}: ${file.why}`),
		].join("\n"),
		["gbench"],
		EXIT.done,
		{ runs, captured: purge.calls, labs, files: purge.files },
	);
}

function assistantIdsOf(
	context: Parameters<VerbHandler>[0],
	graphId: string,
): string[] {
	const assistant = Discovery.open(context.records, context).assistantOf(
		graphId,
	);
	return assistant === undefined ? [] : [assistant];
}

/**
 * A capture file left because a process still writes it names what that process is (dev-mode fix): the attached
 * server, or another program named by its command line. Nothing is stopped: the person or the agent decides.
 */
export function withWriters(
	records: Parameters<VerbHandler>[0]["records"],
	purge: CapturedPurge,
	probe?: ProcessProbe,
): CapturedPurge {
	const { kept } = purge.files;
	if (kept.length === 0) return purge;
	const writers = Capture.writersIn(
		records.project.captureFolder,
		records.servers.list().map((server) => server.url),
		probe,
	);
	const roles = new Map(
		writers.map((writer) => [writer.pid, Capture.writerRole(writer)]),
	);
	return {
		...purge,
		files: {
			...purge.files,
			kept: kept.map((file) => {
				const role = roles.get(Number.parseInt(file.name, 10));
				return role === undefined
					? file
					: { ...file, why: `${file.why}: ${role}` };
			}),
		},
	};
}
