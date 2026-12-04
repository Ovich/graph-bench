// `gbench show <run> --cost` (cost-cache#D18, #D34): the headline, then per node costliest first; `next:` the
// costliest node's first call.
import {
	type CallCost,
	callNumberOf,
	EXIT,
	type RunCost,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText, noPriceText, percentText } from "../lib/money-text";
import { aboutAddress, answerOf } from "../lib/verb-answers";
import type { CallRecord, Records, RunRow } from "../records";

/** What cost/ reads: the folder's records, the project's prices beside them (`records.project.folder`). */
export interface CostContext {
	records: Records;
}

/** A run's cost as every verb prints it (cost-cache#D34). */
export const costText = (cost: number | null) =>
	cost === null ? "— (no call priced)" : moneyText(cost);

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

function nodeLine(
	node: RunCost["perNode"][number],
	whyOf: (path: string[]) => string,
): string {
	return [
		node.path.join("/") || "—",
		String(node.calls),
		node.cost === null ? whyOf(node.path) : moneyText(node.cost),
		percentText(node.share),
		`read ${node.read} · written ${node.written} · plain ${node.plain}`,
		`out ${node.output}`,
	].join("  ");
}

export function costLensOf(
	context: CostContext,
	run: RunRow,
	cost: RunCost,
	calls: CallRecord[],
	priceOf: (call: CallRecord) => CallCost,
): VerbAnswer {
	// D13: an unpriced node names its first unpriced call's why
	const whyOf = (path: string[]) =>
		noPriceText(
			calls
				.filter(
					(call) =>
						call.kind === "model" && call.path.join("/") === path.join("/"),
				)
				.map(priceOf)
				.find((priced) => priced.cost === null)?.why,
		);
	const address = `${run.graphId}/${run.name}`;
	const lines = [
		headline(cost),
		...cost.perNode.map((node) => nodeLine(node, whyOf)),
		...(cost.notPriced ? [`${cost.notPriced} calls not priced`] : []),
	];
	const costliest = cost.perNode[0]?.path.join("/");
	const first = calls.find(
		(call) => call.kind === "model" && call.path.join("/") === costliest,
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
