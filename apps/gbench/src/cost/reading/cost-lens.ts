// `gbench show <run> --cost` (cost-cache#D18, #D34): the headline, then per node costliest first; `next:` the
// costliest node's first call.
import {
	type CallCost,
	callNumberOf,
	type DollarsByKind,
	EXIT,
	isModelCall,
	noPriceWordsOf,
	type RunCost,
	shareText,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../../lib/command-lines";
import { moneyText } from "../../lib/money-text";
import { plural } from "../../lib/plural";
import { aboutAddress, answerOf } from "../../lib/verb-answers";
import type { CallRecord, RecordsReader, RunRow } from "../../records/reader";

/** What cost/ reads: the folder's records, the project's prices beside them (`records.project.folder`). */
export interface CostContext {
	records: RecordsReader;
}

/** A call's cost as every verb prints it: its money, or no price and why. */
export const callCostText = (cost: CallCost): string =>
	cost.cost === null ? noPriceWordsOf(cost.why) : moneyText(cost.cost);

/** A run's cost as every verb prints it (cost-cache#D34). */
export const costText = (cost: number | null) =>
	cost === null ? "— (no call priced)" : moneyText(cost);

/** A cost in its four parts, as `--cost` and `show <run>/<call>` print them. */
export const dollarsByKindText = (dollars: DollarsByKind): string =>
	[
		`cache read ${moneyText(dollars.read)}`,
		`cache written ${moneyText(dollars.written)}`,
		`input, not cached ${moneyText(dollars.plain)}`,
		`output ${moneyText(dollars.output)}`,
	].join(" · ");

function headline(cost: RunCost): string {
	return [
		`cost ${costText(cost.cost)}`,
		plural(cost.calls, "call"),
		`in ${cost.input}`,
		`out ${cost.output}`,
		`${cost.readShare === null ? "—" : shareText(cost.readShare)} of input read from the cache`,
		...(cost.fromState ? ["from state"] : []),
	].join(" · ");
}

function nodeLine(node: RunCost["perNode"][number]): string {
	return [
		node.path.join("/") || "—",
		String(node.calls),
		node.cost === null ? noPriceWordsOf(node.why) : moneyText(node.cost),
		shareText(node.share),
		`read ${node.read} · written ${node.written} · not cached ${node.plain}`,
		`out ${node.output}`,
	].join("  ");
}

export function costLensOf(
	context: CostContext,
	run: RunRow,
	cost: RunCost,
	calls: CallRecord[],
): VerbAnswer {
	const address = `${run.graphId}/${run.name}`;
	const lines = [
		headline(cost),
		...(cost.notPriced ? [`${cost.notPriced} calls not priced`] : []),
		...(cost.dollars ? [`by kind: ${dollarsByKindText(cost.dollars)}`] : []),
		...cost.perNode.flatMap((node) => [
			nodeLine(node),
			...(node.dollars
				? [`  by kind: ${dollarsByKindText(node.dollars)}`]
				: []),
		]),
	];
	const costliest = cost.perNode[0]?.path.join("/");
	const first = calls.find(
		(call) => isModelCall(call) && call.path.join("/") === costliest,
	);
	const next =
		first?.n === undefined
			? [gbenchLine("show", address)]
			: [gbenchLine("show", `${address}/${callNumberOf(first.n)}`)];
	return aboutAddress(
		context,
		answerOf(context, "cost", lines.join("\n"), next, EXIT.done, cost),
		address,
	);
}
