// The context of a lab's variant, drawn against its parent (call-labs#D26): folded to its change summary, then changes ·
// whole · raw, the Parameters card, each changed block as a diff; and a reply's found words marked.
import type { LabContext, LabParameterChange } from "@graph-bench/contracts";
import { useState } from "react";
import { type ContextBlock, ContextBlocks } from "../calls";
import { countOf } from "../lib/amount-words";
import { copyText, JsonViewer, ValueDiff } from "../lib/json-viewer";
import { type DiffLine, lineDiffOf, lineEndingsOf } from "../lib/line-diff";
import { jsonInText } from "../lib/read-json";
import { TextChange } from "../lib/text-change";
import "./lab-context.css";
import { useVersionedRead } from "../lib/versioned-read";

/** The read API's path of a variant's context. */
export const contextPathOf = (lab: string, variant: string): string =>
	`/api/labs/${encodeURIComponent(lab)}/variants/${encodeURIComponent(variant)}/context`;

type ContextMode = "changes" | "whole" | "raw";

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

/** What the request is read beside. */
export interface ContextSide {
	words: string;
	/** Absent, what it was made from. */
	variant?: string;
}
/** The same version's request to one case, and what it can be read beside there; none, as it is. */
export interface ContextCase {
	name: string;
	lab: string;
	variant: string;
	sides: ContextSide[];
}

/** Where in a request a block stands, as it is said. */
function partOf(address: string): string {
	const [, part, n] =
		/^(system|tools|messages)\b(?:\[(\d+)\])?/.exec(address) ?? [];
	return part === "messages" ? `message ${Number(n) + 1}` : (part ?? address);
}

/** Where a changed block stands, as the diff's path label: `message 2 · user`, `system`, `tools.json` (GP1 GUI-17). */
export function whereOf(block: ContextBlock): string {
	if (block.file) return block.file;
	const part = partOf(block.address);
	return part.startsWith("message") ? `${part} · ${block.role}` : part;
}

/** `system · 6 lines changed`, `tools.json filled`, or the change's kind when it is neither. */
function changeWordsOf(block: ContextBlock): string {
	if (block.change === "fill") return `${block.address} filled`;
	if (block.change !== "text" || block.parentText === undefined)
		return `${partOf(block.address)} · ${block.change}`;
	const diff = lineDiffOf(block.parentText, block.text);
	const lines = Math.max(
		diff.filter((line) => line.sign === "+").length,
		diff.filter((line) => line.sign === "-").length,
	);
	const endings = lineEndingsOf(block.parentText, block.text);
	const words = lines > 0 ? `${countOf(lines, "line")} changed` : "";
	return `${partOf(block.address)} · ${[words, endings].filter(Boolean).join(", ")}`;
}

/** Longer ones are counted. */
const SHORT_LINE = 90;

/** The changed lines themselves when they are one or two short ones, else where and how much; what it is, when nothing changed. */
/** `brief`: only a short change said on the line; a long one is left to the card (a comparison's diff). */
export function ChangeSummary({
	context,
	brief,
}: {
	context: LabContext;
	brief?: boolean;
}) {
	const changed = context.blocks.filter((block) => block.change);
	const parameters = (context.parameterChanges ?? []).map((each) =>
		[
			each.key,
			"before" in each && valueText(each.before),
			"before" in each && "→",
			"after" in each ? valueText(each.after) : "removed",
		]
			.filter(Boolean)
			.join(" "),
	);
	const lines = changed
		.flatMap((block) => lineDiffOf(block.parentText ?? "", block.text))
		.filter((line) => line.sign !== " " && line.text.trim() !== "");
	const isShort =
		changed.every((block) => block.change === "text") &&
		lines.length > 0 &&
		lines.length + parameters.length <= 2 &&
		lines.every((line) => line.text.trim().length <= SHORT_LINE);
	// the diff says where it stands: its path label first (GP1 GUI-17)
	const where = [...new Set(changed.map(whereOf))].join(", ");
	if (isShort)
		return (
			<>
				{where && (
					<span className="ctx-where" data-testid="context-change-where">
						{where}
					</span>
				)}
				{lines.map((line) => (
					<code
						key={`${line.sign}${line.text}`}
						className={line.sign === "+" ? "add" : "del"}
					>
						{line.sign === "+" ? "+" : "−"} {line.text.trim()}
					</code>
				))}
				{parameters.join(", ")}
			</>
		);
	if (brief)
		return where ? (
			<span className="ctx-where" data-testid="context-change-where">
				{where}
			</span>
		) : null;
	return (
		[...changed.map(changeWordsOf), ...parameters].join(", ") ||
		(context.parent
			? "no change"
			: `as it was sent · ${countOf(context.blocks.length, "block")}`)
	);
}

/**
 * A request, folded to what was changed in it; opened, its changes · whole · raw, and to copy. Beside what it is read, and
 * to which case, is chosen on its line. The one place a request stands in: a version's, the baseline's, and as `diff` the
 * two of a comparison, whose other side is given.
 */
export function RequestContext(props: {
	name: "context" | "diff";
	/** The first is read, until another is chosen. */
	cases: ContextCase[];
	/** `differs in 3 of 21 cases`. */
	note?: string;
}) {
	const { name, cases, note } = props;
	// the same one while it is open: in a batch another case is the newest at each act, and each would be read
	const [caseOf, setCase] = useState(cases[0]?.variant);
	const [beside, setBeside] = useState<string>();
	const [mode, setMode] = useState<ContextMode>("changes");
	const [open, setOpen] = useState(false);
	const read = cases.find(({ variant }) => variant === caseOf) ?? cases[0];
	const { lab = "", variant = "", sides = [] } = read ?? {};
	const side = sides.find(({ words }) => words === beside) ?? sides[0];
	// one that was sent never changes
	const reading = useVersionedRead<LabContext>(
		contextPathOf(lab, variant) +
			(side?.variant ? `?against=${encodeURIComponent(side.variant)}` : ""),
		"",
	);
	const context = reading && "value" in reading ? reading.value : undefined;
	const changed = context?.blocks.filter((block) => block.change) ?? [];
	// a round that changed only a parameter has changes too: its Parameters card (V4-3)
	const anyParameter = (context?.parameterChanges?.length ?? 0) > 0;
	const shownMode: ContextMode =
		mode === "changes" && !changed.length && !anyParameter ? "whole" : mode;
	const copy = () => {
		if (!context) return;
		const system = context.blocks.filter(({ address }) =>
			address.startsWith("system"),
		);
		copyText(
			shownMode === "raw"
				? JSON.stringify(context.sent ?? null, null, 2)
				: (system.length ? system : context.blocks)
						.map(({ text }) => text)
						.join("\n\n"),
		);
	};
	return (
		<details
			className="xpcard ctx"
			data-testid="round-context"
			data-component="lab-round-context"
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary>
				<b>{name}</b>
				<span className="f" data-testid="context-change-summary">
					{context ? (
						<ChangeSummary context={context} brief={name === "diff"} />
					) : reading && "problem" in reading ? (
						`could not be read (${reading.problem})`
					) : (
						"reading…"
					)}
				</span>
				{name === "context" && sides.length > 0 && (
					<Choice
						label="read beside"
						options={sides.map(({ words }) => [words, `vs ${words}`])}
						chosen={side?.words}
						onChoose={setBeside}
					/>
				)}
				{note && <span className="f">{note}</span>}
				{open && cases.length > 1 && (
					<Choice
						label="the case"
						options={cases.map((each) => [each.variant, each.name])}
						chosen={variant}
						onChoose={setCase}
					/>
				)}
				<span className="grow" />
				{/* v17 `LabMode`: on the summary line, right, while the context is open */}
				{context && open && (
					<>
						<Segments
							modes={["changes", "whole", "raw"]}
							mode={shownMode}
							onMode={setMode}
							testId="context-mode"
							component="lab-mode"
						/>
						{shownMode !== "changes" && (
							<button
								type="button"
								className="ctx-copy"
								title={
									shownMode === "raw"
										? "the request as sent"
										: "the prompt whole"
								}
								onClick={(event) => {
									event.preventDefault();
									copy();
								}}
							>
								copy
							</button>
						)}
					</>
				)}
			</summary>
			{context && open && (
				<div className="xpbody rpane">
					{(anyParameter || shownMode === "raw") && (
						<ParametersCard
							key={`${context.variant}${shownMode}`}
							context={context}
						/>
					)}
					{shownMode === "raw" ? (
						// the request as it was sent, read in the page's own viewer; copy gives it exact
						<div className="rawctx" data-testid="context-raw">
							<JsonViewer
								value={context.sent ?? null}
								path=""
								openDepth={2}
								toolbar={false}
							/>
						</div>
					) : (
						<div className="xc" data-component="call-context">
							<ContextBlocks
								whole={shownMode === "whole"}
								folded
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

/** One of several, on the line; the only one is said. */
function Choice(props: {
	label: string;
	options: [value: string, words: string][];
	chosen: string | undefined;
	onChoose: (value: string) => void;
}) {
	if (props.options.length < 2)
		return <span className="f">{props.options[0]?.[1]}</span>;
	return (
		<select
			aria-label={props.label}
			value={props.chosen}
			// inside a summary, a choice never folds its card
			onClick={(event) => event.preventDefault()}
			onChange={(event) => props.onChoose(event.target.value)}
		>
			{props.options.map(([value, words]) => (
				<option key={value} value={value}>
					{words}
				</option>
			))}
		</select>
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

/** A line this long reads better as one that changed than as itself twice. */
const LONG_LINE = 200;

type DiffShown = DiffLine | { folded: number } | { old: string; now: string };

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

/** A run of lines removed then as many added, the long ones read as lines that changed. */
function changedLinesOf(lines: DiffShown[]): DiffShown[] {
	const runFrom = (at: number, sign: string) => {
		const end = lines.findIndex(
			(line, index) => index >= at && !("sign" in line && line.sign === sign),
		);
		return lines.slice(at, end < 0 ? undefined : end) as DiffLine[];
	};
	const shown: DiffShown[] = [];
	for (let at = 0; at < lines.length; ) {
		const gone = runFrom(at, "-");
		const came = runFrom(at + gone.length, "+");
		if (
			gone.length > 0 &&
			gone.length === came.length &&
			[...gone, ...came].some((line) => line.text.length > LONG_LINE)
		)
			shown.push(
				...gone.map((line, index) => ({
					old: line.text,
					now: came[index]?.text ?? "",
				})),
			);
		else if (gone.length + came.length > 0) shown.push(...gone, ...came);
		else shown.push(lines[at] as DiffShown);
		at += gone.length + came.length || 1;
	}
	return shown;
}

/** Both sides' JSON, when that is what each text holds, after the same words if any. */
function jsonPairOf(before: string, after: string) {
	const old = jsonInText(before);
	const now = old && jsonInText(after);
	return now &&
		old.prefix === now.prefix &&
		JSON.stringify(old.value) !== JSON.stringify(now.value)
		? { old: old.value, now: now.value }
		: undefined;
}

/** A changed block's text against its parent's: JSON by the paths that changed, else as hunks; `whole`, every unchanged line with them. */
export function TextDiff(props: { block: ContextBlock; whole?: boolean }) {
	const { change, parentText = "", text } = props.block;
	const json = change === "fill" ? undefined : jsonPairOf(parentText, text);
	if (json)
		return (
			<div className="tdiff" data-testid="block-diff">
				<ValueDiff {...json} path="" />
			</div>
		);
	// a fill is all added: the request never held the placeholder it replaces (D32)
	const lines =
		change === "fill"
			? text.split("\n").map((text): DiffLine => ({ sign: "+", text }))
			: lineDiffOf(parentText, text);
	const shown = changedLinesOf(props.whole ? lines : hunksOf(lines));
	const endings =
		change === "fill" ? undefined : lineEndingsOf(parentText, text);
	return (
		<pre className="tdiff" data-testid="block-diff">
			{endings && (
				<span className="fold" data-testid="line-endings">
					{`  ${endings}\n`}
				</span>
			)}
			{shown.map((line, index) =>
				"folded" in line ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are its order; equal lines repeat.
					<span key={index} className="fold">
						{`  … ${line.folded} unchanged ${line.folded === 1 ? "line" : "lines"}
`}
					</span>
				) : "old" in line ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are its order; equal lines repeat.
					<span key={index} className="chg">
						~ <TextChange old={line.old} now={line.now} />
						{"\n"}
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
