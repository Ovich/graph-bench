// `gbench show '@today'`, `'@2026-12-24T14:00..15:30'`: a time's runs, or one view over them (`--cost`), the page's own
// range answer as text. Bounded by the newest whole runs, the totals always there.
import {
	EXIT,
	noCallWordsOf,
	nothingWordsOf,
	type RangeAnswer,
	type RangeGraphNode,
	type RangeRun,
	type RangeViews,
	shareText,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Cache } from "../cache";
import { costText } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { rangeOf } from "./range";

const VIEW_FLAGS = ["client", "state", "cost", "cache", "store"] as const;

const bareOf = (typed: string) => typed.replace(/^gbench:\/\/[^/]+\//, "");
export const isRangeAddress = (typed = ""): boolean =>
	/^@(today|yesterday|\d)/.test(bareOf(typed));

/** The local day, or the part of it, an address names; undefined for one there is none of. */
function betweenOf(typed: string) {
	const [, day = "", from = "00:00", to = "24:00"] =
		/^@(today|yesterday|\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d)\.\.(\d\d:\d\d))?$/.exec(
			bareOf(typed),
		) ?? [];
	const date = new Date();
	if (day === "yesterday") date.setDate(date.getDate() - 1);
	const said = /^\d/.test(day)
		? day
		: localTimeText(date.toISOString()).slice(0, 10);
	const at = (hour: string) => new Date(`${said}T${hour}`);
	// a 31st of June would be read as July's first
	const isDay = localTimeText(`${said}T00:00`).startsWith(said);
	return day && isDay && at(from) < at(to)
		? { day: said, from: at(from).toISOString(), to: at(to).toISOString() }
		: undefined;
}

type CacheNode = RangeViews["cache"]["totals"]["perNode"][number];
type Tokens = Pick<CacheNode, "share" | "read" | "written" | "plain">;
const tokensText = ({ share, read, written, plain }: Tokens) =>
	`${share === null ? "—" : shareText(share)} of input from the cache: read ${read}, written ${written}, not cached ${plain}`;

/** What a view says of a run under its line, one line per row; `nothing`, the words of what it has nothing of. */
const ROW_TEXT: {
	[View in keyof RangeViews]?: (
		row: RangeViews[View]["row"],
		nothing: string | undefined,
	) => string;
} = {
	client: ({ in: given, out, output }, nothing) =>
		[
			...given.map(({ kind, value }) => `${kind} ${JSON.stringify(value)}`),
			out.length ? plural(out.length, "custom event") : (nothing ?? "none out"),
			`output ${output ? JSON.stringify(output) : "not recorded"}`,
		].join(" · "),
	state: ({ changes, stepsRecorded, endRecorded, mismatches }) =>
		`${endRecorded ? `changed ${changes.map(({ channel }) => channel).join(", ") || "nothing"}` : "what it ended with was not kept: what it changed is not known"}${stepsRecorded ? "" : " · no step recorded"}${mismatches.length ? ` · ${mismatches.length} against the schema` : ""}`,
	cache: (row) =>
		`${tokensText(row)} · ${plural(row.doubleWrites.length, "double write")}`,
	store: ({ ops }) =>
		[...Map.groupBy(ops, ({ op, miss }) => `${op}${miss ? " missed" : ""}`)]
			.map(([op, its]) => `${op} ${its.length}`)
			.join(" · "),
};

const callsText = (of: { calls: number; cost: number | null }) =>
	`${plural(of.calls, "call")}${of.calls ? ` · ${costText(of.cost)}` : ""}`;

const runText = (run: RangeRun, said: string[]) =>
	[
		`  ${run.address}  ${run.status}  ${localTimeText(run.startedAt)}  ${run.calls || run.callsFrom === "stream" ? callsText(run) : noCallWordsOf(run)}${run.nested.length ? `  calls ${[...new Set(run.nested.map(({ graphId }) => graphId))].join(", ")}` : ""}${run.error ? `  ${run.error}` : ""}`,
		...said.map((line) => `    ${line}`),
	].join("\n");

type Node =
	| RangeViews["cost"]["totals"]["perNode"][number]
	| CacheNode
	| RangeGraphNode;
// of a graph's node, what is 0 is left out: not every run keeps its tasks, its calls and its store
const nodeText = (node: Node) =>
	"node" in node
		? [
				`  ${node.node}  in ${plural(node.runs, "run")}${node.failed ? `, ${node.failed} failed` : ""}`,
				...(node.calls ? [callsText(node)] : []),
				...(node.storeOps ? [plural(node.storeOps, "store operation")] : []),
			].join(" · ")
		: `  ${node.graphId}/${node.path.join("/")}  ${callsText(node)} · ${"missed" in node ? `${tokensText(node)} · ${node.missedIsEstimate ? "≈ " : ""}${node.missed} more could have been read` : `${shareText(node.share)} of the cost`}`;

/** The first of them that fit, at least one. */
function fitting<Item>(items: Item[], chars: number): Item[] {
	let used = 0;
	const over = items.findIndex((item) => {
		used += (typeof item === "string" ? item : JSON.stringify(item)).length + 1;
		return used > chars;
	});
	return over < 0 ? items : items.slice(0, Math.max(1, over));
}

/** The newest runs and the first nodes that fit, and what was left out of `all` runs. */
function bounded<R, N>(runs: R[], nodes: N[], chars: number, all: number) {
	const its = fitting(nodes, chars / 3);
	const kept = fitting(runs, chars - JSON.stringify(its).length);
	const left = (shown: number, of: number, what: string) =>
		shown < of ? [`${of - shown} of ${of} ${what} left out`] : [];
	return {
		runs: kept.toReversed(),
		nodes: its,
		cut: [
			...left(kept.length, all, "runs, the earlier ones,"),
			...left(its.length, nodes.length, "nodes"),
		],
	};
}

/** `gbench show` of a time, its text and its data each within `chars`. */
export async function showRange(
	context: VerbContext<Records>,
	typed: string,
	flags: Record<string, string | boolean>,
	chars: number,
): Promise<VerbAnswer> {
	const between = betweenOf(typed);
	const flag = VIEW_FLAGS.find((each) => flags[each] === true);
	const other = Object.keys(flags).find(
		(each) => each !== flag && each !== "graph" && each !== "max",
	);
	const view = flag ? [`--${flag}`] : [];
	if (!between || other)
		return refused(
			context,
			"show",
			between
				? `a time's runs take --graph <id>, --max and one of ${VIEW_FLAGS.map((each) => `--${each}`).join(", ")}, not --${other} too`
				: `no time ${bareOf(typed) || "given"}: @today, @yesterday, @2026-12-24 or @2026-12-24T14:00..15:30, in local time`,
			[gbenchLine("show", between ? typed : "@today", ...view)],
		);
	const { day, from, to } = between;
	const graph = typeof flags.graph === "string" ? flags.graph : undefined;
	const asked = [...view, ...(graph ? ["--graph", graph] : [])];
	const lineOf = (address: string, ...more: string[]) =>
		gbenchLine("show", address, ...asked, ...more);
	// with no view asked, the calls' own totals: how many failed, were cut
	const shownView = flag ?? (graph ? "graph" : "calls");
	const answer: RangeAnswer<unknown> = await rangeOf(
		context.records,
		shownView,
		{ from, to, ...(graph ? { graph: [graph] } : {}) },
	);
	const { rows, nothing, graphs, newest } = answer;
	const {
		perNode,
		sums,
		steps: _,
		...totals
	} = answer.totals as RangeAnswer<unknown>["totals"] & {
		perNode?: Node[];
	} & Partial<
			Pick<RangeViews["calls"]["totals"], "steps" | "failedCalls" | "cut"> &
				Pick<RangeViews["state"]["totals"], "withoutSteps" | "withoutEnd"> &
				Pick<RangeViews["cache"]["totals"], "expired"> &
				Pick<RangeViews["graph"]["totals"], "sums">
		>;
	const sum = sums?.find(({ graphId }) => graphId === graph);
	const nodes = perNode ?? sum?.nodes ?? [];
	const runs = answer.runs.toReversed();
	const isOfCalls = ["calls", "cost", "cache"].includes(shownView);
	const rowText = ROW_TEXT[shownView] as
		| ((row: unknown, nothing: string | undefined) => string)
		| undefined;
	const linesOf = (run: RangeRun) => {
		const code = nothing[run.address];
		const words = code && nothingWordsOf(shownView, run, code);
		const its = rows[run.address];
		if (rowText && its && code !== "no-usage")
			return its.map((row) => rowText(row, words));
		// that it has no call stands on the run's own line
		const isSaid = !rowText && (code === "none" || code === "calls-not-kept");
		return words && !isSaid ? [words] : [];
	};
	const said = bounded(
		runs.map((run) => runText(run, linesOf(run))),
		nodes.map(nodeText),
		chars,
		totals.runs,
	);
	const data = bounded(
		runs.map((run) => ({
			...run,
			rows: (asked.length ? rows[run.address] : undefined) ?? [],
			nothing: nothing[run.address],
		})),
		nodes,
		chars,
		totals.runs,
	);
	const newestDay = newest && `@${localTimeText(newest.from).slice(0, 10)}`;
	// up to the minute after the first run shown began: another may have begun in it
	const first = Date.parse(runs[said.runs.length - 1]?.startedAt ?? to);
	const until = localTimeText(new Date(first + 60_000).toISOString())
		.slice(11)
		.replace("00:00", "24:00");
	const text = [
		...said.cut.map((left) => `… ${left}`),
		...said.runs,
		...(nodes.length ? ["by node:", ...said.nodes] : []),
		[
			`${bareOf(typed)}: ${plural(totals.runs, "run")}`,
			...(["failed", "waiting", "running"] as const).flatMap((state) =>
				totals[state] ? [`${totals[state]} ${state}`] : [],
			),
			// none kept is no 0
			...(totals.calls || !totals.withoutCalls ? [callsText(totals)] : []),
			...(totals.failedCalls
				? [`${plural(totals.failedCalls, "failed call")}`]
				: []),
			...(totals.cut?.calls
				? [`${totals.cut.calls} cut by ${totals.cut.reasons.join(", ")}`]
				: []),
			...(totals.withoutCalls
				? [`${plural(totals.withoutCalls, "run")} without calls kept`]
				: []),
			...(totals.unseen > (isOfCalls ? totals.withoutCalls : 0)
				? [
						`${plural(totals.unseen, "run")} of which nothing was kept for this view`,
					]
				: []),
			...(totals.withoutSteps
				? [`${plural(totals.withoutSteps, "run")} with no step kept`]
				: []),
			...(totals.withoutEnd
				? [`${plural(totals.withoutEnd, "run")} whose end was not kept`]
				: []),
			...(totals.notPriced ? [`${totals.notPriced} with no price`] : []),
			...(shownView === "cache" && totals.unseen < totals.runs
				? [tokensText(totals as unknown as Tokens)]
				: []),
			...(shownView === "cache" && totals.expired
				? [Cache.expiredText(totals.expired)]
				: []),
			...(sum?.definitionChanged ?? []).map(
				(at) => `its definition changed ${localTimeText(at)}`,
			),
			...(newestDay ? [`the newest are of ${newestDay}`] : []),
		].join(" · "),
	].join("\n");
	return {
		...answerOf(
			context,
			"range",
			text,
			[
				...(newestDay ? [lineOf(newestDay)] : []),
				...(said.runs.length < totals.runs
					? [lineOf(`@${day}T${localTimeText(from).slice(11)}..${until}`)]
					: []),
				...(said.cut.length ? [lineOf(typed, "--max", String(chars))] : []),
				...(runs[0] ? [gbenchLine("show", runs[0].address, ...view)] : []),
			],
			EXIT.done,
			{ from, to, totals, graphs, ...data },
		),
		truncated: said.cut.length + data.cut.length > 0,
	};
}
