// The rounds of a lab on a timeline (call-labs#D7, #D26, v17 `RoundsTimeline`, `RoundsCall`): the call once, as a quiet
// group header, then one row per round, newest first: time · a dot on the rail · variant · tries · cost, an ask tagged.
import type { LabDetail, LabRound } from "@graph-bench/contracts";
import { useEffect, useRef } from "react";
import { DenseDollars } from "../lib/dense-dollars";
import { localTimeOf } from "../lib/local-time";
import { isPageKey } from "../lib/page-key";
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

const timeOf = (iso: string) => localTimeOf(iso, "minutes");

/** `j` opens the next round down the timeline, `k` the one above (v17's `j/k rows`, as the Calls tool's rows). */
function useRoundKeys(
	rows: LabRound[],
	opened: LabRound | undefined,
	onOpen: (round: LabRound) => void,
) {
	const latest = useRef({ rows, opened, onOpen });
	latest.current = { rows, opened, onOpen };
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!isPageKey(event)) return;
			const step = ROUND_STEPS[event.key];
			if (step === undefined) return;
			const { rows: shown, opened: at, onOpen: open } = latest.current;
			if (shown.length === 0) return;
			const index = at
				? shown.findIndex((round) => roundKeyOf(round) === roundKeyOf(at))
				: -1;
			const next = shown[Math.min(Math.max(index + step, 0), shown.length - 1)];
			event.preventDefault();
			if (next) open(next);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

const ROUND_STEPS: Record<string, number> = { j: 1, k: -1 };

export function RoundsTimeline(props: {
	lab: LabDetail;
	opened?: LabRound;
	onOpen: (round: LabRound) => void;
	onOpenCall: (address: string) => void;
}) {
	const newestFirst = [...props.lab.rounds].reverse();
	useRoundKeys(newestFirst, props.opened, props.onOpen);
	return (
		<section className="rounds" aria-label="rounds" data-component="lab-rounds">
			<div className="tlh">
				<span>Rounds</span>
				<span className="tlh-n">{props.lab.rounds.length}</span>
				<span className="grow" />
				<span className="tlh-n" data-testid="rounds-hint">
					j/k to move
				</span>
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
							<span className="tlc">
								<DenseDollars dollars={round.cost} />
							</span>
						</button>
					);
				})}
			</div>
		</section>
	);
}
