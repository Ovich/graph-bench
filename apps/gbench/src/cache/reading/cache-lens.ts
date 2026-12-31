// `gbench show <run> --cache [--node <path>]` (cost-cache#D18, #D34): the headline, each call one line, the double
// writes, the rules broken; `next:` the first written call's show, else the first call's.
import {
	type CacheCall,
	type CacheRun,
	causeWordsOf,
	type DoubleWrite,
	EXIT,
	type ExpiredCache,
	shareText,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { callCostText } from "../../cost/reading";
import { gbenchLine } from "../../lib/command-lines";
import { moneyText } from "../../lib/money-text";
import { aboutAddress, answerOf } from "../../lib/verb-answers";
import type { RecordsReader, RunRow } from "../../records/reader";

/** What the cache saved once its extra writes are paid; nothing at zero. */
function savedText({ saved, onWrites }: CacheRun): string[] {
	const net = (saved ?? 0) - (onWrites ?? 0);
	if (net > 0) return [`saved ${moneyText(net)} net`];
	return net < 0 ? [`${moneyText(-net)} more than with no cache`] : [];
}

function headline(cache: CacheRun): string {
	return [
		`cache: ${cache.share === null ? "—" : shareText(cache.share)} of input read`,
		`read ${cache.read}`,
		`written ${cache.written}`,
		`not cached ${cache.plain}`,
		...savedText(cache),
	].join(" · ");
}

function doubleWriteText(group: DoubleWrite): string {
	const calls = group.calls.join(", ");
	const who = group.calls.length > 2 ? "all wrote" : "both wrote";
	const part = `${group.approximate ? "≈ " : ""}${group.prefixTokens}`;
	return `double write: ${calls} ${who} the same ${part} tokens · ${group.approximate ? "≈ " : ""}${group.writtenTwice} written twice · ${group.cost === null ? "— (no price)" : moneyText(group.cost)}`;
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
		`${call.outcome === "plain" ? "not cached" : call.outcome}${tokens === null ? "" : ` ${tokens}`}`,
		...(call.cause ? [`cause: ${causeWordsOf(call)}`] : []),
		...(call.outcome === "failed"
			? call.error
				? [call.error]
				: []
			: [callCostText(call.cost)]),
		...splitText(call),
		...missedText(call),
	].join("  ");
}

/** `228075 tokens had expired within the hour: a 1 h cache would have read them, $0.0132 saved, its dearer write deducted`. */
export function expiredText({ tokens, isEstimate, saved }: ExpiredCache) {
	const worth =
		saved === null
			? " (no price)"
			: saved > 0
				? `, ${moneyText(saved)} saved, its dearer write deducted`
				: ", but its dearer write would have cost more";
	return `${isEstimate ? "≈ " : ""}${tokens} tokens had expired within the hour: a 1 h cache would have read them${worth}`;
}

/** `missed ≈ 580, sent before by agent/r1/0003 · $0.0012`. */
function missedText(call: CacheCall): string[] {
	if (call.expired)
		return [
			`${call.expiredIsEstimate ? "≈ " : ""}${call.expired} expired since ${call.missedFrom}`,
		];
	if (!call.missed) return [];
	const price = call.missedCost ? ` · ${moneyText(call.missedCost)}` : "";
	return [
		`missed ${call.missedIsEstimate ? "≈ " : ""}${call.missed}, sent before by ${call.missedFrom}${price}`,
	];
}

export function cacheLensOf(
	context: { records: RecordsReader },
	run: RunRow,
	cache: CacheRun,
): VerbAnswer {
	const address = `${run.graphId}/${run.name}`;
	const lines = [
		headline(cache),
		...(cache.followedLive
			? []
			: ["not followed live: no markers, no cause, no timeline"]),
		...(cache.expired ? [expiredText(cache.expired)] : []),
		...cache.doubleWrites.map(doubleWriteText),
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
