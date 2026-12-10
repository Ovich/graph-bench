// The index's one purge control (prototype #1108 `purge-control`): "older than [1 day | 1 week | custom] + Purge",
// the same on every project row (that project) and once at the top (all projects). Each keeps its own cutoff; the
// purge itself waits for the confirm dialog's yes (`purge-confirm`).
import { useState } from "react";
import { cutoffOf, cutoffWords } from "./index-words";

export function PurgeControl(props: {
	label: string;
	busy: boolean;
	/** Asked with the chosen cutoff (`1d`, `1w`, `36h`) and its words; the caller confirms, then purges. */
	onPurge: (cutoff: string, words: string) => void;
}) {
	const [choice, setChoice] = useState<"1d" | "1w" | "custom">("1d");
	const [count, setCount] = useState(36);
	const [unit, setUnit] = useState<"h" | "d">("h");
	const cutoff = cutoffOf(choice, count, unit);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only stops the row's open-on-click under the control
		// biome-ignore lint/a11y/useKeyWithClickEvents: the same; the controls inside take the keys
		<span
			className="hubpurge"
			data-component="purge-control"
			onClick={(event) => event.stopPropagation()}
		>
			<span className="f">older than</span>
			<select
				aria-label="older than"
				value={choice}
				onChange={(event) =>
					setChoice(event.target.value as "1d" | "1w" | "custom")
				}
			>
				<option value="1d">1 day</option>
				<option value="1w">1 week</option>
				<option value="custom">custom</option>
			</select>
			{choice === "custom" && (
				<>
					<input
						className="hubn"
						type="number"
						min={1}
						aria-label="how many"
						value={count}
						onChange={(event) => setCount(Number(event.target.value))}
					/>
					<select
						aria-label="unit"
						value={unit}
						onChange={(event) => setUnit(event.target.value as "h" | "d")}
					>
						<option value="h">h</option>
						<option value="d">d</option>
					</select>
				</>
			)}
			<button
				type="button"
				className="btn"
				disabled={props.busy}
				onClick={() => props.onPurge(cutoff, cutoffWords(cutoff))}
			>
				{props.label}
			</button>
		</span>
	);
}
