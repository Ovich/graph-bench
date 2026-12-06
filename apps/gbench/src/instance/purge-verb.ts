// `gbench purge [<graph_id>] [--all]` (capture-hook#D14, #D24): the captured calls deleted, all, one graph's, or every
// record of the folder; the answer says what was removed. It reads the capture files first, so nothing the hook just
// wrote comes back after.
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Discovery } from "../discovery";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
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
			"--all purges every record of this folder: give it without a graph_id",
			[gbenchLine("purge", "--all"), gbenchLine("purge", graphId)],
		);
	if (request.args.length > 1)
		return refused(context, "purge", "purge takes one graph_id at most", [
			gbenchLine("purge", "<graph_id>"),
		]);
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock: context.clock,
	});
	if (all) {
		const captured = records.captured.count();
		const runs = records.runs.list({ limit: Number.MAX_SAFE_INTEGER }).length;
		records.purgeEverything();
		return answerOf(
			context,
			"purge",
			`purged every record of this folder: ${plural(runs, "run")}, ${plural(captured, "captured call")} and the rest of what the bench kept; the attached servers stay`,
			["gbench"],
			EXIT.done,
			{ runs, captured },
		);
	}
	if (graphId === undefined) {
		const removed = Calls.captured.purgeAll(records);
		return answerOf(
			context,
			"purge",
			`purged ${plural(removed, "captured call")} (every graph's)`,
			["gbench"],
			EXIT.done,
			{ removed },
		);
	}
	const known =
		records.graphs.get(graphId) !== undefined ||
		records.runs.countOf(graphId) > 0;
	if (!known)
		return refused(context, "purge", `no graph ${graphId} here`, [
			gbenchLine("brief"),
		]);
	const removed = Calls.captured.purgeOfGraph(records, {
		graphId,
		assistantIds: assistantIdsOf(context, graphId),
	});
	return answerOf(
		context,
		"purge",
		`purged ${plural(removed, "captured call")} of ${graphId}`,
		["gbench"],
		EXIT.done,
		{ removed, graphId },
	);
};

function assistantIdsOf(
	context: Parameters<VerbHandler>[0],
	graphId: string,
): string[] {
	const assistant = Discovery.open(context.records, context).assistantOf(
		graphId,
	);
	return assistant === undefined ? [] : [assistant];
}
