// A round's panel (call-labs#D26, v17's round pane): its header, the context folded to its change summary
// (`StepContext`: changes · whole · raw, the Parameters card, the blocks against the parent), an ask's exchange
// (`AskExchange`), and the replies newest first, as read or whole, with find and `FoldAll` (`AskReply` for an ask).
import type {
	LabContext,
	LabDetail,
	LabParameterChange,
	LabRound,
	LabTry,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { type ContextBlock, ContextBlocks } from "../calls";
import { countOf, dollarsOf } from "../lib/amount-words";
import { type DiffLine, lineDiffOf } from "../lib/line-diff";
import { useReadJson } from "../lib/use-read-json";
import { CallOfLab } from "./call-of-lab";
import { readPathsOf, valueAtPath } from "./reply-reading";

type ContextMode = "changes" | "whole" | "raw";
type ReplyMode = "as read" | "whole";

export function RoundPanel(props: {
	lab: LabDetail;
	round: LabRound;
	liveSeq: number;
	onOpenCall: (address: string) => void;
	/** What an experiment draws above the round's context: its decision, the person's words, its Peers (experiments#D24). */
	decision?: ReactNode;
	/** The find over the replies, held by the host's one bar (one-design#D1): the panel draws no field of its own. */
	find?: string;
}) {
	const { lab, round } = props;
	const variant = lab.variants.find((each) => each.name === round.variant);
	const readPaths = readPathsOf(lab.reads, round.variant);
	const [replyMode, setReplyMode] = useState<ReplyMode>("as read");
	const shownMode: ReplyMode = readPaths.length ? replyMode : "whole";
	return (
		<section
			className="rpane"
			aria-label="round"
			data-testid="round-panel"
			data-round={`${round.variant}#${round.round}`}
		>
			<div className="rphd">
				<b className="rpname" data-testid="round-variant">
					{round.kind === "ask"
						? `ask · ${round.variant}`
						: `v:${round.variant}`}
				</b>
				<span className="rpback">
					←{" "}
					<CallOfLab
						source={lab.source}
						onOpenCall={props.onOpenCall}
						className="rpcall"
					/>
				</span>
				{(round.kind === "ask" ? round.variant : variant?.parent) && (
					<span
						className="rpfrom"
						data-testid="round-parent"
						data-component="lab-round-parent"
					>
						from {round.kind === "ask" ? round.variant : variant?.parent}
					</span>
				)}
				{lab.model && (
					<code className="rpmodel" data-component="call-model">
						{lab.model}
					</code>
				)}
				<span className="grow" />
				{readPaths.length > 0 && (
					<Segments
						modes={["as read", "whole"]}
						mode={shownMode}
						onMode={setReplyMode}
						testId="reply-mode"
					/>
				)}
			</div>
			<div className="rpscroll">
				{props.decision}
				{round.kind === "ask" ? (
					<AskExchange lab={lab} round={round} />
				) : (
					<RoundContext
						key={round.variant}
						lab={lab}
						variant={round.variant}
						liveSeq={props.liveSeq}
					/>
				)}
				{round.kind === "ask" ? null : (
					<Replies
						tries={round.tries}
						mode={shownMode}
						readPaths={readPaths}
						find={props.find}
					/>
				)}
			</div>
		</section>
	);
}

function Segments<Mode extends string>(props: {
	modes: Mode[];
	mode: Mode;
	onMode: (mode: Mode) => void;
	testId: string;
	component?: string;
}) {
	return (
		<span
			className="seg"
			data-testid={props.testId}
			data-component={props.component}
		>
			{props.modes.map((mode) => (
				<button
					type="button"
					key={mode}
					className={mode === props.mode ? "on" : ""}
					aria-pressed={mode === props.mode}
					onClick={(event) => {
						// inside a summary, a mode never folds its card
						event.preventDefault();
						event.stopPropagation();
						props.onMode(mode);
					}}
				>
					{mode}
				</button>
			))}
		</span>
	);
}

/** "system[0] · text, messages[2].content[0] · whitespace only", or what the context is when nothing changed. */
function changeSummaryOf(
	context: LabContext | undefined,
	isBaseline: boolean,
): string {
	if (!context) return "reading…";
	const changed = context.blocks.filter((block) => block.change);
	const keys = (context.parameterChanges ?? []).map((change) => change.key);
	const parameters = keys.length ? [`parameters · ${keys.join(", ")}`] : [];
	if (changed.length === 0 && parameters.length) return parameters.join(", ");
	if (changed.length === 0)
		return isBaseline
			? `the call's context · ${countOf(context.blocks.length, "block")}`
			: `unchanged from ${context.parent ?? "its parent"}`;
	return [...changed.map(changeWordsOf), ...parameters].join(", ");
}

/** `system[0] · 1 line changed` (v17's summary), `tools.json filled`, or the change's kind when it is neither. */
function changeWordsOf(block: ContextBlock): string {
	if (block.change === "fill") return `${block.address} filled`;
	if (block.change !== "text" || block.parentText === undefined)
		return `${block.address} · ${block.change}`;
	const diff = lineDiffOf(block.parentText, block.text);
	const lines = Math.max(
		diff.filter((line) => line.sign === "+").length,
		diff.filter((line) => line.sign === "-").length,
	);
	return `${block.address} · ${lines} ${lines === 1 ? "line" : "lines"} changed`;
}

/** The context, folded to its change summary (v17 `StepContext`). */
export function RoundContext(props: {
	lab: Pick<LabDetail, "name">;
	variant: string;
	liveSeq: number;
}) {
	const reading = useReadJson<LabContext>(
		`/api/labs/${encodeURIComponent(props.lab.name)}/variants/${encodeURIComponent(props.variant)}/context`,
		props.liveSeq,
	);
	const context = reading && "value" in reading ? reading.value : undefined;
	const [mode, setMode] = useState<ContextMode>("changes");
	const [open, setOpen] = useState(false);
	const changed = context?.blocks.filter((block) => block.change) ?? [];
	// a round that changed only a parameter has changes too: its Parameters card (V4-3)
	const anyChange =
		changed.length > 0 || (context?.parameterChanges?.length ?? 0) > 0;
	const shownMode: ContextMode =
		mode === "changes" && !anyChange ? "whole" : mode;
	return (
		<details
			className="xpcard"
			data-testid="round-context"
			data-component="lab-round-context"
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary>
				<b>Context</b>
				<span className="f" data-testid="context-change-summary">
					{reading && "problem" in reading
						? `could not be read (${reading.problem})`
						: changeSummaryOf(context, props.variant === props.lab.name)}
				</span>
				<span className="grow" />
				{/* v17 `LabMode`: on the summary line, right, while the context is open */}
				{context && open && (
					<Segments
						modes={["changes", "whole", "raw"]}
						mode={shownMode}
						onMode={setMode}
						testId="context-mode"
						component="lab-mode"
					/>
				)}
			</summary>
			{context && (
				<div className="xpbody">
					<ParametersCard key={context.variant} context={context} />
					{shownMode === "raw" ? (
						<pre className="rawctx" data-testid="context-raw">
							{JSON.stringify(context.sent ?? null, null, 2)}
						</pre>
					) : shownMode === "changes" && changed.length === 0 ? (
						<div className="f labnote">No change in context.</div>
					) : (
						<div className="xc" data-component="call-context">
							<ContextBlocks
								whole={shownMode === "whole"}
								blocks={shownMode === "changes" ? changed : context.blocks}
								diff={(block) => (
									<TextDiff block={block} whole={shownMode === "whole"} />
								)}
							/>
						</div>
					)}
				</div>
			)}
		</details>
	);
}

const valueText = (value: unknown) =>
	typeof value === "string" ? value : JSON.stringify(value);

/** A parameter's value; changed against the parent, the old one struck with the new beside (v2-F12). */
function ParameterValue(props: {
	value: unknown;
	change: LabParameterChange | undefined;
}) {
	if (!props.change) return <>{valueText(props.value)}</>;
	return (
		<span data-testid="parameter-change">
			{"before" in props.change ? (
				<del>{valueText(props.change.before)}</del>
			) : (
				<em>added</em>
			)}{" "}
			{valueText(props.value)}
		</span>
	);
}

function ParametersCard(props: { context: LabContext }) {
	const changes = new Map(
		(props.context.parameterChanges ?? []).map((change) => [
			change.key,
			change,
		]),
	);
	// a key only params.json holds (betas: a header) is listed from its change
	const entries = [
		...Object.entries(props.context.parameters),
		...[...changes.values()]
			.filter(
				(change) =>
					"after" in change && !(change.key in props.context.parameters),
			)
			.map((change) => [change.key, change.after] as [string, unknown]),
	];
	const removed = [...changes.values()].filter(
		(change) => !("after" in change),
	);
	return (
		<details
			className="xpcard params"
			data-testid="round-parameters"
			data-component="call-parameters"
			open={changes.size > 0}
		>
			<summary>
				<b>Parameters</b>
				<span className="f">
					{countOf(entries.length, "key")}
					{props.context.missing.length > 0 &&
						` · not sent: ${props.context.missing.join(", ")}`}
				</span>
			</summary>
			<dl>
				{entries.map(([key, value]) => (
					<div key={key}>
						<dt>{key}</dt>
						<dd>
							<ParameterValue value={value} change={changes.get(key)} />
						</dd>
					</div>
				))}
				{removed.map((change) => (
					<div key={change.key} data-testid="parameter-change">
						<dt>{change.key}</dt>
						<dd>
							<del>{valueText(change.before)}</del> removed
						</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

/** Unchanged lines kept around each change; longer unchanged runs fold to one line. */
const DIFF_CONTEXT_LINES = 2;

type DiffShown = DiffLine | { folded: number };

/** The diff's hunks: each change with its context, the unchanged runs between folded. */
function hunksOf(lines: DiffLine[]): DiffShown[] {
	const near = lines.map((_, index) =>
		lines
			.slice(
				Math.max(0, index - DIFF_CONTEXT_LINES),
				index + DIFF_CONTEXT_LINES + 1,
			)
			.some((line) => line.sign !== " "),
	);
	const shown: DiffShown[] = [];
	lines.forEach((line, index) => {
		if (near[index]) {
			shown.push(line);
			return;
		}
		const last = shown[shown.length - 1];
		if (last && "folded" in last) last.folded++;
		else shown.push({ folded: 1 });
	});
	return shown;
}

/** A changed block's text against its parent's, as hunks; `whole`, every unchanged line with them. */
export function TextDiff(props: {
	block: ContextBlock;
	whole?: boolean;
	/** Only the lines added and removed: what changed at a glance, the context being a press away. */
	changesOnly?: boolean;
}) {
	// a fill is all added: the request never held the placeholder it replaces (D32)
	const lines =
		props.block.change === "fill"
			? props.block.text
					.split("\n")
					.map((text): DiffLine => ({ sign: "+", text }))
			: lineDiffOf(props.block.parentText ?? "", props.block.text);
	const shown: DiffShown[] = props.whole
		? lines
		: props.changesOnly
			? lines.filter((line) => line.sign !== " " && line.text.trim() !== "")
			: hunksOf(lines);
	return (
		<pre className="tdiff" data-testid="block-diff">
			{shown.map((line, index) =>
				"folded" in line ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are its order; equal lines repeat.
					<span key={index} className="fold">
						{`  … ${line.folded} unchanged ${line.folded === 1 ? "line" : "lines"}
`}
					</span>
				) : (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are its order; equal lines repeat.
						key={index}
						className={
							line.sign === "+" ? "add" : line.sign === "-" ? "del" : "same"
						}
					>
						{line.sign} {line.text}
						{"\n"}
					</span>
				),
			)}
		</pre>
	);
}

const secondsOf = (tryShown: LabTry) =>
	tryShown.tookMs === undefined
		? undefined
		: `${(tryShown.tookMs / 1000).toFixed(1)} s`;

function factsOf(tryShown: LabTry): string {
	return [
		`try ${tryShown.n}`,
		tryShown.status === "sending" ? "sending…" : secondsOf(tryShown),
		tryShown.status === "answered" ? dollarsOf(tryShown.cost) : undefined,
		tryShown.status === "failed" ? "failed" : undefined,
	]
		.filter(Boolean)
		.join(" · ");
}

/** What a try shows: its read paths' values (as read), its reply whole, its error, or that it is still sending. */
function replyTextOf(
	tryShown: LabTry,
	mode: ReplyMode,
	readPaths: string[],
): string {
	if (tryShown.status === "failed") return tryShown.error ?? "failed";
	if (tryShown.status === "sending") return tryShown.reply ?? "";
	if (mode === "whole") return tryShown.reply ?? "";
	return readPaths
		.map((path) => {
			// the CLI's one alias: the whole answer, whatever its blocks
			const value =
				path === "response.text"
					? tryShown.reply
					: valueAtPath(tryShown.response, path);
			return `${path}: ${typeof value === "string" ? value : JSON.stringify(value)}`;
		})
		.join("\n");
}

function Replies(props: {
	tries: LabTry[];
	mode: ReplyMode;
	readPaths: string[];
	/** Held by the host's bar: no field here. */
	find?: string;
}) {
	const [typedFind, setFind] = useState("");
	const find = props.find ?? typedFind;
	const [folded, setFolded] = useState(false);
	const newestFirst = [...props.tries].sort((left, right) => right.n - left.n);
	const shown = newestFirst.map((tryShown) => {
		const text = replyTextOf(tryShown, props.mode, props.readPaths);
		return { tryShown, text, found: foundIn(text, find) };
	});
	const total = shown.reduce((sum, each) => sum + each.found.length, 0);
	const holding = shown.filter((each) => each.found.length > 0).length;
	return (
		<section className="xpsec" aria-label="replies">
			<div className="rphead">
				<h3>Replies, newest first</h3>
				<span className="grow" />
				{props.find === undefined && (
					<input
						className="pane-find"
						placeholder="Find in replies"
						aria-label="find in replies"
						data-testid="replies-find"
						value={find}
						onChange={(event) => setFind(event.target.value)}
					/>
				)}
				{find && (
					<span className="findn" data-testid="replies-find-count">
						{countOf(total, "match", "matches")} in {holding} of{" "}
						{countOf(shown.length, "try", "tries")}
					</span>
				)}
				<button
					type="button"
					className="rpfold"
					data-testid="fold-all"
					onClick={() => setFolded((was) => !was)}
				>
					{folded ? "Unfold all" : "Fold all"}
				</button>
			</div>
			<div className="xpreplies">
				{shown.map(({ tryShown, text, found }) => {
					const hit = !find || found.length > 0;
					return (
						<details
							key={tryShown.address}
							className={`xpreply${hit ? "" : " nohit"} st-${tryShown.status}`}
							open={!folded}
							data-testid="reply"
							data-status={tryShown.status}
							data-found={find ? found.length : undefined}
						>
							<summary className="xpfacts">
								{factsOf(tryShown)}
								{find && found.length > 0 && (
									<span className="findn" data-testid="reply-find-count">
										{" · "}
										{found.length} found
									</span>
								)}
							</summary>
							<pre>
								<MarkedText text={text} found={found} length={find.length} />
							</pre>
						</details>
					);
				})}
			</div>
		</section>
	);
}

/** Where the words are found in a reply, case ignored: each match's start. */
function foundIn(text: string, words: string): number[] {
	if (!words) return [];
	const haystack = text.toLowerCase();
	const needle = words.toLowerCase();
	const starts: number[] = [];
	for (
		let at = haystack.indexOf(needle);
		at !== -1;
		at = haystack.indexOf(needle, at + needle.length)
	)
		starts.push(at);
	return starts;
}

/** A reply with each found match in a `<mark>`. */
export function MarkedText(props: {
	text: string;
	found: number[];
	length: number;
}) {
	if (props.found.length === 0) return props.text;
	const { length } = props;
	const parts: React.ReactNode[] = [];
	let from = 0;
	for (const start of props.found) {
		parts.push(props.text.slice(from, start));
		parts.push(
			<mark key={start} data-testid="find-mark">
				{props.text.slice(start, start + length)}
			</mark>,
		);
		from = start + length;
	}
	parts.push(props.text.slice(from));
	return parts;
}

/** The try an ask asked: the same variant's try `n`, from its latest resend round before the ask. */
function askedTryOf(
	lab: LabDetail,
	ask: LabRound,
	n: number,
): LabTry | undefined {
	return lab.rounds
		.filter(
			(round) =>
				round.variant === ask.variant &&
				round.kind === "try" &&
				round.round < ask.round,
		)
		.flatMap((round) => round.tries)
		.filter((each) => each.n === n)
		.pop();
}

/** The two turns an ask adds to the try's request (D21): the try's answer, then the question. */
function askTurnsOf(asked: LabTry | undefined, ask: LabTry): ContextBlock[] {
	const answer = asked?.reply ?? "";
	const question = ask.question ?? "";
	return [
		{
			address: `${asked?.address ?? "the try"} · answer`,
			role: "assistant",
			type: "text",
			chars: answer.length,
			cacheControl: false,
			text: answer,
		},
		{
			address: "question",
			role: "user",
			type: "text",
			chars: question.length,
			cacheControl: false,
			text: question,
		},
	];
}

/** "cut at <n> tokens · max_tokens" when the answer stopped at its cap. */
function cutWordsOf(ask: LabTry): string | undefined {
	const stop = (ask.response as { stop_reason?: unknown } | undefined)
		?.stop_reason;
	return stop === "max_tokens"
		? `cut at ${ask.usage?.output.toLocaleString() ?? "—"} tokens · max_tokens`
		: undefined;
}

/** An ask's round (v17 a-exp 5, `AskExchange`, `AskReply`): its context `+2 messages`, then its Reply. */
/** An ask's context: its two added turns, or (raw) the ask's own body as it was sent (call-labs#D21, #D26). */
function AskContext(props: {
	lab: LabDetail;
	round: LabRound;
	turns: ContextBlock[];
}) {
	const [mode, setMode] = useState<"whole" | "raw">("whole");
	const [open, setOpen] = useState(false);
	const variantPath = `/api/labs/${encodeURIComponent(props.lab.name)}/variants/${encodeURIComponent(props.round.variant)}/context`;
	// whole: the variant's context as the try sent it; raw: the ask's own body
	const reading = useReadJson<LabContext>(
		open
			? mode === "raw"
				? `${variantPath}?round=${props.round.round}`
				: variantPath
			: undefined,
		0,
	);
	const context = reading && "value" in reading ? reading.value : undefined;
	return (
		<details
			className="xpcard"
			data-testid="round-context"
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary>
				<b>Context</b>
				<span className="f" data-testid="context-change-summary">
					+2 messages
				</span>
				<span className="grow" />
				{/* v17 a-exp 5: the modes on the summary line, right, as V4-2 */}
				{open && (
					<Segments
						modes={["whole", "raw"]}
						mode={mode}
						onMode={setMode}
						testId="context-mode"
					/>
				)}
			</summary>
			<div className="xpbody">
				{mode === "raw" ? (
					<pre className="rawctx" data-testid="context-raw">
						{context?.sent === undefined
							? "reading…"
							: JSON.stringify(context.sent, null, 2)}
					</pre>
				) : (
					<div className="xc">
						{/* the parent variant's blocks unmarked: its own change belongs to its round, not the ask's (V4-9) */}
						{context && (
							<ContextBlocks
								whole
								blocks={context.blocks.map(
									({ change: _change, parentText: _parent, ...block }) => block,
								)}
							/>
						)}
						{/* the asked try's answer and the question: the two turns the ask added (D21) */}
						<ContextBlocks blocks={props.turns} added whole />
					</div>
				)}
			</div>
		</details>
	);
}

function AskExchange(props: { lab: LabDetail; round: LabRound }) {
	return props.round.tries.map((ask) => {
		const turns = askTurnsOf(askedTryOf(props.lab, props.round, ask.n), ask);
		const cut = cutWordsOf(ask);
		const facts = [
			"answer",
			ask.status === "sending" ? "asking…" : secondsOf(ask),
			ask.usage && `${ask.usage.output.toLocaleString()} tokens out`,
		]
			.filter(Boolean)
			.join(" · ");
		return (
			<div key={ask.address} data-testid="ask-exchange">
				<AskContext lab={props.lab} round={props.round} turns={turns} />
				<section className="xpsec" aria-label="reply">
					<div className="rphead">
						<h3>Reply</h3>
					</div>
					<div className="xpreplies">
						<div className="xpreply" data-testid="ask-reply">
							<div className="xpfacts">{facts}</div>
							<pre>
								{ask.status === "failed"
									? (ask.error ?? "failed")
									: (ask.reply ?? "")}
							</pre>
							{cut && <div className="cutmark">{cut}</div>}
						</div>
					</div>
				</section>
			</div>
		);
	});
}
