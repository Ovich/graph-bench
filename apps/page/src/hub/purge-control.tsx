// The index's one purge control: older than a day, a week or a chosen age, in one project or all of them, chosen by the
// person: none is until they do. The purge itself waits for the confirm dialog's yes (`purge-confirm`).
import type { ProjectEntry } from "@graph-bench/contracts";
import { useState } from "react";
import { cutoffOf, cutoffWords, projectWords, sizeWords } from "./index-words";

const ALL = "*";

/** The end of a folder's path: what tells two projects of one name apart. */
const tailOf = (folder: string | null): string => {
	const parts = (folder ?? "").split(/[\\/]/).filter(Boolean);
	return parts.length > 3 ? `…/${parts.slice(-3).join("/")}` : parts.join("/");
};

export function PurgeControl(props: {
	projects: ProjectEntry[];
	busy: boolean;
	/** Asked with the chosen cutoff (`1d`, `1w`, `36h`) and its words; the caller confirms, then purges. */
	onPurge: (cutoff: string, words: string, entry?: ProjectEntry) => void;
}) {
	const [key, setKey] = useState("");
	const [choice, setChoice] = useState<"1d" | "1w" | "custom">("1d");
	const [count, setCount] = useState(36);
	const [unit, setUnit] = useState<"h" | "d">("h");
	const cutoff = cutoffOf(choice, count, unit);
	return (
		<span className="hubpurge" data-component="purge-control">
			<span>Clear recordings older than</span>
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
			<span>in</span>
			<select
				aria-label="project"
				value={key}
				onChange={(event) => setKey(event.target.value)}
			>
				<option value="" disabled>
					choose a project
				</option>
				<option value={ALL}>all {props.projects.length} projects</option>
				{props.projects.map((entry) => (
					<option key={entry.key} value={entry.key}>
						{projectWords(entry)}, {sizeWords(entry.bytes)},{" "}
						{tailOf(entry.folder)}
					</option>
				))}
			</select>
			<button
				type="button"
				className="btn"
				disabled={props.busy || key === ""}
				title={key === "" ? "choose the project first" : undefined}
				onClick={() =>
					props.onPurge(
						cutoff,
						cutoffWords(cutoff),
						props.projects.find((entry) => entry.key === key),
					)
				}
			>
				Clear…
			</button>
		</span>
	);
}
