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
import { callLabelOf, callNameOf } from "../lib/call-name";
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

/** Tokens as said in a dense place: 4222 → 4.2k. */
const kilo = (n: number) =>
	n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

/** A request read as role and text, one message a line block; anything else as JSON. */
const requestWordsOf = (request: unknown): string => {
	const body = request as { system?: unknown; messages?: unknown[] } | null;
	if (!body || !Array.isArray(body.messages))
		return JSON.stringify(request, null, 2);
	const textOf = (content: unknown): string =>
		typeof content === "string"
			? content
			: Array.isArray(content)
				? content
						.map((part) =>
							typeof part === "string"
								? part
								: ((part as { text?: string }).text ?? JSON.stringify(part)),
						)
						.join("\n")
				: JSON.stringify(content);
	const lines: string[] = [];
	if (body.system !== undefined) lines.push(`system  ${textOf(body.system)}`);
	for (const message of body.messages) {
		const m = message as { role?: string; content?: unknown };
		lines.push(`${(m.role ?? "?").padEnd(7)} ${textOf(m.content)}`);
	}
	return lines.join("\n");
};

/** A model as said in a dense place: `claude-haiku-5-5` → `haiku-5-5`. */
const shortModel = (model?: string) =>
	model ? model.replace(/^claude-/, "") : "model unknown";

/** One word for a set of values: the value when they share it, else "mixed" with each in the tooltip. */
const sharedOf = (values: string[]): { shown: string; title?: string } => {
	const each = [...new Set(values.filter(Boolean))];
	if (each.length === 0) return { shown: "" };
	if (each.length === 1) return { shown: each[0] ?? "" };
	return { shown: "mixed", title: each.join(", ") };
};

/** The nodes the calls ran in, in order, each with its calls. */
const stepsOf = (calls: readonly SampleCallView[]) => {
	const steps: {
		node: string;
		calls: { call: SampleCallView; at: number }[];
	}[] = [];
	calls.forEach((call, at) => {
		const last = steps.at(-1);
		if (last && last.node === call.node) last.calls.push({ call, at });
		else steps.push({ node: call.node, calls: [{ call, at }] });
	});
	return steps;
};

/**
 * A side's calls, on demand: folded, the path the calls took with their totals and model · effort; opened, the path
 * node by node, each call by its label with cost, model and effort, cache muted.
 */
export function CallRows(props: {
	calls: SampleCallView[];
	cost: number | null;
	ms: number;
	/** Opens the sample's run, where each call is shown (GUI-4). */
	onRun?: () => void;
}) {
	if (!props.calls.length)
		return <p className="faint xd-empty-line pmeta">No model call.</p>;
	const steps = stepsOf(props.calls);
	const path = steps
		.map((step) =>
			step.calls.length > 1 ? `${step.node} ×${step.calls.length}` : step.node,
		)
		.join(" → ");
	const model = sharedOf(props.calls.map((call) => shortModel(call.model)));
	const effort = sharedOf(props.calls.map((call) => call.effort ?? ""));
	const named = (call: SampleCallView, at: number) => (
		<code>{callLabelOf(call) ?? `call ${at + 1}`}</code>
	);

	return (
		<details className="xd-calls pmeta" data-component="CallList">
			<summary title="the model calls behind this output">
				{path} · {dollars(props.cost)}
				{model.shown && <span title={model.title}> · {model.shown}</span>}
				{effort.shown && <span title={effort.title}> · {effort.shown}</span>}
			</summary>
			<ol className="calls-path">
				{steps.map((step, n) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a sample's path never moves
					<li key={n}>
						<code className="calls-node">{step.node}</code>
						<ul>
							{step.calls.map(({ call, at }) => (
								<li key={at}>
									<details className="call-req">
										<summary>
											{named(call, at)}
											<span className="num">{dollars(call.cost)}</span>
											<span className="faint">
												{model.title || effort.title
													? `${shortModel(call.model)}${call.effort ? ` · ${call.effort}` : ""} · `
													: ""}
												{call.cache.read || call.cache.write
													? `cache ${kilo(call.cache.read + call.cache.write)}`
													: "no cache"}
											</span>
										</summary>
										{call.request === undefined ? (
											<p className="faint">request not recorded</p>
										) : (
											<pre className="req">{requestWordsOf(call.request)}</pre>
										)}
										{props.onRun && (
											<button
												type="button"
												className="linkish faint"
												data-testid="call-run-link"
												title="this call in the sample's run"
												onClick={props.onRun}
											>
												in the run
											</button>
										)}
									</details>
								</li>
							))}
						</ul>
					</li>
				))}
			</ol>
			<div className="faint calls-total">
				{props.calls.length} {props.calls.length === 1 ? "call" : "calls"}
				{cacheShare(props.calls) ? ` · ${cacheShare(props.calls)}` : ""} ·{" "}
				{seconds(props.ms)}
			</div>
		</details>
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
	/** That text is shown and the node's output folded: the project's reader made it, and the node judged is the one shown. */
	isReadFirst: boolean;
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
	const read = props.read?.length ? props.read : undefined;
	const isReadFirst = props.isReadFirst && read !== undefined;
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
				{props.onSample && (
					<button
						type="button"
						className="linkish meta"
						data-testid="sample-run-link"
						title={`${sample.id}: the sample's run, every node and call`}
						onClick={() => props.onSample?.(sample.id)}
					>
						run
					</button>
				)}
			</div>
			{sample.failed && (
				<p className="err-t xd-empty-line" data-testid="sample-failed">
					failed · {sample.failed}
				</p>
			)}
			{isReadFirst ? (
				<div data-testid="read-first">
					<span className="faint xd-read-of">as the judges read it</span>
					<ReadLines read={read} />
				</div>
			) : output ? (
				<OutputOf output={output.output} />
			) : sample.failed ? null : (
				<p className="faint xd-empty-line">{node} did not run on this side.</p>
			)}
			{isReadFirst
				? output && (
						<details className="xd-judges-read" data-testid="node-output">
							<summary>{node}'s raw output</summary>
							<OutputOf output={output.output} />
						</details>
					)
				: read && (
						<details className="xd-judges-read" data-testid="judges-read">
							<summary>as the judges read it</summary>
							<ReadLines read={read} />
						</details>
					)}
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
				cost={sample.cost}
				ms={sample.ms}
				{...(props.onSample
					? { onRun: () => props.onSample?.(sample.id) }
					: {})}
			/>
		</article>
	);
}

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

/** The pairwise judges on top (prototype layout A): one row per criterion in the versions' names, stable when both
 * orders agree, unstable when they split; the reasons folded, each tagged with the version shown first. */
function Picks(props: { picks: PairJudgement[]; a: string; b: string }) {
	if (!props.picks.length) return null;
	const named = (value: number) =>
		value === 1 ? props.a : value === 0 ? props.b : "tie";
	const readings = [...new Set(props.picks.map((each) => each.reading))];
	return (
		<div className="xd-judges" data-component="PairPicks">
			{readings.map((reading) => {
				const mine = props.picks.filter((each) => each.reading === reading);
				const values = [...new Set(mine.map((each) => each.value))];
				const isSettled = mine.every((each) => each.settled);
				const isFailed = mine.some((each) => each.failed);
				const isSplit = values.length > 1;
				const value = values[0] ?? 0.5;
				const reasons = mine.filter((each) => each.why);
				return (
					<div key={reading} data-testid="pick-row">
						<div className="jrow">
							<span className="crit">
								{reading}{" "}
								<span className="xd-gchip pairwise" title="LLM · pairwise">
									P
								</span>
							</span>
							{isSettled ? (
								<span>identical · tie</span>
							) : isFailed ? (
								<span>
									<b>{named(value)}</b> ·{" "}
									{value === 0.5 ? "both" : value === 1 ? props.b : props.a}{" "}
									failed
								</span>
							) : isSplit ? (
								<span>split · {values.map(named).join(" / ")}</span>
							) : (
								<span>
									<b>{named(value)}</b>
									{mine.length > 1 ? " · both orders agree" : ""}
								</span>
							)}
							{isSettled ? (
								<span />
							) : isSplit ? (
								<Tag
									tone="wait"
									title="the two orders disagree: position bias or a close call"
								>
									unstable
								</Tag>
							) : mine.length > 1 ? (
								<Tag tone="ok" title="both orders agree">
									stable
								</Tag>
							) : (
								<span />
							)}
						</div>
						{reasons.length > 0 && (
							<details className="jfold">
								<summary className="faint">
									{reasons.length === 1
										? "reason"
										: `${reasons.length} reasons`}
								</summary>
								{reasons.map((each, at) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: a pair's answers never move
									<div className="reason" key={at}>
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
									</div>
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

/** A call's name in the context: its label, else "call n"; never a class name. */
const ctxNameOf = (call: SampleCallView, at: number) =>
	callLabelOf(call) ?? `call ${at + 1}`;

/**
 * What each call was sent, the first version beside the second, on demand: folded, how many calls changed and in
 * which nodes; opened, the path node by node, each changed call with its diff inline, the unchanged ones one line.
 */
function ContextDiffs(props: { a?: SampleView; b?: SampleView }) {
	const count = Math.max(
		props.a?.calls.length ?? 0,
		props.b?.calls.length ?? 0,
	);
	if (!count) return null;
	const calls: (CallChange & { isRecorded: boolean })[] = Array.from(
		{ length: count },
		(_, at) => {
			const before = props.a?.calls[at];
			const after = props.b?.calls[at];
			return {
				at,
				call: (after ?? before) as SampleCallView,
				change: contextChangeOf(before?.request, after?.request),
				isRecorded:
					before?.request !== undefined && after?.request !== undefined,
			};
		},
	);
	const changed = calls.filter(
		(each) => each.isRecorded && each.change.changed > 0,
	);
	const changedNodes = [...new Set(changed.map((each) => each.call.node))];
	const nodes = [...new Set(calls.map((each) => each.call.node))];
	return (
		<details className="xd-ctx" data-component="ContextDiff">
			<summary>
				<b>Prompt changes</b>{" "}
				<span className="faint">
					· {changed.length} of {count} {count === 1 ? "call" : "calls"} changed
					{changedNodes.length ? ` · ${changedNodes.join(", ")}` : ""}
				</span>
			</summary>
			<ol className="calls-path">
				{nodes.map((node) => {
					const mine = calls.filter((each) => each.call.node === node);
					const shown = mine.filter(
						(each) => !each.isRecorded || each.change.changed > 0,
					);
					const same = mine.filter(
						(each) => each.isRecorded && each.change.changed === 0,
					);
					return (
						<li key={node}>
							<code className="calls-node">{node}</code>
							<ul>
								{shown.map(({ at, call, change, isRecorded }) => (
									<li
										key={at}
										className="ctx-call"
										data-testid="ctx-changed-call"
									>
										<div className="ctx-call-h">
											<code>{ctxNameOf(call, at)}</code>
											<span className="faint">call {at + 1}</span>
											{isRecorded ? (
												<span className="ctx-count">
													<span className="a">+{change.added}</span>{" "}
													<span className="d">−{change.removed}</span>
												</span>
											) : (
												<span className="faint">request not recorded</span>
											)}
										</div>
										{isRecorded && <FoldedDiff lines={change.lines} />}
									</li>
								))}
								{same.length > 0 && (
									<li
										className="faint"
										data-testid="ctx-unchanged"
										title={same
											.map((each) => ctxNameOf(each.call, each.at))
											.join(", ")}
									>
										{same.length} unchanged
									</li>
								)}
							</ul>
						</li>
					);
				})}
			</ol>
		</details>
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
	const isReadFirst =
		pair.reader !== undefined && node === (props.node ?? nodes[0]);
	const picks = pair.judgements.filter((each) => each.side === "pair");
	const total = (side: "a" | "b") =>
		pair.judgements
			.filter((each) => each.side === side && each.grader !== "pairwise")
			.reduce((sum, each) => sum + each.value, 0);
	return (
		<>
			<div className="dh pair-head">
				<b>
					<code>{pair.case}</code> · pair {pair.id}
				</b>
				{new Set(picks.map((each) => each.shownFirst).filter(Boolean)).size >
					1 && <Tag title="judged in both orders">2 orders</Tag>}
			</div>
			<div className="chain" data-component="ReplayChain">
				<span className="faint">path</span>
				{nodes.map((each, at) => (
					<span key={each} className="chain-step">
						{at > 0 && <span className="arr">→</span>}
						<button
							type="button"
							className={`node${each === props.node ? " start" : ""}`}
							aria-pressed={each === node}
							onClick={() => setChosen(each)}
							title={`show ${each}'s output`}
						>
							{each}
						</button>
					</span>
				))}
				{props.node && (
					<span
						className="faint"
						title={`the judges read ${props.node}'s output`}
					>
						· judged on {props.node}
					</span>
				)}
			</div>
			<Picks picks={picks} a={a} b={b} />
			<div className="pair-split" data-component="AtlasPair">
				<PairSide
					sample={pair.a}
					side="a"
					label={a}
					node={node}
					judgements={pair.judgements}
					isWinner={total("a") > total("b")}
					isReadFirst={isReadFirst}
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
					isReadFirst={isReadFirst}
					{...(pair.read ? { read: pair.read.b } : {})}
					{...(props.onSample ? { onSample: props.onSample } : {})}
				/>
			</div>
			<ContextDiffs a={pair.a} b={pair.b} />
			<div className="pair-foot">
				<details className="xd-sources" data-testid="case-input">
					<summary title="the case's recorded input; the judges read the outputs only">
						case input
					</summary>
					<OutputOf output={pair.sources} />
				</details>
				<span className="faint">
					sample ids{" "}
					<code>{[pair.a?.id, pair.b?.id].filter(Boolean).join(" · ")}</code>
				</span>
			</div>
		</>
	);
}
