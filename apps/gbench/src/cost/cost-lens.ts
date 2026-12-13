// `gbench show <run> --cost` (cost-cache#D18, #D34): the headline, then per node costliest first; `next:` the
// costliest node's first call.
import {
	type CallCost,
	callNumberOf,
	type DollarsByKind,
	EXIT,
	isModelCall,
	type RunCost,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText, percentText } from "../lib/money-text";
import { aboutAddress, answerOf } from "../lib/verb-answers";
import type { CallRecord, Records, RunRow } from "../records";

/** What cost/ reads: the folder's records, the project's prices beside them (`records.project.folder`). */
export interface CostContext {
	records: Records;
}

/** A missing cost and its why (cost-cache §6, US4): `no price`, `no price: model not in state`. */
export function noPriceText(why: string | undefined): string {
	return !why || why === "no price" ? "no price" : `no price: ${why}`;
}

/** A call's cost as every verb prints it: its money, or no price and why. */
export const callCostText = (cost: CallCost): string =>
	cost.cost === null ? noPriceText(cost.why) : moneyText(cost.cost);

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
		`${cost.calls} calls`,
		`in ${cost.input}`,
		`out ${cost.output}`,
		`${cost.readShare === null ? "—" : percentText(cost.readShare)} of input read from the cache`,
		...(cost.fromState ? ["from state"] : []),
	].join(" · ");
}

function nodeLine(node: RunCost["perNode"][number]): string {
	return [
		node.path.join("/") || "—",
		String(node.calls),
		node.cost === null ? noPriceText(node.why) : moneyText(node.cost),
		percentText(node.share),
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
