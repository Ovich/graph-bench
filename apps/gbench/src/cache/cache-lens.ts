// `gbench show <run> --cache [--node <path>]` (cost-cache#D18, #D34): the headline, each call one line, the double
// writes, the rules broken; `next:` the first written call's show, else the first call's.
import {
	type CacheCall,
	type CacheRun,
	EXIT,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { callCostText } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText, percentText } from "../lib/money-text";
import { aboutAddress, answerOf } from "../lib/verb-answers";
import type { Records, RunRow } from "../records";

function headline(cache: CacheRun): string {
	return `cache: ${cache.share === null ? "—" : percentText(cache.share)} of input read · read ${cache.read} · written ${cache.written} · plain ${cache.plain}`;
}

function tokensOf(call: CacheCall): number | null {
	switch (call.outcome) {
		case "read":
			return call.read;
		case "written":
		case "double write":
			return call.written;
		case "plain":
			return call.plain;
		case "failed":
		case "no usage":
			return null;
	}
}

function splitText(call: CacheCall): string[] {
	if (!call.written) return [];
	return call.split === "not reported"
		? ["split not reported"]
		: [`5m ${call.split.fiveMin} · 1h ${call.split.oneHour}`];
}

function callLine(call: CacheCall): string {
	const tokens = tokensOf(call);
	return [
		call.call,
		call.path.join("/"),
		`${call.outcome}${tokens === null ? "" : ` ${tokens}`}`,
		...(call.cause ? [`cause: ${call.cause}`] : []),
		...(call.outcome === "failed"
			? call.error
				? [call.error]
				: []
			: [callCostText(call.cost)]),
		...splitText(call),
	].join("  ");
}

export function cacheLensOf(
	context: { records: Records },
	run: RunRow,
	cache: CacheRun,
): VerbAnswer {
	const address = `${run.graphId}/${run.name}`;
	const lines = [
		headline(cache),
		...(cache.followedLive
			? []
			: ["not followed live: no markers, no cause, no timeline"]),
		...cache.doubleWrites.map(
			(group) =>
				`double write: ${group.calls.join(", ")} wrote ${group.prefixTokens} each · ${group.writtenTwice} written twice · ${group.cost === null ? "— (no price)" : moneyText(group.cost)} · fix: ${group.fix}`,
		),
		...(cache.rulesBroken.length
			? cache.rulesBroken.map(
					(broken) =>
						`rule broken: ${broken.call}  ${broken.rule} (${broken.found})`,
				)
			: ["rules: none broken"]),
		// V3-1: the run's summary first, so a cap cuts only the per-call rows
		...cache.calls.map(callLine),
	];
	const shown =
		cache.calls.find((call) => call.outcome === "written") ?? cache.calls[0];
	const next = shown
		? [gbenchLine("show", `${address}/${shown.call}`)]
		: [gbenchLine("show", address)];
	return aboutAddress(
		context,
		answerOf(context, "cache", lines.join("\n"), next, EXIT.done, cache),
		address,
	);
}
