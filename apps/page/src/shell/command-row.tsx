// A command the agent typed, and under it, once pressed, all it was answered.
import { type AgentCommandOutput, EXIT } from "@graph-bench/contracts";
import { useId, useState } from "react";
import { type PageAddress, placeOf } from "../attention";
import { useReadJson } from "../lib/use-read-json";
import { commandWords, type ShownCommand } from "./command-rows";
import "./command-row.css";

export const aboutTokens = (tokens: number) =>
	`≈ ${tokens.toLocaleString("en-US")}`;

/** What went wrong, in a word; nothing where it answered. */
function wentOf({ kept }: ShownCommand): string {
	if (kept?.exit === EXIT.refused) return "refused";
	return kept?.exit === EXIT.failed || kept?.exit === EXIT.serverUnreachable
		? "failed"
		: "";
}

export function CommandRow(props: {
	of: ShownCommand;
	time: string;
	isLast: boolean;
	onGo: (place: PageAddress) => void;
}) {
	const { of } = props;
	const [isOpen, setOpen] = useState(false);
	const answerId = useId();
	const went = wentOf(of);
	const by = of.kept?.by;
	return (
		<div className={isOpen ? "cmd on" : "cmd"} data-testid="command">
			<button
				type="button"
				className={`cl verb${of.act ? " act" : ""}${props.isLast ? " last" : ""}`}
				data-act={of.act}
				aria-expanded={isOpen}
				aria-controls={answerId}
				onClick={() => setOpen((was) => !was)}
			>
				<span className="p">{props.time}</span>
				<span className={by === "panel" ? "ag panel" : "ag"}>
					{by ?? "agent"}
				</span>
				<span className="line">{commandWords(of)}</span>
				<span className="eff">
					{went && <i className="cmd-bad">{went}</i>}
					{of.kept && (
						<span
							className="cmd-size"
							title={`about how many tokens this answer put in the ${by ?? "agent"}'s context`}
						>
							{aboutTokens(of.kept.tokens)}
						</span>
					)}
				</span>
			</button>
			{isOpen && (
				<div className="cmd-answer" id={answerId} data-testid="command-answer">
					<Answer {...props} />
				</div>
			)}
		</div>
	);
}

function Answer({
	of,
	onGo,
}: {
	of: ShownCommand;
	onGo: (place: PageAddress) => void;
}) {
	const reading = useReadJson<AgentCommandOutput>(
		of.kept && `/api/commands/${of.kept.id}`,
		0,
	);
	const [copied, setCopied] = useState("copy");
	const there = placeOf(of);
	const text = of.kept
		? reading && ("value" in reading ? reading.value.output : reading.problem)
		: `${of.said}\n(from before answers were kept: this line alone)`;
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(`$ ${of.command}\n${text}`);
			setCopied("copied");
		} catch {
			setCopied("the browser refused the clipboard");
		}
	};
	return (
		<>
			<div className="cmd-tools">
				{there && (
					<button
						type="button"
						className="cmd-tool"
						onClick={() => onGo(there)}
					>
						open{" "}
						{of.lab === undefined
							? [of.graphId, of.run].filter(Boolean).join("/")
							: `lab ${of.lab}`}
					</button>
				)}
				<button type="button" className="cmd-tool" onClick={copy}>
					{copied}
				</button>
			</div>
			<pre>{text}</pre>
		</>
	);
}
