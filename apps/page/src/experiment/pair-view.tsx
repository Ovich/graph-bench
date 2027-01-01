// One pair whole, the case panel: both versions' outputs, the judges' words a line a question; under them, on demand, what
// the judges read, what a whole graph left in its store, the model calls, what each call was sent on one side and
// the other, the case's input.
import {
	callsByStep,
	lettersOf,
	type PairDetail,
	type PairJudgement,
	type PairReadingSummary,
	type ReadableText,
	type RubricCriterion,
	type SampleCallView,
	type SampleView,
} from "@graph-bench/contracts";
import { countOf, denseDollarsOf } from "../lib/amount-words";
import { callLabelOf } from "../lib/call-name";
import { useWidth } from "../lib/clock";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { StoreDiff, storeFactOf } from "../store";
import { CopyLink } from "./agent-ask";
import { contextChangeOf, FoldedDiff } from "./code-diff";
import { CriterionName, identifierWidthOf } from "./criterion-name";
import { JudgesAnswer } from "./mark-tips";
import {
	type PairAnswer,
	pairAnswerOf,
	replayNameOf,
	replaysAnswerOf,
} from "./pair-answer";
import { type ReadBy, TextRead } from "./read-forms";
import { ReadableOutput } from "./readable-output";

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
	/** Opens the replay in the Runs page, where each call is shown (GUI-4). */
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
												title="Open this replay in the Runs page"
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

/** The project's reader that made a text of a replay. */
type ReadByOf = (
	read: ReadableText,
	sample: SampleView | undefined,
) => ReadBy | undefined;

/** What is read of this side, each text once with the criteria that read it (GUI-2), or why there is none. */
const ReadLines = (props: { side: Side; readBy: ReadByOf }) => (
	<div data-testid="read-text">
		{props.side.read.map((each) => (
			<div key={each.readings.join(",")}>
				{props.side.read.length > 1 && (
					<span className="xp-faint">{each.readings.join(", ")}</span>
				)}
				{"text" in each ? (
					<TextRead read={each} by={props.readBy(each, props.side.sample)} />
				) : (
					<p className="xp-faint">{each.leftOut}</p>
				)}
			</div>
		))}
	</div>
);

export interface Side {
	label: string;
	sample?: SampleView;
	/** Its text through the project's readers, the judges' own where one read it, or why a reader gives none. */
	read: readonly ReadableText[];
}

/** One version's output of the node shown: a card, read as one thing. */
export function PairSide(props: {
	side: Side;
	node: string;
	/** The project's reader made the text judged: that is shown, the node's output behind a fold. */
	isReadFirst: boolean;
	readBy: ReadByOf;
	/** Why it has no replay. */
	noSample: string;
	onSample?: (id: string) => void;
}) {
	const { label, sample, read } = props.side;
	const output = sample?.nodes.find((each) => each.node === props.node);
	/** A reader that gives nothing says why, over the output as it is. */
	const isRead = props.isReadFirst && read.some((each) => "text" in each);
	return (
		<article className="side" data-component="PairSide">
			<header>
				<b title={sample && `Commit ${sample.commit.slice(0, 7)}`}>{label}</b>
				{sample && props.onSample && (
					<button
						type="button"
						className="xp-link"
						data-testid="sample-run-link"
						title="Open this replay in the Runs page"
						onClick={() => props.onSample?.(sample.id)}
					>
						run
					</button>
				)}
			</header>
			{!sample && <p className="xp-faint">{props.noSample}</p>}
			{sample?.failed && (
				<p className="xp-err" data-testid="sample-failed">
					failed · {sample.failed}
				</p>
			)}
			{props.isReadFirst && read.length > 0 && (
				<div data-testid="read-first">
					<ReadLines side={props.side} readBy={props.readBy} />
				</div>
			)}
			{isRead ? null : output ? (
				<ReadableOutput output={output.output} name={props.node} />
			) : (
				sample &&
				!sample.failed && (
					<p className="xp-faint">{props.node} did not run on this side.</p>
				)
			)}
		</article>
	);
}

interface Answer extends Omit<PairAnswer, "short"> {
	reading: string;
	asked?: RubricCriterion | undefined;
	/** Judges pick one of the two on it. */
	isPicked: boolean;
	/** Code answers it, no judge: it says what it found. */
	isCheck: boolean;
	/** Its two judgments picked the same. */
	isAgreed?: boolean;
	/** Each reason, whose it is said before it. */
	/** Each judge's, in its own words; `isOfTwo`: a judge of the two, that knew them as A and B alone. */
	reasons: { of?: string; why: string; isOfTwo?: boolean }[];
}

const TONE_OF: Record<PairAnswer["lean"], string> = {
	b: "xp-ok",
	a: "xp-err",
	t: "xp-faint",
	none: "xp-faint",
	differs: "",
};

/** Two outputs alike, or one that failed: why no judge was asked. */
const unaskedOf = (held: readonly PairJudgement[], a: string, b: string) => {
	if (held.length && held.every((each) => each.settled))
		return "The two outputs are identical: no judge was asked.";
	const failed = held.find((each) => each.failed && each.side === "pair");
	return (
		failed &&
		`${failed.value === 0.5 ? "Both failed" : `${failed.value === 1 ? b : a} failed`}: counted as the worst there is.`
	);
};

/** Whose reason it is: what A and B stood for to a judge of two, or the side it was given on. */
const saidOf = (
	{ side, shownFirst }: PairJudgement,
	a: string,
	b: string,
): string | undefined =>
	shownFirst
		? lettersOf(shownFirst, a, b)
		: side === "a" || side === "b"
			? { a, b }[side]
			: undefined;

/** Every answer on the pair, a line a question, as the cases list has it; each judge's reason with it. */
export function answersOf(
	readings: readonly PairReadingSummary[],
	judgements: readonly PairJudgement[],
	a: string,
	b: string,
	questions?: ReadonlyMap<string, RubricCriterion>,
	/** Two replays of the same code, by their places. */
	replays?: readonly number[],
): Answer[] {
	return readings.map((each) => {
		const { reading } = each;
		const asked = questions?.get(reading);
		const isPick = isPicked(each);
		const isCheck = each.grader === "programmatic";
		// half its answers say nothing yet
		if (each.pending)
			return {
				reading,
				asked,
				words: "",
				lean: "none",
				isPicked: isPick,
				isCheck,
				isSplit: false,
				title: "",
				reasons: [],
			};
		const held = judgements.filter(({ reading }) => reading === each.reading);
		const answer = replays
			? replaysAnswerOf(each, replays)
			: pairAnswerOf(each, a, b);
		return {
			reading,
			asked,
			...answer,
			isPicked: isPick,
			isCheck,
			title: unaskedOf(held, a, b) ?? answer.title,
			isAgreed:
				isPick &&
				!answer.isSplit &&
				held.filter(({ shownFirst }) => shownFirst).length > 1,
			reasons: held.flatMap((judgement) => {
				const { why, shownFirst } = judgement;
				const of = saidOf(judgement, a, b);
				return why
					? [
							{
								why,
								...(of ? { of } : {}),
								...(shownFirst ? { isOfTwo: true } : {}),
							},
						]
					: [];
			}),
		};
	});
}

const AGREED = "same answer twice";
/** `same answer twice`, what parts it from the pick before it, a cell's room around its words, in pixels. */
const AGREED_WIDTH = 138;
const PARTED = 10;
const AROUND_WORDS = 20;
/** The longest a grade, a yes or a check says of two sides. */
const LONGEST_ANSWERS = "99 % → 99 %";
/** With less than this for the reasons, that both agree goes under the pick (F14). */
const REASONING_ROOM = 190;

const isPicked = ({ grader }: PairReadingSummary) => grader === "pairwise";

/** How the pick's column stands: as wide as the longest it can say of these questions, the same before the judges answer,
 * and over two lines where the pane has no room for one. */
function pickedColumnOf(
	readings: readonly PairReadingSummary[],
	a: string,
	b: string,
	pane: number,
): { room: number; isOverTwoLines: boolean } {
	const answered = readings.every(isPicked)
		? 0
		: identifierWidthOf(LONGEST_ANSWERS);
	if (!readings.some(isPicked))
		return { room: answered + AROUND_WORDS, isOverTwoLines: false };
	const name = Math.max(
		...[a, b, "better", "worse", "same"].map(identifierWidthOf),
	);
	const names = Math.max(
		...readings.map(({ reading }) => identifierWidthOf(reading)),
	);
	const onOne = Math.max(answered, name + PARTED + AGREED_WIDTH) + AROUND_WORDS;
	const isOverTwoLines = names + AROUND_WORDS + onOne + REASONING_ROOM > pane;
	return {
		room: isOverTwoLines
			? Math.max(answered, name, AGREED_WIDTH) + AROUND_WORDS
			: onOne,
		isOverTwoLines,
	};
}

export const answerColumnsOf = (
	readings: readonly PairReadingSummary[],
	a: string,
	b: string,
	/** How wide the pane is. */
	pane: number,
): GridColumn<Answer>[] => {
	const { room, isOverTwoLines } = pickedColumnOf(readings, a, b, pane);
	return [
		{
			key: "criterion",
			head: "Criterion",
			isKey: true,
			givesWay: 2,
			least: 80,
			cell: ({ reading, asked, reasons }) => (
				<CriterionName
					name={reading}
					asked={asked}
					isInRow={reasons.length > 0}
				/>
			),
		},
		{
			key: "picked",
			head: "Judged",
			room,
			cell: (answer) => {
				const said = <JudgesAnswer {...answer} tone={TONE_OF[answer.lean]} />;
				return isOverTwoLines && answer.isPicked ? (
					<>
						<span className="picked-line">{said}</span>
						<span className="picked-line xp-faint">
							{answer.isAgreed && AGREED}
						</span>
					</>
				) : (
					<>
						{said}
						{answer.isAgreed && <span className="xp-faint"> · {AGREED}</span>}
					</>
				);
			},
		},
		{
			key: "reasoning",
			head: "Reasoning",
			fills: true,
			least: 60,
			isRead: true,
			cell: (answer) => <ReasoningInRow {...answer} />,
		},
	];
};

/** The reasoning of a closed row: of the judges of two, the first one's words under what its A and B were; of each side,
 * whose it is; of a check, what it found. */
function ReasoningInRow({
	reasons,
	isPicked,
	isCheck,
}: Pick<Answer, "reasons" | "isPicked" | "isCheck">) {
	const [first] = reasons;
	// the same said of both sides is said once
	const isSame =
		reasons.length > 1 && reasons.every(({ why }) => why === first?.why);
	const said = isSame
		? first?.why
		: reasons.map(({ of, why }) => (of ? `${of} ${why}` : why)).join(" · ");
	if (isCheck && !isSame)
		return (
			<span className="xp-mute reasoning-in-row found">
				{reasons.map(({ of, why }) => (
					<span key={`${of} ${why}`} className="found-on">
						<code>{of}</code> <span>{why}</span>
					</span>
				))}
			</span>
		);
	return (
		<span className={`xp-mute reasoning-in-row${isPicked ? " of-pick" : ""}`}>
			{first?.isOfTwo ? (
				<>
					<span className="xp-faint reason-of">{first.of}</span>
					{first.why}
				</>
			) : (
				said
			)}
		</span>
	);
}

/** Every reason of an open row, whole, and whose it is. */
function ReasoningWhole({ reasons }: Pick<Answer, "reasons">) {
	const ofTwo = reasons.filter(({ isOfTwo }) => isOfTwo);
	return (
		<>
			{reasons.map(({ of, why, isOfTwo }, at) => (
				<p key={`${of} ${why}`} className="reason">
					{isOfTwo ? (
						<span className="xp-faint reason-of">
							{ofTwo.length > 1 ? `${JUDGES[at] ?? "next"} judge · ` : ""}
							{of}
						</span>
					) : (
						of && <span className="xp-faint">{of} · </span>
					)}
					{why}
				</p>
			))}
			{ofTwo.length > 0 && (
				<p className="reason xp-faint">
					Each judge saw only A and B, never which version is which.
					{ofTwo.length > 1 && " The second saw them swapped."}
				</p>
			)}
		</>
	);
}

const JUDGES = ["first", "second"];

/** What the checks' columns hold, where a judge's hold its pick and its words. */
const CHECK_HEADS = {
	criterion: "Check",
	picked: "Result",
	reasoning: "Found",
} as const;

/** The judges' words, a line a question, then the checks, by themselves: code answers them. Pressed, each reason whole and
 * whose it is. */
function JudgesWords(props: {
	readings: readonly PairReadingSummary[];
	answers: Answer[];
	a: string;
	b: string;
}) {
	const { ref, width } = useWidth<HTMLDivElement>();
	const columns = answerColumnsOf(props.readings, props.a, props.b, width);
	const judged = props.answers.filter(({ isCheck }) => !isCheck);
	const checks = props.answers.filter(({ isCheck }) => isCheck);
	return (
		<div ref={ref}>
			<DataGrid
				component="JudgesWords"
				label="the judges' words"
				columns={
					judged.length
						? columns
						: columns.map((each) => ({
								...each,
								head: CHECK_HEADS[each.key as keyof typeof CHECK_HEADS],
							}))
				}
				groups={
					judged.length && checks.length
						? [
								{ rows: judged },
								{
									name: CHECK_HEADS.criterion,
									heads: CHECK_HEADS,
									rows: checks,
								},
							]
						: [{ rows: props.answers }]
				}
				keyOf={({ reading }) => reading}
				rowOf={({ reasons }) =>
					reasons.length
						? {
								more: <ReasoningWhole reasons={reasons} />,
							}
						: {}
				}
			/>
		</div>
	);
}

/** What stands under the words, read on demand. */
const Fold = (props: {
	name: string;
	fact?: string;
	component?: string;
	testId?: string;
	/** There is nothing in it yet: its place is kept. */
	isEmpty?: boolean;
	children?: React.ReactNode;
}) =>
	props.isEmpty ? (
		<div className="xp-fold" data-testid={props.testId} aria-disabled="true">
			<div className="xp-fold-name">{props.name}</div>
		</div>
	) : (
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

/** The two sides of a fold beside each other, each under its name: whose it is is never left to the order. */
const Both = (props: {
	sides: readonly [Side, Side];
	children: (at: 0 | 1) => React.ReactNode;
}) => (
	<div className="both">
		{([0, 1] as const).map((at) => (
			<div key={at}>
				<div className="fold-side">
					<code>{props.sides[at].label}</code>
				</div>
				{props.children(at)}
			</div>
		))}
	</div>
);

/** A call's name in the context: its label, else "call n"; never a class name. */
const ctxNameOf = (call: SampleCallView, at: number) =>
	callLabelOf(call) ?? `call ${at + 1}`;

/** A call and its place among its side's. */
interface PlacedCall {
	at: number;
	call: SampleCallView;
}

/** What changed in each call's request, as text, nothing folded. */
export const copiedChanges = (
	names: readonly [string, string],
	steps: readonly {
		step: string;
		both: readonly (PlacedCall & {
			change: ReturnType<typeof contextChangeOf>;
			isRecorded: boolean;
		})[];
		lone: readonly (PlacedCall & { only: string })[];
	}[],
): string =>
	[
		`Sent: ${names[0]} (-) vs ${names[1]} (+)`,
		...steps.flatMap(({ step, both, lone }) => [
			...both.map(({ call, at, change, isRecorded }) => {
				const head = `## ${step} · ${ctxNameOf(call, at)}`;
				if (!isRecorded) return `${head} · request not recorded`;
				if (change.changed === 0) return `${head} · unchanged`;
				const lines = change.whole.map(({ sign, text }) => `${sign} ${text}`);
				return [`${head} · +${change.added} -${change.removed}`, ...lines].join(
					"\n",
				);
			}),
			...lone.map(
				({ call, at, only }) => `## ${step} · ${ctxNameOf(call, at)} · ${only}`,
			),
		]),
	].join("\n\n");

/**
 * What each call was sent, the first version beside the second, on demand: folded, how many calls changed and how many one
 * side alone has; opened, the path step by step, each changed call with its diff inline, the unchanged ones one line.
 */
function ContextDiffs(props: {
	a?: SampleView;
	b?: SampleView;
	names: readonly [string, string];
}) {
	const steps = callsByStep(props.a?.calls ?? [], props.b?.calls ?? []).map(
		({ step, pairs }) => ({
			step,
			both: pairs.flatMap(({ a, b }) =>
				a && b
					? [
							{
								...b,
								change: contextChangeOf(a.call.request, b.call.request),
								isRecorded:
									a.call.request !== undefined && b.call.request !== undefined,
							},
						]
					: [],
			),
			lone: pairs.flatMap(({ a, b }) => {
				const [its, name] = b ? [b, props.names[1]] : [a, props.names[0]];
				return its && !(a && b)
					? [
							{
								...its,
								only: `only in ${name === "original" ? "the original" : name}`,
							},
						]
					: [];
			}),
		}),
	);
	if (!steps.length) return null;
	const both = steps.flatMap((each) => each.both);
	const isSame = ({ isRecorded, change }: (typeof both)[number]) =>
		isRecorded && change.changed === 0;
	const changed = both.filter((each) => each.isRecorded && !isSame(each));
	const lone = Map.groupBy(
		steps.flatMap((each) => each.lone),
		({ only }) => only,
	);
	return (
		<Fold
			name={`Sent: ${props.names[0]} vs ${props.names[1]}`}
			component="ContextDiff"
			fact={[
				`${changed.length} of ${countOf(both.length, "call")} changed`,
				...[...lone].map(([only, { length }]) => `${length} ${only}`),
			].join(" · ")}
		>
			{changed.length > 0 && (
				<div className="copy-changes">
					<CopyLink
						component="CopyChanges"
						name="copy all"
						title="Copy the full diff of every changed call, the folded lines too"
						text={copiedChanges(props.names, steps)}
					/>
				</div>
			)}
			<ol className="calls-path">
				{steps.map(({ step, ...its }) => {
					const same = its.both.filter(isSame);
					return (
						<li key={step}>
							<code className="calls-node">{step}</code>
							<ul>
								{its.both
									.filter((each) => !isSame(each))
									.map(({ at, call, change, isRecorded }) => (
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
								{its.lone.map(({ at, call, only }) => (
									<li key={`${only} ${at}`} data-testid="ctx-lone-call">
										<div className="xp-file">
											<code>{ctxNameOf(call, at)}</code>
											<span>{only}</span>
										</div>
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

/**
 * The steps whose outputs can be read: the one improved and the one finally seen, where the replay was to run on to it;
 * with no such step, every one it ran. Before either side is replayed, both have their place.
 */
const stepsShown = (
	{ a, b }: PairDetail,
	ran: readonly string[],
	improved: string | undefined,
	final: string | undefined,
): readonly string[] =>
	improved &&
	final &&
	((!a && !b) || [a, b].some((each) => each?.through === final))
		? [improved, final]
		: ran;

/** One pair whole. */
export function PairView(props: {
	pair: PairDetail;
	a: string;
	b: string;
	/** The case's step: the one improved. */
	node?: string;
	/** The step finally seen, when it is another, and the questions asked there: it is the one shown first. */
	final?: { step: string; readings: readonly string[] };
	/** The step chosen: kept from one case to the next. */
	step?: string;
	onStep?: (step: string) => void;
	/** Opens a replay in the Runs page (GUI-4). */
	onSample?: (id: string) => void;
	/** What the cases list says of it, question by question; none before a judge was asked. */
	readings?: readonly PairReadingSummary[];
	/** Its judges were asked: both sides were there. */
	isAsked?: boolean;
	questions?: ReadonlyMap<string, RubricCriterion>;
	/** Two replays of the same code, or one left over, by their places in the case (runs-cases-waves#D23). */
	replays?: readonly number[] | undefined;
}) {
	const { pair, onSample, final, replays, readings = [] } = props;
	/** What each side is called in the judges' words and under them; its own head says whose replay it is. */
	const [a = "", b = ""] = replays?.map(replayNameOf) ?? [props.a, props.b];
	const headOf = (version: string, name: string) =>
		[version, ...(replays && name ? [name] : [])].join(" · ");
	const isLeftOver = replays?.length === 1;
	const ran = nodesOf(pair);
	const steps = stepsShown(pair, ran, props.node, final?.step);
	const node =
		[props.step, ran.find((each) => each === final?.step), props.node].find(
			(each) => each && steps.includes(each),
		) ??
		steps[0] ??
		"";
	const isFinal = node === final?.step;
	const sides: [Side, Side] = [
		{
			label: headOf(props.a, a),
			read: pair.read?.a ?? [],
			...(pair.a ? { sample: pair.a } : {}),
		},
		{
			label: headOf(props.b, b),
			read: pair.read?.b ?? [],
			...(pair.b ? { sample: pair.b } : {}),
		},
	];
	const isReadFirst = isFinal
		? pair.finalReader !== undefined
		: pair.reader !== undefined && node === (props.node ?? steps[0]);
	/** What the judges of this step's questions read. */
	const readHere = (side: Side): Side => ({
		...side,
		read: side.read.filter(
			(each) =>
				each.readings.some((on) => final?.readings.includes(on)) === isFinal,
		),
	});
	/** The project's reader that made a text, by the questions that read it; none: the output as it is. */
	const readBy = (
		{ readings: names }: ReadableText,
		sample: SampleView | undefined,
	): ReadBy | undefined => {
		const reader = names
			.map((name) => props.questions?.get(name)?.reader)
			.find(Boolean);
		// its file may name the steps it reads, which no record holds: known where the replay ran one alone
		const its = sample?.nodes.map((each) => each.node) ?? [];
		const step = its.length === 1 ? its[0] : undefined;
		const shown = its.find((each) => each === node);
		return reader
			? { reader, step, shown, isOverOutput: isReadFirst }
			: undefined;
	};
	const outputOn = (at: 0 | 1) =>
		sides[at].sample?.nodes.find((each) => each.node === node)?.output;
	const improved = props.node ?? steps[0];
	/** What a step is to the experiment: the one the versions change, the one its questions are asked on, both, or neither. */
	const stepTold = (step: string): { words: string; title: string } => {
		const isWorkedOn = step === improved;
		const isJudged = [...(props.questions?.values() ?? [])].some(({ nodes }) =>
			nodes.includes(step),
		);
		const isRead =
			step === final?.step
				? pair.finalReader !== undefined
				: isWorkedOn && pair.reader !== undefined;
		const judged = `The step that is judged${isRead ? "; shown as the judges read it" : ""}.`;
		if (isWorkedOn && isJudged)
			return {
				words: "worked on · judged",
				title: `The step the versions change, and ${judged.charAt(4).toLowerCase()}${judged.slice(5)}`,
			};
		if (isWorkedOn)
			return {
				words: "worked on",
				title: "The step the versions change. Nothing is judged here.",
			};
		if (isJudged) return { words: "judged", title: judged };
		return {
			words: "",
			title: "A step the replay ran through. Nothing is judged here.",
		};
	};
	return (
		<>
			{steps.length > 1 && (
				<div className="xp-seg xp-step" data-component="ReplayChain">
					{steps.map((each) => {
						const { words, title } = stepTold(each);
						return (
							<button
								type="button"
								key={each}
								aria-pressed={each === node}
								title={title}
								onClick={() => props.onStep?.(each)}
							>
								{each}
								{words && <span className="xp-faint"> · {words}</span>}
							</button>
						);
					})}
				</div>
			)}
			<div className="both" data-component="AtlasPair">
				{([0, 1] as const).map((at) => (
					<PairSide
						key={at}
						side={isReadFirst ? readHere(sides[at]) : sides[at]}
						node={node}
						isReadFirst={isReadFirst}
						readBy={readBy}
						noSample={
							at === 1 && isLeftOver
								? "No second replay to judge it against."
								: props.isAsked
									? "This replay is gone from the records."
									: "Not replayed yet."
						}
						{...(onSample ? { onSample } : {})}
					/>
				))}
			</div>
			{readings.length > 0 && (
				<JudgesWords
					answers={answersOf(
						readings,
						pair.judgements,
						a,
						b,
						props.questions,
						replays,
					)}
					readings={readings}
					a={a}
					b={b}
				/>
			)}
			<div className="xp-folds">
				{isReadFirst ? (
					<Fold name={`${node}'s output`} testId="node-output">
						<Both sides={sides}>
							{(at) => <ReadableOutput output={outputOn(at)} name={node} />}
						</Both>
					</Fold>
				) : (
					(!pair.read || sides.some(({ read }) => read.length)) && (
						<Fold
							name="As the judges read it"
							testId="judges-read"
							isEmpty={!pair.read}
						>
							<Both sides={sides}>
								{(at) => <ReadLines side={sides[at]} readBy={readBy} />}
							</Both>
						</Fold>
					)
				)}
				{pair.a?.store && (
					<Fold
						name="Store"
						testId="pair-store"
						fact={storeFactOf(pair.a.store, pair.b?.store)}
					>
						<StoreDiff
							a={pair.a.store}
							{...(pair.b?.store ? { b: pair.b.store } : {})}
							labels={[a, b]}
						/>
					</Fold>
				)}
				{sides.some(({ sample }) => sample?.calls.length) && (
					<Fold
						name="Model calls"
						fact={sides
							.flatMap(({ sample }, at) =>
								sample ? [`${[a, b][at]} ${dollars(sample.cost)}`] : [],
							)
							.join(" · ")}
					>
						<Both sides={sides}>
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
				<ContextDiffs a={pair.a} b={pair.b} names={[a, b]} />
				<Fold name="Case input" testId="case-input">
					<ReadableOutput output={pair.sources} name="input" />
				</Fold>
			</div>
		</>
	);
}
