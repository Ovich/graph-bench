// The rounds of a lab on a timeline (call-labs#D7, #D26, v17 `RoundsTimeline`, `RoundsCall`): the call once, as a quiet
// group header, then one row per round, newest first: time · a dot on the rail · variant · tries · cost, an ask tagged.
import type { LabDetail, LabRound } from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";
import { CallOfLab } from "./call-of-lab";

/** A round's key on the page, `<variant>#<round>`. */
export const roundKeyOf = (round: LabRound): string =>
	`${round.variant}#${round.round}`;

/** What a round's dot says: a baseline, sent, failed (every try), or still sending. */
type RoundLook = "baseline" | "sent" | "failed" | "sending";

function lookOf(round: LabRound, lab: LabDetail): RoundLook {
	if (round.tries.some((each) => each.status === "sending")) return "sending";
	if (round.tries.every((each) => each.status === "failed")) return "failed";
	return round.variant === lab.name && round.kind === "try"
		? "baseline"
		: "sent";
}

const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], {
		hour12: false,
		hour: "2-digit",
		minute: "2-digit",
	});

export function RoundsTimeline(props: {
	lab: LabDetail;
	opened?: LabRound;
	onOpen: (round: LabRound) => void;
	onOpenCall: (address: string) => void;
}) {
	const newestFirst = [...props.lab.rounds].reverse();
	return (
		<section className="rounds" aria-label="rounds">
			<div className="tlh">
				<span>Rounds</span>
				<span className="tlh-n">{props.lab.rounds.length}</span>
			</div>
			<div className="tl2" data-testid="rounds-timeline">
				<CallOfLab
					source={props.lab.source}
					onOpenCall={props.onOpenCall}
					className="tlg"
				/>
				{newestFirst.map((round) => {
					const look = lookOf(round, props.lab);
					const on =
						props.opened && roundKeyOf(props.opened) === roundKeyOf(round);
					return (
						<button
							type="button"
							key={roundKeyOf(round)}
							className={`tlr s-${look}${on ? " on" : ""}`}
							data-testid="round-row"
							data-round={roundKeyOf(round)}
							data-look={look}
							title={`v:${round.variant}${round.kind === "ask" ? " · ask" : ""}`}
							onClick={() => props.onOpen(round)}
						>
							<time>{timeOf(round.at)}</time>
							<i className="tld" />
							<span className="tln">
								{round.variant}
								{round.kind === "ask" && <span className="tlk">ask</span>}
								{(look === "failed" || look === "sending") && (
									<span className="tlw">{look}</span>
								)}
							</span>
							<span className="tlt">
								{round.tries.length}{" "}
								{round.tries.length === 1 ? "try" : "tries"}
							</span>
							<span className="tlc">{dollarsOf(round.cost)}</span>
						</button>
					);
				})}
			</div>
		</section>
	);
}
