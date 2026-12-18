// One pair whole (prototype `PairView`, `PairSide`, `ReplayChain`): a node switcher over the nodes the samples ran, both
// sides' output of that node, each side's grades and checks with the judges' why, the picks on the pair, every call with
// its model · effort · cost · cache, then each call's context, the first version's request beside the second's.
import type {
	PairDetail,
	PairJudgement,
	ReadText,
	SampleCallView,
	SampleView,
} from "@graph-bench/contracts";
import { useState } from "react";
import { denseDollarsOf } from "../lib/amount-words";
import { callNameOf } from "../lib/call-name";
import { contextChangeOf, FoldedDiff } from "./code-diff";
import { ReadableOutput } from "./readable-output";
import { Tag } from "./verdict-parts";

/** Dollars by the page's rule for a dense place; a model with no price says so. */
const dollars = (value: number | null) =>
	value === null ? "no price" : denseDollarsOf(value).shown;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Every node either side ran, in the order they ran. */
const nodesOf = (pair: PairDetail): string[] => [
	...new Set(
		[pair.a, pair.b].flatMap(
			(side) => side?.nodes.map((each) => each.node) ?? [],
		),
	),
];

/** A value as the person reads it (readable-output): a transcript or fields, raw JSON behind a toggle. */
export function OutputOf(props: { output: unknown }) {
	return <ReadableOutput output={props.output} />;
}

/** The share of the input read from the cache, of what the calls sent. */
const cacheShare = (calls: readonly SampleCallView[]) => {
	const read = calls.reduce((sum, call) => sum + call.cache.read, 0);
	const sent = calls.reduce(
		(sum, call) => sum + (call.input ?? 0) + call.cache.read + call.cache.write,
		0,
	);
	return sent ? `cache ${Math.round((read / sent) * 100)} %` : "";
};

export function CallRows(props: {
	calls: SampleCallView[];
	/** Opens the sample's run, where each call is shown (GUI-4). */
	onRun?: () => void;
}) {
	if (!props.calls.length)
		return <p className="faint xd-empty-line">No model call.</p>;
	return (
		<div className="xd-calls" data-component="CallList">
			{props.calls.map((call, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a sample's calls never move
				<div key={at}>
					<span className="xd-call-name">
						{props.onRun ? (
							<button
								type="button"
								className="linkish"
								data-testid="call-run-link"
								title="this call in the sample's run"
								onClick={props.onRun}
							>
								<code>{callNameOf(call, at)}</code>
							</button>
						) : (
							<code>{callNameOf(call, at)}</code>
						)}
					</span>
					<span className="faint">
						{call.model ?? "model unknown"}
						{call.effort ? ` · ${call.effort}` : ""}
					</span>
					<span className="num">{dollars(call.cost)}</span>
					<span
						className="num faint"
						title={`cache read ${call.cache.read} · written ${call.cache.write} tokens`}
					>
						{call.cache.read || call.cache.write
							? `↺ ${call.cache.read} · ✎ ${call.cache.write}`
							: "no cache"}
					</span>
				</div>
			))}
		</div>
	);
}

function JudgementLine(props: { judgement: PairJudgement; other?: number }) {
	const { judgement, other } = props;
	const tone =
		other === undefined || judgement.value === other
			? "plain"
			: judgement.value > other
				? "ok"
				: "err";
	const value =
		judgement.grader === "programmatic"
			? judgement.value >= 1
				? "✓"
				: "✕"
			: String(judgement.value);
	return (
		<div className="jw">
			<Tag tone={tone}>
				{judgement.reading} {value}
			</Tag>
			{judgement.why && <span>{judgement.why}</span>}
		</div>
	);
}

/** What the judges read of this side, each text once with the criteria that read it (GUI-2). */
function ReadLines(props: { read: ReadText[] }) {
	return (
		<div className="plines" data-testid="read-text">
			{props.read.map((each) => (
				<div key={each.readings.join(",")}>
					{props.read.length > 1 && (
						<span className="faint">{each.readings.join(", ")}</span>
					)}
					<pre className="xd-output">{each.text}</pre>
				</div>
			))}
		</div>
	);
}

function PairSide(props: {
	sample?: SampleView;
	side: "a" | "b";
	label: string;
	node: string;
	judgements: PairJudgement[];
	isWinner: boolean;
	/** The side's text as the judges read it, when the draw kept it. */
	read?: ReadText[];
	onSample?: (id: string) => void;
}) {
	const { sample, side, node, judgements } = props;
	if (!sample)
		return (
			<article className="side" data-component="PairSide">
				<div className="side-head">
					<b>{props.label}</b>
				</div>
				<p className="faint xd-empty-line">
					This sample is gone from the records.
				</p>
			</article>
		);
	const output = sample.nodes.find((each) => each.node === node);
	const mine = judgements.filter(
		(each) => each.side === side || each.side === "both",
	);
	const otherValue = (judgement: PairJudgement) =>
		judgements.find(
			(each) =>
				each.reading === judgement.reading &&
				each.side === (side === "a" ? "b" : "a"),
		)?.value;
	return (
		<article
			className={`side${props.isWinner ? " win" : ""}`}
			data-component="PairSide"
		>
			<div className="side-head">
				<b>{props.label}</b>
				<code className="meta" data-testid="sample-commit" title="its code">
					{sample.commit.slice(0, 7)}
				</code>
				{props.onSample ? (
					<button
						type="button"
						className="linkish meta"
						data-testid="sample-run-link"
						title="the sample's run: every node and call"
						onClick={() => props.onSample?.(sample.id)}
					>
						<code>{sample.id}</code>
					</button>
				) : (
					<code className="meta" title="the sample">
						{sample.id}
					</code>
				)}
			</div>
			{output ? (
				<OutputOf output={output.output} />
			) : (
				<p className="faint xd-empty-line">{node} did not run on this side.</p>
			)}
			{props.read?.length ? (
				<details className="xd-judges-read" data-testid="judges-read">
					<summary>as the judges read it</summary>
					<ReadLines read={props.read} />
				</details>
			) : null}
			{mine.map((each, at) => (
				<JudgementLine
					// biome-ignore lint/suspicious/noArrayIndexKey: a pair's answers never move
					key={at}
					judgement={each}
					other={otherValue(each)}
				/>
			))}
			<CallRows
				calls={sample.calls}
				{...(props.onSample
					? { onRun: () => props.onSample?.(sample.id) }
					: {})}
			/>
			<div className="pmeta">
				{sample.calls.length} {sample.calls.length === 1 ? "call" : "calls"} ·{" "}
				{dollars(sample.cost)}
				{cacheShare(sample.calls) ? ` · ${cacheShare(sample.calls)}` : ""} ·{" "}
				{seconds(sample.ms)}
			</div>
		</article>
	);
}

/** The picks on the pair: which version each judging picked, shown which way round, and why. */
/** A reason written in reply A / reply B terms, in the versions' names for the order it was shown in. */
export const reasonInNames = (
	why: string,
	shownFirst: "a" | "b" | undefined,
	a: string,
	b: string,
): string => {
	if (!shownFirst) return why;
	const [first, second] = shownFirst === "a" ? [a, b] : [b, a];
	return why.replace(
		/\b(?:[Rr]eply |[Ss]ide |[Oo]utput )?([AB])\b/g,
		(_, letter) => (letter === "A" ? first : second),
	);
};

/** One row per pairwise criterion: the verdict in the versions' names over both orders, the reasons folded below. */
function Picks(props: { picks: PairJudgement[]; a: string; b: string }) {
	if (!props.picks.length) return null;
	const named = (value: number) =>
		value === 1 ? props.a : value === 0 ? props.b : "tie";
	const readings = [...new Set(props.picks.map((each) => each.reading))];
	return (
		<div className="xd-picks" data-component="PairPicks">
			{readings.map((reading) => {
				const mine = props.picks.filter((each) => each.reading === reading);
				const values = [...new Set(mine.map((each) => each.value))];
				const isSettled = mine.every((each) => each.settled);
				const isSplit = values.length > 1;
				const value = values[0] ?? 0.5;
				const tone = isSplit
					? "wait"
					: value === 1
						? "err"
						: value === 0
							? "ok"
							: "plain";
				const verdict = isSettled
					? "identical · tie"
					: isSplit
						? `split: ${values.map(named).join(" / ")}`
						: `${named(value)}${mine.length > 1 ? " · both orders agree" : ""}`;
				const reasons = mine.filter((each) => each.why);
				return (
					<div className="jw pick-row" key={reading} data-testid="pick-row">
						<Tag
							tone={tone}
							{...(isSplit
								? { title: "the two orders disagree: unstable" }
								: {})}
						>
							{reading}: {verdict}
						</Tag>
						{reasons.length > 0 && (
							<details className="pick-why">
								<summary className="faint">
									{reasons.length === 1
										? "reason"
										: `${reasons.length} reasons`}
								</summary>
								{reasons.map((each, at) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a pair's answers never move
									<p key={at}>
										{each.shownFirst && (
											<span className="xd-order">
												{each.shownFirst === "a" ? props.a : props.b} first
											</span>
										)}
										{reasonInNames(
											each.why ?? "",
											each.shownFirst,
											props.a,
											props.b,
										)}
									</p>
								))}
							</details>
						)}
					</div>
				);
			})}
		</div>
	);
}

/** Each call of the first version beside the same call of the second, by order: what its context changed. */
interface CallChange {
	at: number;
	call: SampleCallView;
	change: ReturnType<typeof contextChangeOf>;
}

function ChangedCall(props: { each: CallChange }) {
	const { at, call, change } = props.each;
	return (
		<details className="ctx-call" data-testid="ctx-changed-call">
			<summary>
				<code>{callNameOf(call, at)}</code>
				{call.model && <span className="faint">{call.model}</span>}
				<span className="ctx-count">
					<span className="a">+{change.added}</span>{" "}
					<span className="d">−{change.removed}</span>
				</span>
			</summary>
			<FoldedDiff lines={change.lines} />
		</details>
	);
}

/** Each call's request, the first version's beside the second's: the changed ones listed, the rest one folded line. */
function ContextDiffs(props: { a?: SampleView; b?: SampleView }) {
	const count = Math.max(
		props.a?.calls.length ?? 0,
		props.b?.calls.length ?? 0,
	);
	if (!count) return null;
	const calls: CallChange[] = Array.from({ length: count }, (_, at) => {
		const before = props.a?.calls[at];
		const after = props.b?.calls[at];
		return {
			at,
			call: (after ?? before) as SampleCallView,
			change: contextChangeOf(before?.request, after?.request),
		};
	});
	const changed = calls.filter((each) => each.change.changed > 0);
	const unchanged = calls.filter((each) => each.change.changed === 0);
	return (
		<section className="xd-ctx" data-component="ContextDiff">
			<div className="ctx-h">
				<b>Context</b>
			</div>
			{changed.map((each) => (
				<ChangedCall key={each.at} each={each} />
			))}
			{unchanged.length > 0 && (
				<details className="ctx-call" data-testid="ctx-unchanged">
					<summary>
						<span className="faint">{unchanged.length} unchanged</span>
					</summary>
					<ul className="ctx-same">
						{unchanged.map(({ at, call }) => (
							<li key={at}>
								<code>{callNameOf(call, at)}</code>
								{call.model && <span className="faint"> {call.model}</span>}
							</li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}

export function PairView(props: {
	pair?: PairDetail;
	problem?: string;
	a: string;
	b: string;
	/** The case's node: the one shown first. */
	node?: string;
	/** Opens a sample's run screen (GUI-4). */
	onSample?: (id: string) => void;
}) {
	const { pair, a, b } = props;
	const [chosen, setChosen] = useState<string>();
	if (!pair)
		return (
			<div className="xd-col-empty faint">
				{props.problem ?? "Reading the pair…"}
			</div>
		);
	const nodes = nodesOf(pair);
	const node =
		chosen && nodes.includes(chosen)
			? chosen
			: props.node && nodes.includes(props.node)
				? props.node
				: (nodes[0] ?? "");
	const picks = pair.judgements.filter((each) => each.side === "pair");
	const total = (side: "a" | "b") =>
		pair.judgements
			.filter((each) => each.side === side && each.grader !== "pairwise")
			.reduce((sum, each) => sum + each.value, 0);
	return (
		<>
			<div className="dh">
				<b>
					{pair.case} · pair {pair.id}
				</b>
			</div>
			{nodes.length > 1 && (
				<div className="chain" data-component="ReplayChain">
					<span className="faint">nodes</span>
					{nodes.map((each, at) => (
						<span key={each} className="chain-step">
							{at > 0 && <span className="arr">→</span>}
							<button
								type="button"
								className={`node${each === props.node ? " start" : ""}`}
								aria-pressed={each === node}
								onClick={() => setChosen(each)}
								title={each === props.node ? "the case's node" : undefined}
							>
								{each}
							</button>
						</span>
					))}
				</div>
			)}
			<Picks picks={picks} a={a} b={b} />
			<div className="pair-split" data-component="AtlasPair">
				<PairSide
					sample={pair.a}
					side="a"
					label={a}
					node={node}
					judgements={pair.judgements}
					isWinner={total("a") > total("b")}
					{...(pair.read ? { read: pair.read.a } : {})}
					{...(props.onSample ? { onSample: props.onSample } : {})}
				/>
				<PairSide
					sample={pair.b}
					side="b"
					label={b}
					node={node}
					judgements={pair.judgements}
					isWinner={total("b") > total("a")}
					{...(pair.read ? { read: pair.read.b } : {})}
					{...(props.onSample ? { onSample: props.onSample } : {})}
				/>
			</div>
			<ContextDiffs a={pair.a} b={pair.b} />
			<details className="xd-sources" data-testid="case-input">
				<summary>the case's input</summary>
				<p className="faint">
					what the node was given, for you: the judges read the outputs only
				</p>
				<OutputOf output={pair.sources} />
			</details>
		</>
	);
}
