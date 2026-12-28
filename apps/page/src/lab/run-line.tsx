// Run (prototype `RunLine`): 1 to 50 times, its price said before, from what this column's answers cost; refused in the
// bench's words, where the price stands.
import type { LabColumn, LabRunAnswer } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { labPathOf } from "./use-lab";

const MOST = 50;
/** The count a field holds: a whole number from 1 to ${MOST}, else none. */
const countOf = (typed: string): number | undefined => {
	const count = Number(typed);
	return Number.isInteger(count) && count >= 1 && count <= MOST
		? count
		: undefined;
};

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
	/** The field as typed, empty or out of bounds too: never made into another number. */
	const [typed, setTyped] = useState("3");
	const [lastCount, setLastCount] = useState(3);
	const n = countOf(typed);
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
		if (n === undefined) return;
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
				value={typed}
				aria-label="how many times"
				onChange={(event) => {
					setRefused(undefined);
					setTyped(event.target.value);
					setLastCount((was) => countOf(event.target.value) ?? was);
				}}
				onBlur={() => {
					if (typed === "") setTyped(String(lastCount));
				}}
			/>
			<button
				type="button"
				className="go"
				disabled={isRunning || n === undefined || column.stop !== undefined}
				onClick={run}
			>
				{isRunning
					? "Running…"
					: n === undefined
						? "Run"
						: `Run ${n === 1 ? "once" : `${n} times`}`}
			</button>
			{isRunning ? null : stop ? (
				<span className="no" role="status" title={stop}>
					{stop}
				</span>
			) : (
				column.costEach !== undefined &&
				n !== undefined && (
					<span className="f">about {dollarsOf(column.costEach * n)}</span>
				)
			)}
			<span className="grow" />
			{props.children}
		</div>
	);
}
