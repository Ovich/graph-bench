// One column (prototype `OneCall`): the call, its settings, its context, its run line, its answers; each part a row the
// other column shares.
import type { LabColumn } from "@graph-bench/contracts";
import { memo, useState } from "react";
import { ContextBlocks } from "../calls";
import { JsonViewer } from "../lib/json-viewer";
import { AnswerCard, jsonOf, pathsTo } from "./answer";
import { ParametersCard } from "./lab-context";
import { RunLine } from "./run-line";
import { labPathOf } from "./use-lab";

/** `claude-… · effort high`: what of the settings is read on their closed row. */
export function settingsWordsOf(request: unknown): string {
	const { model, output_config } = (request ?? {}) as {
		model?: string;
		output_config?: { effort?: string };
	};
	return [model, output_config?.effort && `effort ${output_config.effort}`]
		.filter(Boolean)
		.join(" · ");
}

/** The JSON an answer's first text holds: what stands open at first is read from it. */
const firstJsonOf = (column: LabColumn): unknown => {
	for (const answer of column.answers)
		for (const part of answer.parts)
			if (part.type === "text") {
				const json = jsonOf(part.text);
				if (json !== undefined) return json;
			}
	return undefined;
};

export const OneCall = memo(function OneCall(props: {
	column: LabColumn;
	at: number;
	onRan: () => void;
	onLink: (address: string) => void;
}) {
	const { column } = props;
	const [rawContext, setRawContext] = useState(false);
	const [rawAnswers, setRawAnswers] = useState(false);
	/** What the person opened and closed; before that, the answer's own first level. */
	const [chosen, setOpen] = useState<ReadonlySet<string>>();
	const first = firstJsonOf(column);
	const start = () => new Set(pathsTo(first, 1));
	const open = chosen ?? start();
	const toggle = (path: string, isOpen: boolean) =>
		setOpen((was) => {
			const now = new Set(was ?? start());
			if (isOpen) now.add(path);
			else now.delete(path);
			return now;
		});
	const openAll = () =>
		setOpen(
			new Set(
				column.answers.flatMap((answer) =>
					answer.parts.flatMap((part) =>
						part.type === "tool_use"
							? pathsTo(part.input, Number.POSITIVE_INFINITY)
							: part.type === "text"
								? pathsTo(jsonOf(part.text), Number.POSITIVE_INFINITY)
								: [],
					),
				),
			),
		);
	const href = column.href;
	return (
		<div
			className="clab-one"
			style={{ "--at": props.at + 1 } as React.CSSProperties}
			data-component="OneCall"
		>
			<p className="clab-from" data-component="CallFrom">
				<b>{column.node}</b>
				{column.isEdited ? (
					<span>
						edited · <code>{column.address}</code>
					</span>
				) : href ? (
					<button
						type="button"
						className="lab-link"
						title="Opens it in Runs, at this call"
						onClick={() => props.onLink(href)}
					>
						{column.address} ↗
					</button>
				) : (
					<code>{column.address}</code>
				)}
				{column.note && <span className="warn">{column.note}</span>}
			</p>
			<section
				className="clab-set"
				aria-label="settings"
				data-component="Settings"
			>
				<ParametersCard
					name="Settings"
					parameters={column.parameters}
					words={settingsWordsOf(column.request)}
				/>
			</section>
			<div className="clab-head clab-chead">
				<h2>Context</h2>
				<span className="grow" />
				<div className="clab-pick" data-component="RawContext">
					<button
						type="button"
						aria-pressed={rawContext}
						onClick={() => setRawContext(!rawContext)}
					>
						raw
					</button>
				</div>
			</div>
			<section
				className="clab-context"
				aria-label="the context"
				data-component="Context"
			>
				{rawContext && (
					<div className="rawctx">
						<JsonViewer value={column.request} path="" openDepth={1} uncut />
					</div>
				)}
				{/* kept while raw is read, so what was open is still open */}
				<div className="xc" data-component="ContextBlocks" hidden={rawContext}>
					<ContextBlocks
						blocks={column.blocks}
						folded
						opensLast
						whole
						copyFrom={(block) =>
							`${labPathOf(column.lab)}/copy?of=${column.of}&block=${encodeURIComponent(block)}`
						}
					/>
				</div>
			</section>
			<RunLine column={column} onRan={props.onRan}>
				{first !== undefined && !rawAnswers && (
					<div className="clab-pick">
						<button type="button" onClick={openAll}>
							open all
						</button>
						<button type="button" onClick={() => setOpen(undefined)}>
							fold
						</button>
					</div>
				)}
				<div className="clab-pick">
					<button
						type="button"
						aria-pressed={rawAnswers}
						onClick={() => setRawAnswers(!rawAnswers)}
					>
						raw
					</button>
				</div>
			</RunLine>
			<section
				className="clab-answers"
				aria-label="the answers"
				data-component="Answers"
			>
				<div className="clab-grid">
					{column.answers.map((answer) => (
						<AnswerCard
							key={answer.name}
							answer={answer}
							raw={rawAnswers}
							open={open}
							onToggle={toggle}
						/>
					))}
				</div>
			</section>
		</div>
	);
});
