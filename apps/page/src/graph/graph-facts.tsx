// The Graph view's line: of one run, where it is or ended, what failed, which step took the most time; of a range, in how
// many runs the graph was, which steps something was recorded of, and from when the definition drawn is.
import type {
	CallRow,
	GraphStructure,
	RangeGraphSum,
	RunDetail,
} from "@graph-bench/contracts";
import { callNodeOf } from "../calls";
import { countOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import type { GraphOpened } from "../lib/kept";
import { Fact } from "../lib/tool-page";
import { countedNodesOf, ranNodesOf } from "./graph-drawing";
import type { GraphLayout } from "./graph-layout";
import { whenWordsOf } from "./graph-runs";
import type { NodeBusy } from "./node-busy";
import { isRecorded } from "./recorded-nodes";

const wordsOfNode = (id: string) => id.split(":").join(" › ");

export function RunFacts(props: {
	run: RunDetail;
	busy: Map<string, NodeBusy>;
	nodeCalls: ReadonlyMap<string, unknown>;
	/** Its tasks were not recorded: what else tells of a step. */
	recorded?: string[];
	isUnseen: (id: string) => boolean;
	laid?: GraphLayout;
	failedCalls: CallRow[];
	onOpen: (opened: GraphOpened) => void;
}) {
	const { run, busy, recorded, failedCalls } = props;
	const ranIds = recorded
		? new Set(recorded)
		: ranNodesOf(busy, props.nodeCalls);
	const nodes = props.laid && countedNodesOf(props.laid.nodes, ranIds);
	const drawn = nodes?.length;
	const ran = nodes?.filter((node) => ranIds.has(node.id)).length;
	const isPart = nodes?.some((node) => props.isUnseen(node.id));
	const failed = run.tasks.filter((task) => task.error);
	const running = run.endedAt
		? []
		: run.tasks.filter((task) => !task.endedAt && !task.error);
	// among the nodes as they are drawn: a closed subgraph is one of them
	const most = (nodes ?? [])
		.flatMap((node) => {
			const each = busy.get(node.id);
			return each?.busyMs ? [{ id: node.id, busyMs: each.busyMs }] : [];
		})
		.sort((a, b) => b.busyMs - a.busyMs)[0];
	const [firstFailed] = failedCalls;
	return (
		<>
			{nodes && (
				<Fact
					lead
					value={recorded && !ran ? "—" : (ran ?? 0)}
					label={`of ${countOf(drawn ?? 0, "step")} ${isPart ? "recorded" : running.length > 0 ? "started" : "ran"}`}
					{...(isPart && {
						title: `${recorded ? "the run's steps" : "the steps inside its subgraphs"} were not kept: only its calls and store operations tell of one; the others may have run`,
					})}
				/>
			)}
			{running.length > 0 && (
				<Fact
					value={[...new Set(running.map((task) => task.node))].join(", ")}
					label="running now"
				/>
			)}
			{run.interrupt && run.threadStatus === "interrupted" && (
				<Fact
					value={run.interrupt.node}
					label="waits for an answer"
					tone="warn"
				/>
			)}
			{failed.length > 0 ? (
				<Fact
					value={[...new Set(failed.map((task) => task.node))].join(", ")}
					label={failed.length === 1 ? "failed" : "failed, its tasks"}
					tone="err"
					title={failed[0]?.error}
				/>
			) : (
				run.status === "error" && (
					<Fact
						value="failed"
						label={(run.error ?? "no error was given").slice(0, 90)}
						tone="err"
						title={run.error}
					/>
				)
			)}
			{firstFailed && (
				<span className="fact err">
					<button
						type="button"
						onClick={() => props.onOpen({ node: callNodeOf(firstFailed) })}
					>
						{countOf(failedCalls.length, "failed call")}
					</button>
				</span>
			)}
			{most && (ran ?? 0) > 1 && (
				<Fact
					value={wordsOfNode(most.id)}
					label={`at work the longest, ${clockWords(most.busyMs)}`}
				/>
			)}
			{!recorded && (
				<Fact
					value={run.tasks.length}
					label={run.tasks.length === 1 ? "task" : "tasks"}
				/>
			)}
		</>
	);
}

export function SumFacts(props: {
	/** None: the graph did not run in the range. */
	sum?: RangeGraphSum;
	/** Its runs nothing was kept of that Graph draws. */
	unseen: number;
	served: GraphStructure | null;
	laid?: GraphLayout;
	onOpen: (opened: GraphOpened) => void;
}) {
	const { sum, laid, served, unseen } = props;
	if (!sum) return <Fact lead value="No run" label="of it in this time" />;
	const recorded = sum.nodes.map(({ node }) => node);
	const nodes = laid && countedNodesOf(laid.nodes, new Set(recorded));
	const failed = sum.nodes.filter((node) => node.failed > 0);
	const drawn = laid?.nodes.map(({ id }) => id) ?? [];
	const isDrawn = (id: string) =>
		drawn.includes(id) || drawn.some((each) => id.startsWith(`${each}:`));
	const older = laid ? recorded.filter((id) => !isDrawn(id)) : [];
	const withoutSteps = sum.runs - sum.withTasks;
	const [longest] = sum.nodes
		.filter(({ node, ms }) => ms && isDrawn(node))
		.filter(({ node }) => !recorded.some((id) => id.startsWith(`${node}:`)))
		.sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0));
	return (
		<>
			<Fact
				lead
				value={sum.runs.toLocaleString("en-US")}
				label={sum.runs === 1 ? "run together" : "runs together"}
				testId="graph-sum-runs"
			/>
			{nodes && (
				<Fact
					value={
						recorded.length === 0
							? "—"
							: nodes.filter(({ id }) => isRecorded(id, recorded)).length
					}
					label={`of ${countOf(nodes.length, "step")} recorded`}
					title="a step nothing was recorded of is drawn faint"
				/>
			)}
			{unseen > 0 && (
				<Fact
					value={unseen.toLocaleString("en-US")}
					label={`${unseen === 1 ? "run" : "runs"} without`}
					title="nothing of them was kept that tells of a step"
					testId="runs-without"
				/>
			)}
			{withoutSteps > unseen && (
				<Fact
					value={(withoutSteps - unseen).toLocaleString("en-US")}
					label="without their steps"
					title="only their calls and store operations tell of a step: one that did neither may have run"
				/>
			)}
			{failed[0] && (
				<span className="fact err">
					<button
						type="button"
						onClick={() => props.onOpen({ node: failed[0]?.node })}
					>
						{failed.length === 1
							? `${wordsOfNode(failed[0].node)} failed in ${countOf(failed[0].failed, "run")}`
							: `${failed.length} steps failed`}
					</button>
				</span>
			)}
			{longest && (
				<Fact
					value={wordsOfNode(longest.node)}
					label={`at work the longest, ${clockWords(longest.ms ?? 0)}`}
				/>
			)}
			{older.length > 0 && (
				<Fact
					value={older.length}
					label={`${older.length === 1 ? "step" : "steps"} this definition has no more`}
					tone="warn"
					title={older.map(wordsOfNode).join("\n")}
				/>
			)}
			{sum.definitionChanged.length > 0 && served?.since && (
				<Fact
					value=""
					label={`drawn as of ${whenWordsOf(served.since)}`}
					title={`the graph's definition changed in this time:\n${sum.definitionChanged.map(whenWordsOf).join("\n")}`}
					testId="definition-since"
				/>
			)}
		</>
	);
}
