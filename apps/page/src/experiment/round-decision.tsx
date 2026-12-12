// A round's part of the experiment (experiments#D16, #D20, #D24; v17 `Decision`, `Peers`): the decision in one
// sentence and who took it, the person's words that followed it, and the peers' verdicts, a disagreement said.
import {
	type ExperimentDetail,
	type ExperimentRound,
	type ExperimentVerdict,
	matchWordsOf,
	type PersonWords,
	type VerdictKind,
} from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { decisionWordsOf } from "./experiment-words";

const timeOf = (iso: string) => localTimeOf(iso);

/** The verdict waiting for the person on this round's variant, if any. */
const waitingKeepOf = (
	experiment: ExperimentDetail,
	round: ExperimentRound,
): ExperimentVerdict | undefined =>
	experiment.verdicts.find(
		(verdict) =>
			verdict.variant === round.variant &&
			verdict.by === "agent" &&
			verdict.state === "waiting",
	);

function Decision(props: {
	experiment: ExperimentDetail;
	round: ExperimentRound;
}) {
	const { round } = props;
	const waiting = waitingKeepOf(props.experiment, round);
	if (round.decision) {
		const words = decisionWordsOf(round.decision);
		return (
			<p
				className="xdec"
				data-testid="round-decision"
				data-component="experiment-decision"
			>
				<b>{words.lead}:</b> {round.decision.what}
				<span className="xdby" data-testid="round-decided-by">
					{words.by}
				</span>
			</p>
		);
	}
	if (waiting)
		return (
			<p
				className="xdec"
				data-testid="round-decision"
				data-component="experiment-decision"
			>
				<b>Waiting for you:</b>{" "}
				{waiting.kind === "ask" ? "" : `${waiting.kind}, `}
				{waiting.what}
				<span className="xdby">
					{waiting.kind === "keep"
						? "the agent asks for your yes"
						: "the agent waits for your answer"}
				</span>
			</p>
		);
	if (round.dot === "baseline")
		return (
			<p
				className="xdec"
				data-testid="round-decision"
				data-component="experiment-decision"
			>
				<b>Baseline:</b> the recorded call, sent as it is.
			</p>
		);
	const match = props.experiment.calls.find(
		(group) => group.lab === round.lab,
	)?.match;
	// call-labs#D14: a failed call's round compares with nothing, as the CLI's verdict says
	if (match?.verdict === "nothing to compare")
		return (
			<p
				className="xdec"
				data-testid="round-decision"
				data-component="experiment-decision"
			>
				{matchWordsOf(match)}
				<span className="xdby">no decision yet</span>
			</p>
		);
	return (
		<p
			className="xdec"
			data-testid="round-decision"
			data-component="experiment-decision"
		>
			No decision yet.
			<span className="xdby">the agent is reading the tries</span>
		</p>
	);
}

/** The person's words recorded after this round (an answer shows on the round it followed). */
function RoundWords(props: { words: PersonWords[] }) {
	if (props.words.length === 0) return null;
	return (
		<div className="xwords" data-testid="round-person-words">
			{props.words.map((each) => (
				<blockquote key={`${each.on}${each.at}`} className="xquote">
					{each.asked && <div className="f">asked: {each.asked}</div>}“
					{each.words}”
					<span className="xdby">
						you, {timeOf(each.at)}
						{each.on === "verdict" ? " · your yes to the keep" : ""}
					</span>
				</blockquote>
			))}
		</div>
	);
}

const PEER_TAG: Record<VerdictKind, string> = {
	keep: "read",
	drop: "err",
	next: "",
	ask: "",
};

/** What one side of a disagreement does, for one peer and for several. */
const SIDE_VERBS: Record<VerdictKind, [string, string]> = {
	keep: ["keeps", "keep"],
	drop: ["drops", "drop"],
	next: ["asks for a next round", "ask for a next round"],
	ask: ["asks", "ask"],
};

/** The parties of a disagreement, named: "editor keeps, reviewer drops" (experience-fixes#D16, v2-X11). */
function disagreementWordsOf(
	filed: ExperimentVerdict[],
	nameOf: (verdict: ExperimentVerdict) => string,
): string {
	const sides = (["keep", "drop", "next"] as const)
		.map((kind) => {
			const names = filed
				.filter((verdict) => verdict.kind === kind)
				.map(nameOf);
			if (names.length === 0) return "";
			const [one, many] = SIDE_VERBS[kind];
			return `${names.join(" and ")} ${names.length === 1 ? one : many}`;
		})
		.filter(Boolean);
	return sides.join(", ");
}

function Peers(props: {
	experiment: ExperimentDetail;
	round: ExperimentRound;
}) {
	const named = props.experiment.mandate.peers;
	if (named.length === 0) return null;
	const filed = props.round.peers;
	const keeps = filed.filter((verdict) => verdict.kind === "keep").length;
	const peerNameOf = (verdict: ExperimentVerdict) =>
		verdict.by === "agent" ? "agent" : verdict.by.peer;
	return (
		<details
			className="xpcard"
			data-testid="round-peers"
			data-component="experiment-peers"
		>
			<summary>
				<b>Peers</b>
				<span className="mu">
					{filed.length
						? `${keeps} of ${named.length} keep${props.round.disagreement ? ` · ${disagreementWordsOf(filed, peerNameOf)}` : ""}`
						: "not filed yet"}
				</span>
			</summary>
			{filed.map((verdict) => (
				<div className="peer" key={peerNameOf(verdict)}>
					<b>{peerNameOf(verdict)}</b>
					<span className={`tg ${PEER_TAG[verdict.kind]}`}>{verdict.kind}</span>
					<span className="pw">{verdict.what}</span>
				</div>
			))}
			{named
				.filter((peer) => !filed.some((v) => peerNameOf(v) === peer.name))
				.map((peer) => (
					<div className="peer out" key={peer.name}>
						<b>{peer.name}</b>
						<span className="f">not filed yet</span>
					</div>
				))}
		</details>
	);
}

export function RoundDecision(props: {
	experiment: ExperimentDetail;
	round: ExperimentRound;
}) {
	const words = props.experiment.personWords.filter(
		(each) =>
			each.variant === props.round.variant &&
			(each.on === "verdict" || each.round === props.round.round),
	);
	return (
		<div className="xround" data-testid="experiment-round">
			<Decision experiment={props.experiment} round={props.round} />
			<RoundWords words={words} />
			<Peers experiment={props.experiment} round={props.round} />
		</div>
	);
}
