// Before an experiment's first version nothing is compared: its cases as they come in, a line a conversation; where the
// original ran on one, its replays open its answers (runs-cases-waves#D8).
import type {
	ConversationThere,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import "./coming-cases.css";

/** `3 replays`; `2 of 3 replays` while they come in. */
const replaysWordsOf = ({ done, of }: { done: number; of: number }) =>
	`${done < of ? `${done} of ` : ""}${countOf(of, "replay")}`;

/** `no case yet`; `no case` once it ended with none. */
export const noCaseWordsOf = ({ phase }: Pick<OverviewExperiment, "phase">) =>
	phase === "ended" ? "no case" : "no case yet";

/** `gbench capture on, then play the app`: its commands apart, as the page writes a command to be copied. */
const withCommands = (next: string) =>
	next
		.split(/(gbench [^,]+)/)
		.map((part) =>
			part.startsWith("gbench ") ? <code key={part}>{part}</code> : part,
		);

export function ComingCases(props: {
	experiment: OverviewExperiment;
	/** The conversation whose replays are open. */
	shown?: string | undefined;
	/** Opens what the original answered there. */
	onAnswers: (conversation: ConversationThere) => void;
	/** The one open pressed again. */
	onShown: () => void;
}) {
	const { conversations = [], noCase } = props.experiment;
	const isTitled = conversations.some(({ title }) => title);
	return (
		<section
			className={`coming-cases${isTitled ? " titled" : ""}`}
			data-component="CasesIn"
		>
			<div className="cases-h">
				<h3>Cases</h3>
				<span className="xp-faint">
					{conversations.length
						? countOf(conversations.length, "case")
						: noCaseWordsOf(props.experiment)}
				</span>
			</div>
			{noCase && (
				<p className="no-case">
					{noCase.why}
					<br />
					next: {withCommands(noCase.next)}
				</p>
			)}
			{conversations.map((conversation) => {
				const { id, title, said, runs, replays } = conversation;
				return (
					<div
						className={`coming-case${id === props.shown ? " on" : ""}`}
						key={id}
						data-testid="coming-case"
					>
						{isTitled && (
							<span className="title" title={title}>
								{title}
							</span>
						)}
						<span className="said" title={said}>
							“{said}”
						</span>
						<span className="runs">{countOf(runs, "run")}</span>
						{replays && replays.done > 0 && (
							<button
								type="button"
								className="xp-link"
								aria-pressed={id === props.shown}
								data-line={id}
								title="Open what the original answered"
								onClick={() =>
									id === props.shown
										? props.onShown()
										: props.onAnswers(conversation)
								}
							>
								{replaysWordsOf(replays)}
							</button>
						)}
					</div>
				);
			})}
		</section>
	);
}
