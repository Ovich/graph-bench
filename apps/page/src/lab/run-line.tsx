// Run (prototype `RunLine`): 1 to 50 times, its price said before, from what this column's answers cost; refused in the
// bench's words, where the price stands.
import type { LabColumn, LabRunAnswer } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { labPathOf } from "./use-lab";

const MOST = 50;
/** How long the button stays off for samples that never show up in a read. */
const SHOWN_WITHIN_MS = 10_000;

/** The samples asked of the bench; why not, in its words. */
async function askToRun(
	column: LabColumn,
	n: number,
): Promise<string | undefined> {
	try {
		const response = await fetch(`${labPathOf(column.lab)}/run`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ of: column.of, n }),
		});
		const text = await response.text();
		try {
			const said = JSON.parse(text) as LabRunAnswer;
			if ("stop" in said) return said.stop;
		} catch {
			// not JSON: said as it came
		}
		return response.ok ? undefined : `${response.status} ${text}`;
	} catch {
		return "no answer from the bench";
	}
}

export function RunLine(props: {
	column: LabColumn;
	onRan: () => void;
	/** The line's right end. */
	children: ReactNode;
}) {
	const { column } = props;
	const [n, setN] = useState(3);
	const [refused, setRefused] = useState<string>();
	/** Pressed, and not shown by a read yet: the answers there were then. */
	const [pressed, setPressed] = useState<number>();
	const isSending = column.answers.some((each) => each.status === "sending");
	const isShown = pressed !== undefined && column.answers.length > pressed;
	const isRunning = isSending || (pressed !== undefined && !isShown);
	useEffect(() => {
		if (pressed === undefined) return;
		const timer = setTimeout(
			() => setPressed(undefined),
			isShown ? 0 : SHOWN_WITHIN_MS,
		);
		return () => clearTimeout(timer);
	}, [pressed, isShown]);
	const stop = column.stop ?? refused;
	const run = async () => {
		setRefused(undefined);
		setPressed(column.answers.length);
		const why = await askToRun(column, n);
		if (why !== undefined) {
			setRefused(why);
			setPressed(undefined);
		}
		props.onRan();
	};
	return (
		<div className="clab-head clab-run" data-component="RunLine">
			<h2>Answers</h2>
			<input
				type="number"
				min={1}
				max={MOST}
				value={n}
				aria-label="how many times"
				onChange={(event) => {
					setRefused(undefined);
					setN(
						Math.max(
							1,
							Math.min(MOST, Math.floor(Number(event.target.value)) || 1),
						),
					);
				}}
			/>
			<button
				type="button"
				className="go"
				disabled={isRunning || column.stop !== undefined}
				onClick={run}
			>
				{isRunning ? "Running…" : `Run ${n === 1 ? "once" : `${n} times`}`}
			</button>
			{stop ? (
				<span className="no" role="status">
					{stop}
				</span>
			) : (
				column.costEach !== undefined && (
					<span className="f">about {dollarsOf(column.costEach * n)}</span>
				)
			)}
			<span className="grow" />
			{props.children}
		</div>
	);
}
