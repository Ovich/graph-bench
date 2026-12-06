// The experiment's rounds (experiments#D16, #D24; v17 `RoundsTimeline`): one quiet header per call they ran on,
// `<graph> · <run> · <node> <call> ↗` (D35 (7)), then its rounds newest first, each dot by verdict.
import {
	callNumberOf,
	type ExperimentCallRounds,
	type ExperimentRound,
	matchWordsOf,
} from "@graph-bench/contracts";
import { Fragment } from "react";
import { DenseDollars } from "../lib/dense-dollars";
import { localTimeOf } from "../lib/local-time";
import { differsWordsOf, dotWordsOf } from "./experiment-words";

/** A round's key on the page, `<variant>#<round>`, as the labs' timeline keys it. */
export const experimentRoundKeyOf = (
	round: Pick<ExperimentRound, "variant" | "round">,
): string => `${round.variant}#${round.round}`;

const timeOf = (iso: string) => localTimeOf(iso, "minutes");

function CallHeader(props: {
	group: ExperimentCallRounds;
	onOpenCall: (address: string) => void;
}) {
	const { group } = props;
	if (!group.call)
		return (
			<span className="tlg" data-testid="experiment-call">
				lab {group.lab}, written by hand
			</span>
		);
	const address = group.call;
	return (
		<button
			type="button"
			className="tlg"
			title="open this call in its graph's Calls"
			data-testid="experiment-call"
			onClick={() => props.onOpenCall(address)}
		>
			<span className="lcp">
				{group.graphId} · {group.run} · {group.node}
			</span>{" "}
			{group.n !== undefined && (
				<span className="lcid">{callNumberOf(group.n)}</span>
			)}{" "}
			<span className="lcgo">↗</span>
			{group.match?.verdict === "differs" && (
				<span className="tlw differs" title={matchWordsOf(group.match)}>
					{differsWordsOf(group.match.byTokens)}
				</span>
			)}
		</button>
	);
}

export function ExperimentRounds(props: {
	calls: ExperimentCallRounds[];
	opened?: ExperimentRound;
	onOpen: (round: ExperimentRound) => void;
	onOpenCall: (address: string) => void;
}) {
	const count = props.calls.reduce(
		(sum, group) => sum + group.rounds.length,
		0,
	);
	const openedKey = props.opened && experimentRoundKeyOf(props.opened);
	return (
		<section
			className="rounds"
			aria-label="rounds"
			data-component="experiment-steps"
		>
			<div className="tlh">
				<span>Rounds</span>
				<span className="tlh-n">{count}</span>
			</div>
			<div className="tl2" data-testid="rounds-timeline">
				{[...props.calls].reverse().map((group) => (
					<Fragment key={group.lab}>
						<CallHeader group={group} onOpenCall={props.onOpenCall} />
						{[...group.rounds].reverse().map((round) => {
							const key = experimentRoundKeyOf(round);
							const word = dotWordsOf(round.dot);
							return (
								<button
									type="button"
									key={key}
									className={`tlr s-${round.dot}${key === openedKey ? " on" : ""}`}
									data-testid="round-row"
									data-round={key}
									data-dot={round.dot}
									title={`v:${round.variant}${round.kind === "ask" ? " · ask" : ""}`}
									onClick={() => props.onOpen(round)}
								>
									<time>{timeOf(round.at)}</time>
									<i className="tld" />
									<span className="tln">
										{round.kind === "ask" && <span className="tlk">ask</span>}
										{round.variant}
										{word && <span className="tlw">{word}</span>}
									</span>
									<span className="tlt">
										{round.tryCount} {round.tryCount === 1 ? "try" : "tries"}
									</span>
									<span className="tlc">
										<DenseDollars dollars={round.cost} />
									</span>
								</button>
							);
						})}
					</Fragment>
				))}
			</div>
		</section>
	);
}
