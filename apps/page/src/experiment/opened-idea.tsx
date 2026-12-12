// One idea opened (ideas-and-judge#1265): its words, the verdict that covers it in full, the peers folded under it, its
// cases to switch between, and the picked case's context and replies in the lab's own round panel.
import type {
	ExperimentDetail,
	ExperimentIdea,
	IdeaCase,
	LabDetail,
	LabRound,
	RoundGrades,
} from "@graph-bench/contracts";
import { RoundPanel, useLabDetail } from "../lab";
import { countOf, dollarsOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { differsWordsOf, PROPOSAL_WORDS } from "./experiment-words";
import {
	IdeaMark,
	ideaTitleOf,
	isBaselineIdea,
	JudgedMark,
} from "./idea-parts";

export function OpenedIdea(props: {
	experiment: ExperimentDetail;
	idea: ExperimentIdea;
	opened: IdeaCase;
	liveSeq: number;
	onCase: (opened: IdeaCase) => void;
	onOpenCall: (address: string) => void;
	find: string;
}) {
	const { experiment, idea, opened } = props;
	const reading = useLabDetail(opened.lab, props.liveSeq);
	const lab = reading && "value" in reading ? reading.value : undefined;
	const sent = lab && sentOf(lab, opened);
	if (!lab || !sent)
		return <div className="f labs-reading">reading the replies…</div>;
	return (
		<RoundPanel
			lab={lab}
			round={sent}
			liveSeq={props.liveSeq}
			onOpenCall={props.onOpenCall}
			find={props.find}
			decision={
				<div data-testid="opened-idea">
					<h3 className="xidea" data-component="experiment-idea">
						{ideaTitleOf(idea)}
					</h3>
					<Decision experiment={experiment} idea={idea} />
					<Peers experiment={experiment} idea={idea} />
					<Cases
						experiment={experiment}
						idea={idea}
						opened={opened}
						onCase={props.onCase}
					/>
					<Asked lab={lab} opened={opened} />
				</div>
			}
		/>
	);
}

/** The case's tries under this experiment as one round, for the panel; a case only asked about shows the tries it had. */
function sentOf(lab: LabDetail, opened: IdeaCase): LabRound | undefined {
	const under = new Set(
		opened.rounds
			.filter((round) => round.kind === "try")
			.map((round) => round.round),
	);
	const rounds = lab.rounds.filter(
		(round) =>
			round.variant === opened.variant &&
			round.kind === "try" &&
			(under.size === 0 || under.has(round.round)),
	);
	const newest = rounds.at(-1);
	return newest && { ...newest, tries: rounds.flatMap((each) => each.tries) };
}

const ASIDES = {
	ask: "the agent cannot go on without you",
	proposal: "your word decides, in the chat with the agent",
	confirm: "kept once you say yes; the agents go on meanwhile",
};

function Decision(props: {
	experiment: ExperimentDetail;
	idea: ExperimentIdea;
}) {
	const { idea } = props;
	const waits = idea.standing === "your call";
	const decidedTogether =
		idea.words && props.experiment.mandate.involve.mode === "together";
	const quote = idea.words && (
		<>
			“{idea.words.words}”
			<span className="xdby">you, {localTimeOf(idea.words.at, "minutes")}</span>
		</>
	);
	const then = idea.nextMove && ` Then: ${idea.nextMove}.`;
	const proposed =
		idea.proposed && `${waits ? "The agent proposes" : "The agent proposed"} `;
	const found = (
		<>
			{proposed && (
				<>
					{proposed}
					<b>{PROPOSAL_WORDS[idea.proposed ?? "next"]}</b>:{" "}
				</>
			)}
			{idea.found ?? (isBaselineIdea(idea) ? "Sent as it is." : idea.status)}
			{then}
		</>
	);
	const aside = waits
		? ASIDES[idea.proposed ? "proposal" : "ask"]
		: idea.standing === "to confirm"
			? ASIDES.confirm
			: idea.found && idea.status;
	return (
		<p
			className="xdec"
			data-testid="idea-decision"
			data-component="experiment-decision"
		>
			{idea.standing && <IdeaMark idea={idea} />}
			{decidedTogether ? quote : found}
			{!decidedTogether && <JudgedMark idea={idea} />}
			{aside && <span className="xdby">{aside}</span>}
			{idea.words && (
				<span className="xunder">
					{decidedTogether ? found : quote}
					{decidedTogether && <JudgedMark idea={idea} />}
				</span>
			)}
		</p>
	);
}

/** The mandate's peers and what each found, as notes: only the verdict above carries a mark. */
function Peers(props: { experiment: ExperimentDetail; idea: ExperimentIdea }) {
	const { peers } = props.experiment.mandate;
	if (peers.length === 0) return null;
	const cases = new Set(props.idea.cases.map((each) => each.variant));
	const findings = peers.map((peer) => ({
		name: peer.name,
		found: props.experiment.verdicts.filter(
			(verdict) =>
				verdict.by !== "agent" &&
				verdict.by.peer === peer.name &&
				cases.has(verdict.variant),
		),
	}));
	const filed = findings.filter((peer) => peer.found.length > 0).length;
	return (
		<details
			className="xpcard"
			data-testid="idea-peers"
			data-component="experiment-peers"
		>
			<summary>
				<b>Peers</b>
				<span className="f">
					{filed < peers.length
						? `${filed} of ${peers.length} have read it`
						: countOf(filed, "finding")}
				</span>
			</summary>
			{findings.map((peer) => (
				<div className="peer" key={peer.name}>
					<b>{peer.name}</b>
					<span className="pw">
						{peer.found.map((verdict) => verdict.what).join(" · ") ||
							"still reading"}
					</span>
				</div>
			))}
		</details>
	);
}

/** A case's grades by grader, its checks side by side: `dates 9/10 · length 2/10`. */
function countsOf(opened: IdeaCase): { by: string; counts: string }[] {
	const grades = opened.rounds.flatMap((round) => round.grades ?? []);
	const sum = (held: RoundGrades[], of: "pass" | "graded" | "regraded") =>
		held.reduce((total, each) => total + (each[of] ?? 0), 0);
	return [...Map.groupBy(grades, (grade) => grade.by)].map(
		([by, ofGrader]) => ({
			by,
			counts: [...Map.groupBy(ofGrader, (grade) => grade.check ?? "")]
				.map(([check, held]) => {
					const again = sum(held, "regraded");
					return `${check ? `${check} ` : ""}${sum(held, "pass")}/${sum(held, "graded")}${again ? ` (${again} judged again)` : ""}`;
				})
				.join(" · "),
		}),
	);
}

function Cases(props: {
	experiment: ExperimentDetail;
	idea: ExperimentIdea;
	opened: IdeaCase;
	onCase: (opened: IdeaCase) => void;
}) {
	const { opened } = props;
	const call = props.experiment.calls.find((each) => each.lab === opened.lab);
	const sent = opened.rounds.filter((round) => round.kind === "try");
	const facts = [
		call?.n === undefined
			? undefined
			: `${String(call.n).padStart(4, "0")} ${call.node}`,
		countOf(
			sent.reduce((total, round) => total + round.tryCount, 0),
			"try",
			"tries",
		),
		dollarsOf(
			opened.rounds.reduce((total, round) => total + (round.cost ?? 0), 0),
		),
		opened.match?.verdict === "differs"
			? differsWordsOf(opened.match.byTokens)
			: undefined,
	].filter(Boolean);
	return (
		<div
			className="xcases"
			data-testid="idea-cases"
			data-component="experiment-cases"
		>
			{props.idea.cases.length > 1 && (
				<span className="seg">
					{props.idea.cases.map((each) => (
						<button
							type="button"
							key={each.variant}
							className={each === opened ? "on" : ""}
							aria-pressed={each === opened}
							onClick={() => props.onCase(each)}
						>
							{each.variant}
						</button>
					))}
				</span>
			)}
			<span className="xfacts">{facts.join(" · ")}</span>
			{countsOf(opened).map((each) => (
				<span
					className="xfacts"
					key={each.by}
					data-testid="check-counts"
					data-component="experiment-check-counts"
				>
					{each.counts} <span className="f">by {each.by}</span>
				</span>
			))}
		</div>
	);
}

/** What the agent asked the case's tries, and their answers. */
function Asked(props: { lab: LabDetail; opened: IdeaCase }) {
	const asks = props.lab.rounds
		.filter(
			(round) => round.kind === "ask" && round.variant === props.opened.variant,
		)
		.flatMap((round) => round.tries);
	if (asks.length === 0) return null;
	return (
		<details
			className="xpcard"
			data-testid="idea-asked"
			data-component="experiment-asked"
		>
			<summary>
				<b>Asked</b>
				<span className="f">{countOf(asks.length, "question")}</span>
			</summary>
			{asks.map((ask) => (
				<div className="xask" key={ask.address}>
					<b>{ask.question}</b> <span className="f">try {ask.n}</span>
					<div>
						{ask.status === "sending" ? "asking…" : (ask.reply ?? ask.error)}
					</div>
				</div>
			))}
		</details>
	);
}
