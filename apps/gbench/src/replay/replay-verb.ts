// `gbench replay <case> --version <v> [--through <node>] [--dry]` (node-replay#D9): one scratch sample outside an
// experiment, checked before any spend, priced and printed; at most three per case and version.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Cost, capGate } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { VersionRefused, Versions, versionHoldSeconds } from "../versions";
import { REPLAY_RUN_LIMIT_S, SCRATCH_SAMPLES_MOST } from "./consts";
import { checkReplay } from "./replay-check";
import { estimateSample } from "./replay-estimate";
import { capturedOfRecords, replayOnce } from "./replay-once";
import { ReplayFailed, ReplayRefused } from "./replay-refused";
import { runOnLines, sampleHead } from "./sample-show";

type ReplayContext = VerbContext<Records>;

/** NEW-24: a node that made no model call: its samples cost nothing, so nothing tells versions apart on cost. */
export const noCallsWords = (node: string) =>
	`warning: ${node} made no model call in its recorded run: a sample costs nothing and compares nothing on cost`;

/** How long the CLI holds a replay: the version served first, then the run. */
export function replayHoldSeconds(flags: VerbRequest["flags"]): number {
	return versionHoldSeconds(flags) + REPLAY_RUN_LIMIT_S;
}

export async function replayVerb(
	context: ReplayContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	let release = () => {};
	try {
		return await replayAnswer(context, request, (held) => {
			release = held;
		});
	} catch (error) {
		if (error instanceof ReplayFailed)
			return answerOf(
				context,
				"replay",
				error.message,
				error.next,
				EXIT.failed,
				{
					failed: error.message,
				},
			);
		if (error instanceof ReplayRefused || error instanceof VersionRefused)
			return refused(context, "replay", error.message, error.next);
		throw error;
	} finally {
		release();
	}
}

async function replayAnswer(
	context: ReplayContext,
	request: VerbRequest,
	/** Told how to let the version go once the replay is done with it. */
	keep: (release: () => void) => void,
): Promise<VerbAnswer> {
	const [caseName] = request.args;
	const versionName = request.flags.version;
	if (!caseName || typeof versionName !== "string")
		return refused(context, "replay", "replay takes a case and --version", [
			"gbench replay <case> --version v2 --dry",
		]);
	const { records } = context;
	const found = Cases.named(records, caseName);
	if (!found)
		return refused(context, "replay", `no case ${caseName}`, [
			"gbench lab --from-runs <graph_id> --node <node> --tag <t>",
		]);
	const holder = Cases.heldBackBy(records, found.tag);
	const [tuning] = Cases.tagged(records, holder?.setup.cases?.tuning ?? "");
	if (holder)
		return refused(
			context,
			"replay",
			`${found.name} is a test case of exp:${holder.n}, held back from tuning: only gbench confirm replays it; nothing sent`,
			[
				gbenchLine(
					"replay",
					tuning?.name ?? "<case>",
					"--version",
					versionName,
					"--dry",
				),
			],
		);
	const through =
		typeof request.flags.through === "string"
			? request.flags.through
			: undefined;
	const dry = request.flags.dry === true;
	const prefix = `scratch/${found.name}/${versionName}/`;
	const k = records.samples.countWithPrefix(prefix) + 1;
	if (!dry && k > SCRATCH_SAMPLES_MOST)
		return refused(
			context,
			"replay",
			`${SCRATCH_SAMPLES_MOST} scratch samples of ${found.name} on ${versionName} already: more are an experiment's`,
			[gbenchLine("show", "sample", `${prefix}${SCRATCH_SAMPLES_MOST}`)],
		);
	const readyLimitS = Number(request.flags.for);
	const target = await checkReplay(Versions.at(context), found, versionName, {
		...(through ? { through } : {}),
		...(Number.isFinite(readyLimitS) && readyLimitS > 0 ? { readyLimitS } : {}),
	});
	keep(target.served.release);
	const estimate = estimateSample(records, found, through);
	// node-replay#D17: a scratch sample is paid, under the project's cap; a node that called no model is free
	const unpricedOk = request.flags["unpriced-ok"];
	const overCap = estimate.calls
		? capGate(
				records,
				estimate.cost,
				`a scratch replay of ${found.name} on ${versionName} (priced from ${plural(estimate.calls, "recorded call")})`,
				{
					models: estimate.unpricedModels,
					sendLine: gbenchLine(
						"replay",
						found.name,
						"--version",
						versionName,
						...(through ? ["--through", through] : []),
					),
					...(typeof unpricedOk === "string" ? { ok: unpricedOk } : {}),
				},
			)
		: undefined;
	if (overCap && !dry)
		return refused(context, "replay", overCap.refused, overCap.next);
	const commit = target.version.commit.slice(0, 7);
	if (dry)
		return answerOf(
			context,
			"replay",
			`${found.name} on ${versionName} ${commit}${through ? ` through ${through}` : ""} · est. ${moneyText(estimate.cost)}/sample (from ${plural(estimate.calls, "recorded call")}) · nothing sent${estimate.calls ? "" : `\n${noCallsWords(found.node)}`}${overCap ? `\nsent now it would be refused: ${overCap.refused.replace(/; nothing sent$/, "")}` : ""}`,
			overCap?.next ?? [
				gbenchLine(
					"replay",
					found.name,
					"--version",
					versionName,
					...(through ? ["--through", through] : []),
				),
			],
			// NEW-14: a dry run that would be refused exits as the refusal does
			overCap ? EXIT.refused : EXIT.done,
			{ estimate },
		);
	const id = `${prefix}${k}`;
	const sample = await replayOnce(target, found, {
		id,
		...(through ? { through } : {}),
		priceOf: (model, usage) => Cost.ofUsage({ records }, model, usage).cost,
		capturedOf: capturedOfRecords(records),
	});
	records.samples.add(sample);
	return answerOf(
		context,
		"replay",
		[sampleHead(sample, found.node), ...runOnLines(found)].join("\n"),
		[gbenchLine("show", "sample", id)],
		EXIT.done,
		{ sample },
	);
}
