// The context of a lab's variant, drawn against its parent (call-labs#D26): folded to its change summary, then changes ·
// whole · raw, the Parameters card, each changed block as a diff; and a reply's found words marked.
import type {
	LabContext,
	LabDetail,
	LabParameterChange,
} from "@graph-bench/contracts";
import { useState } from "react";
import { type ContextBlock, ContextBlocks } from "../calls";
import { countOf } from "../lib/amount-words";
import { ValueDiff } from "../lib/json-viewer";
import { type DiffLine, lineDiffOf } from "../lib/line-diff";
import { jsonInText } from "../lib/read-json";
import { TextChange } from "../lib/text-change";
import "./lab-context.css";
import { useVersionedRead } from "./versioned-read";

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
	/** The lab's rounds as they stand: the context is read again when they change. */
	version: string;
}) {
	const reading = useVersionedRead<LabContext>(
		contextPathOf(props.lab.name, props.variant),
		props.version,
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
export function TextDiff(props: {
	block: ContextBlock;
	whole?: boolean;
	/** Only the lines added and removed: what changed at a glance, the context being a press away. */
	changesOnly?: boolean;
}) {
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
	const shown = changedLinesOf(
		props.whole
			? lines
			: props.changesOnly
				? lines.filter((line) => line.sign !== " " && line.text.trim() !== "")
				: hunksOf(lines),
	);
	return (
		<pre className="tdiff" data-testid="block-diff">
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
