// One pair whole, the case panel: what was asked, both versions' outputs, the judges' words a line a question; under them,
// on demand, what the judges read, the model calls, what each call was sent on one side and the other, the case's input.
import {
	type PairDetail,
	type PairJudgement,
	type ReadText,
	reasonInNames,
	type SampleCallView,
	type SampleView,
} from "@graph-bench/contracts";
import { Fragment, useState } from "react";
import { countOf, denseDollarsOf } from "../lib/amount-words";
import { callLabelOf } from "../lib/call-name";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { answerWords } from "./answer-words";
import { contextChangeOf, FoldedDiff } from "./code-diff";
import { askedIn, ReadableOutput } from "./readable-output";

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

/** A side's calls, node by node, each with its cost, model and effort; a call opens on what it was sent. */
function CallPath(props: {
	sample: SampleView;
	/** Opens the sample's run, where each call is shown (GUI-4). */
	onRun?: () => void;
}) {
	const { calls, ms } = props.sample;
	if (!calls.length) return <p className="xp-faint">No model call.</p>;
	const model = sharedOf(calls.map((call) => shortModel(call.model)));
	const effort = sharedOf(calls.map((call) => call.effort ?? ""));
	return (
		<div data-component="CallList">
			<ol className="calls-path">
				{stepsOf(calls).map((step, n) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a sample's path never moves
					<li key={n}>
						<code className="calls-node">{step.node}</code>
						<ul>
							{step.calls.map(({ call, at }) => (
								<li key={at}>
									<details>
										<summary>
											<code>{callLabelOf(call) ?? `call ${at + 1}`}</code>
											<span>{dollars(call.cost)}</span>
											<span className="xp-faint">
												{model.title || effort.title
													? `${shortModel(call.model)}${call.effort ? ` · ${call.effort}` : ""} · `
													: ""}
												{call.cache.read || call.cache.write
													? `cache ${kilo(call.cache.read + call.cache.write)}`
													: "no cache"}
											</span>
										</summary>
										{call.request === undefined ? (
											<p className="xp-faint">request not recorded</p>
										) : (
											<pre className="req">{requestWordsOf(call.request)}</pre>
										)}
										{props.onRun && (
											<button
												type="button"
												className="xp-link"
												data-testid="call-run-link"
												title="this call in the replay's run"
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
			<div className="xp-faint">
				{[
					countOf(calls.length, "call"),
					model.shown,
					effort.shown,
					cacheShare(calls),
					seconds(ms),
				]
					.filter(Boolean)
					.join(" · ")}
			</div>
		</div>
	);
}

/** What the judges read of this side, each text once with the criteria that read it (GUI-2). */
const ReadLines = (props: { read: readonly ReadText[] }) => (
	<div data-testid="read-text">
		{props.read.map((each) => (
			<div key={each.readings.join(",")}>
				{props.read.length > 1 && (
					<span className="xp-faint">{each.readings.join(", ")}</span>
				)}
				<pre className="xd-output">{each.text}</pre>
			</div>
		))}
	</div>
);

interface Side {
	label: string;
	sample?: SampleView;
	/** Its text as the judges read it, when the draw kept it. */
	read: readonly ReadText[];
}

/** One version's output of the node shown: a card, read as one thing. */
function PairSide(props: {
	side: Side;
	node: string;
	/** The project's reader made the text judged: that is shown, the node's output behind a fold. */
	isReadFirst: boolean;
	onSample?: (id: string) => void;
}) {
	const { label, sample, read } = props.side;
	const output = sample?.nodes.find((each) => each.node === props.node);
	return (
		<article className="side" data-component="PairSide">
			<header>
				<b title={sample && `its code at ${sample.commit.slice(0, 7)}`}>
					{label}
				</b>
				{sample && props.onSample && (
					<button
						type="button"
						className="xp-link"
						data-testid="sample-run-link"
						title="the replay's run, every node and call"
						onClick={() => props.onSample?.(sample.id)}
					>
						run
					</button>
				)}
			</header>
			{!sample && (
				<p className="xp-faint">This replay is gone from the records.</p>
			)}
			{sample?.failed && (
				<p className="xp-err" data-testid="sample-failed">
					failed · {sample.failed}
				</p>
			)}
			{props.isReadFirst && read.length > 0 ? (
				<div data-testid="read-first">
					<ReadLines read={read} />
				</div>
			) : output ? (
				<ReadableOutput output={output.output} />
			) : (
				sample &&
				!sample.failed && (
					<p className="xp-faint">{props.node} did not run on this side.</p>
				)
			)}
		</article>
	);
}

interface Answer {
	reading: string;
	/** Which side it leans to, in the side's colour. */
	tone: "xp-ok" | "xp-err" | "xp-faint";
	/** `v7`, `tie`, `split`; `5 · 4`; `✓ · ✕`. */
	picked: string;
	title?: string;
	/** Each reason, whose it is said before it when two differ. */
	reasons: { of?: string; why: string }[];
}

const toneOf = (lean: number): Answer["tone"] =>
	lean > 0 ? "xp-ok" : lean < 0 ? "xp-err" : "xp-faint";

/** A pick's answers on one question: who was picked, both ways round. */
function pickedOn(
	reading: string,
	picks: readonly PairJudgement[],
	a: string,
	b: string,
): Answer {
	const named = (value: number) => (value === 1 ? a : value === 0 ? b : "tie");
	const values = [...new Set(picks.map((each) => each.value))];
	const [value = 0.5] = values;
	const isSplit = values.length > 1;
	const title = picks.every((each) => each.settled)
		? "the two outputs are identical"
		: picks.some((each) => each.failed)
			? `${value === 0.5 ? "both" : value === 1 ? b : a} failed`
			: isSplit
				? `${values.map(named).join(", then ")}, shown the other way round`
				: undefined;
	return {
		reading,
		picked: isSplit ? "split" : named(value),
		tone: isSplit ? "xp-faint" : toneOf(0.5 - value),
		...(title ? { title } : {}),
		reasons: picks.flatMap(({ why, shownFirst }) =>
			why
				? [
						{
							why: reasonInNames(why, shownFirst, a, b),
							...(shownFirst
								? { of: `${shownFirst === "a" ? a : b} first` }
								: {}),
						},
					]
				: [],
		),
	};
}

/** Every answer on the pair, a line a question: a pick, or each side's grade, yes or check. */
export function answersOf(
	judgements: readonly PairJudgement[],
	a: string,
	b: string,
): Answer[] {
	return [...Map.groupBy(judgements, (each) => each.reading)].map(
		([reading, held]) => {
			const picks = held.filter((each) => each.side === "pair");
			if (picks.length) return pickedOn(reading, picks, a, b);
			const on = (side: "a" | "b") =>
				held.find((each) => each.side === side || each.side === "both");
			const [before, now] = [on("a"), on("b")];
			const words = (each?: PairJudgement) =>
				each ? answerWords(each.value, each.grader) : "–";
			return {
				reading,
				picked: `${words(before)} · ${words(now)}`,
				tone: toneOf(before && now ? now.value - before.value : 0),
				reasons: held.flatMap(({ side, why }) =>
					why
						? [
								{
									why,
									...(side === "both" ? {} : { of: side === "a" ? a : b }),
								},
							]
						: [],
				),
			};
		},
	);
}

const answerColumns: GridColumn<Answer>[] = [
	{
		key: "criterion",
		head: "Criterion",
		isKey: true,
		cell: ({ reading }) => reading,
	},
	{
		key: "picked",
		head: "Picked",
		cell: ({ picked, tone, title }) => (
			<code className={tone} title={title}>
				{picked}
			</code>
		),
	},
	{
		key: "why",
		head: "Why",
		width: "minmax(0, max-content)",
		cell: ({ reasons }) => (
			<span className="xp-mute">
				{[...new Set(reasons.map(({ why }) => why))].join(" · ")}
			</span>
		),
	},
];

/** The judges' words, a line a question; pressed, each reason whole and whose it is. */
const JudgesWords = (props: { answers: Answer[] }) => (
	<DataGrid
		component="JudgesWords"
		label="the judges' words"
		columns={answerColumns}
		groups={[{ rows: props.answers }]}
		keyOf={({ reading }) => reading}
		rowOf={({ reasons }) =>
			reasons.length
				? {
						more: reasons.map(({ of, why }) => (
							<p key={`${of} ${why}`} className="reason">
								{of && <span className="xp-faint">{of} · </span>}
								{why}
							</p>
						)),
					}
				: {}
		}
	/>
);

/** What stands under the words, read on demand. */
const Fold = (props: {
	name: string;
	fact?: string;
	component?: string;
	testId?: string;
	children: React.ReactNode;
}) => (
	<details
		className="xp-fold"
		data-component={props.component}
		data-testid={props.testId}
	>
		<summary>
			{props.name}
			{props.fact && <span className="xp-faint">{props.fact}</span>}
		</summary>
		{props.children}
	</details>
);

const Both = (props: { children: (at: 0 | 1) => React.ReactNode }) => (
	<div className="both">
		<div>{props.children(0)}</div>
		<div>{props.children(1)}</div>
	</div>
);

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
	const nodes = [...new Set(calls.map((each) => each.call.node))];
	return (
		<Fold
			name="Prompt changes"
			component="ContextDiff"
			fact={`${changed.length} of ${countOf(count, "call")}`}
		>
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
									<li key={at} data-testid="ctx-changed-call">
										<div className="xp-file">
											<code>{ctxNameOf(call, at)}</code>
											{isRecorded ? (
												<>
													<span className="xp-ok">+{change.added}</span>
													<span className="xp-err">−{change.removed}</span>
												</>
											) : (
												<span>request not recorded</span>
											)}
										</div>
										{isRecorded && <FoldedDiff lines={change.lines} />}
									</li>
								))}
								{same.length > 0 && (
									<li
										className="xp-faint"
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
		</Fold>
	);
}

/** One pair whole. */
export function PairView(props: {
	pair: PairDetail;
	a: string;
	b: string;
	/** The case's node: the one shown first. */
	node?: string;
	/** Opens a sample's run screen (GUI-4). */
	onSample?: (id: string) => void;
	/** The questions in the order the results have them. */
	order?: readonly string[];
}) {
	const { pair, a, b, onSample, order = [] } = props;
	const [chosen, setChosen] = useState<string>();
	const nodes = nodesOf(pair);
	const node =
		[chosen, props.node].find((each) => each && nodes.includes(each)) ??
		nodes[0] ??
		"";
	const sides: [Side, Side] = [
		{
			label: a,
			read: pair.read?.a ?? [],
			...(pair.a ? { sample: pair.a } : {}),
		},
		{
			label: b,
			read: pair.read?.b ?? [],
			...(pair.b ? { sample: pair.b } : {}),
		},
	];
	const isReadFirst =
		pair.reader !== undefined && node === (props.node ?? nodes[0]);
	const outputOn = (at: 0 | 1) =>
		sides[at].sample?.nodes.find((each) => each.node === node)?.output;
	const asked = askedIn(pair.sources);
	return (
		<>
			{asked && (
				<p className="asked" title={asked}>
					{asked}
				</p>
			)}
			{nodes.length > 1 && (
				<div className="steps" data-component="ReplayChain">
					{nodes.map((each, at) => (
						<Fragment key={each}>
							{at > 0 && <span aria-hidden="true">→</span>}
							<button
								type="button"
								aria-pressed={each === node}
								onClick={() => setChosen(each)}
							>
								{each}
							</button>
						</Fragment>
					))}
				</div>
			)}
			<div className="both" data-component="AtlasPair">
				{([0, 1] as const).map((at) => (
					<PairSide
						key={at}
						side={sides[at]}
						node={node}
						isReadFirst={isReadFirst}
						{...(onSample ? { onSample } : {})}
					/>
				))}
			</div>
			{pair.judgements.length > 0 && (
				<JudgesWords
					answers={answersOf(pair.judgements, a, b).sort(
						(one, other) =>
							order.indexOf(one.reading) - order.indexOf(other.reading),
					)}
				/>
			)}
			<div className="xp-folds">
				{isReadFirst ? (
					<Fold name={`${node}'s output`} testId="node-output">
						<Both>{(at) => <ReadableOutput output={outputOn(at)} />}</Both>
					</Fold>
				) : (
					sides.some(({ read }) => read.length) && (
						<Fold name="As the judges read it" testId="judges-read">
							<Both>{(at) => <ReadLines read={sides[at].read} />}</Both>
						</Fold>
					)
				)}
				{sides.some(({ sample }) => sample?.calls.length) && (
					<Fold
						name="Model calls"
						fact={sides
							.flatMap(({ label, sample }) =>
								sample ? [`${label} ${dollars(sample.cost)}`] : [],
							)
							.join(" · ")}
					>
						<Both>
							{(at) => {
								const { sample } = sides[at];
								return (
									sample && (
										<CallPath
											sample={sample}
											{...(onSample
												? { onRun: () => onSample(sample.id) }
												: {})}
										/>
									)
								);
							}}
						</Both>
					</Fold>
				)}
				<ContextDiffs a={pair.a} b={pair.b} />
				<Fold name="Case input" testId="case-input">
					<ReadableOutput output={pair.sources} />
				</Fold>
			</div>
		</>
	);
}
