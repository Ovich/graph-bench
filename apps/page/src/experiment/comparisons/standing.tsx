// Where the experiment stands, in one strip: the version to beat and what new answers said of it, and what waits for the
// calibration, each in two lines and as high with the side open as without.
import type {
	ExperimentComparisons,
	KeepConfirmation,
	VersionDecision,
	VersionKey,
} from "@graph-bench/contracts";
import {
	DECISION_WORDS,
	keepWords,
	NO_OTHER_JUDGE,
	recordedWords,
} from "@graph-bench/contracts";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { copyText } from "../../lib/json-viewer";
import { Waits } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import { Delta, VerdictWord } from "./comparison-words";
import {
	isKeptUncertain,
	nameOf,
	ORIGINAL,
	waitingOf,
	withNoOtherJudge,
} from "./comparisons-reading";
import { RubricChanges, useOpenRubric } from "./rubric-line";
import { SAYS } from "./says";
import { numberOf, VersionNumber } from "./version-name";

export function Standing(props: {
	held: ExperimentComparisons;
	/** `exp:1`, said in what is copied for the chat. */
	experiment: string;
	onVersion: (key: VersionKey) => void;
	onComparison: (n: number) => void;
	onCalibrate: (n: number) => void;
}) {
	const { held } = props;
	const openRubric = useOpenRubric();
	const { reference } = held;
	const [waiting, ...others] = waitingOf(held);
	const unjudged = withNoOtherJudge(held);
	const kept = held.decisions.findLast(
		(decision) =>
			decision.kind === "keep" &&
			!decision.waits &&
			decision.version === reference.version,
	);
	// the original as baseline, nothing kept nor waiting: the box would hold its own name only
	const saysNothing =
		reference.version === ORIGINAL && !unjudged.count && !reference.at;
	if (saysNothing && !waiting && !held.rubricProposed) return null;
	return (
		<div className="cp-strip">
			{!saysNothing && (
				<section data-testid="baseline">
					<h3>
						<Explained says={SAYS.baseline}>baseline</Explained>
					</h3>
					{reference.version !== ORIGINAL && (
						<VersionNumber held={held} of={reference.version} named />
					)}
					<p>
						{reference.version !== ORIGINAL && kept && (
							<Confirmed held={held} decision={kept} />
						)}
						{unjudged.count > 0 && (
							<span data-testid="no-other-judge">
								<b>
									{unjudged.count} of {countOf(unjudged.of, "version")}
								</b>
								:{" "}
								<Explained says={SAYS.noJudge}>
									{recordedWords(NO_OTHER_JUDGE)}
								</Explained>
							</span>
						)}
						{reference.at && (
							<span className="quiet">
								{reference.by === "keep" ? keptBy(kept) : "named by agent"}
								{kept && isKeptUncertain(held, kept) && ", inconclusive"}{" "}
								<Moment at={reference.at} what="since" />
							</span>
						)}
					</p>
				</section>
			)}
			{waiting && (
				<Waiting {...props} waiting={waiting} others={others.length} />
			)}
			{held.rubricProposed && (
				<section className="waits" data-testid="rubric-waits">
					<h3>human decision</h3>
					<button type="button" onClick={() => openRubric("proposed")}>
						Change the rubric?
					</button>
					<p>
						<RubricChanges rubric={held.rubricProposed} />
						<span className="quiet">
							say yes or no to your agent in the chat
						</span>
					</p>
				</section>
			)}
		</div>
	);
}

/** As its line in the list has it; while a human judges what it rests on, the bench leaves the decision out. */
export const keptBy = (kept: VersionDecision | undefined) =>
	!kept ? "kept" : kept.humanWords ? "kept by human" : "kept by agent";

const TIMES = ["", "", "second", "third", "fourth", "fifth"];
/** What fresh samples said of a kept version, short; the whole sentence on its tip. */
function shortOf({ state, by, open, older }: KeepConfirmation): string {
	switch (state) {
		case "waiting":
			if (older)
				return `unconfirmed under rubric ${older.now} · ${older.found === "better" ? "confirmed" : older.found === "worse" ? "failed confirmation" : "inconclusive"} under rubric ${older.rubric}`;
			return open ? "unconfirmed, being judged" : "unconfirmed";
		case "confirmed":
			return by.length > 1
				? `confirmed, but only the ${TIMES[by.length] ?? `${by.length}th`} time`
				: "confirmed";
		case "not settled":
			return "unconfirmed, inconclusive";
		case "worse":
			return "failed confirmation: human needed";
		case "overruled":
			return "failed confirmation, and kept";
		case "unchecked":
			return "unconfirmed: no criterion for a judge";
	}
}

export function Confirmed(props: {
	held: ExperimentComparisons;
	decision: VersionDecision;
}) {
	const { held, decision } = props;
	const { confirmation, basis, version } = decision;
	if (!confirmation) return null;
	const rubric =
		basis.on === "comparison"
			? held.comparisons.find((each) => each.n === basis.n)?.rubric
			: undefined;
	const inForce = held.rubrics.at(-1)?.n ?? 0;
	return (
		<span data-testid="confirmed">
			<Explained
				says={keepWords(numberOf(held, version), confirmation)}
				onPress={() => {
					// the comparison that said it
					const n = confirmation.by.at(-1)?.n ?? confirmation.older?.n;
					if (n !== undefined)
						location.hash = encodeURIComponent(`compare:${n}`);
				}}
			>
				{shortOf(confirmation)}
			</Explained>
			{/* another rubric holds now: it was kept by what the older one asked */}
			{!confirmation.older && rubric !== undefined && rubric < inForce && (
				<small> under rubric {rubric}</small>
			)}
		</span>
	);
}

function Waiting(props: {
	held: ExperimentComparisons;
	experiment: string;
	waiting: VersionDecision;
	others: number;
	onVersion: (key: VersionKey) => void;
	onComparison: (n: number) => void;
	onCalibrate: (n: number) => void;
}) {
	const { held, waiting, others } = props;
	const compared = held.comparisons.find(
		(each) => each.n === waiting.comparison,
	);
	const open = () =>
		compared
			? props.onComparison(compared.n)
			: props.onVersion(waiting.version);
	const said = `${props.experiment}: ${DECISION_WORDS[waiting.kind]} ${numberOf(held, waiting.version)}${compared ? ` (compare:${compared.n})` : ""}`;
	return (
		// the card is one target, its comparison; the Keep button in it is the keyboard's way there
		// biome-ignore lint/a11y/noStaticElementInteractions: the button inside takes the keys.
		// biome-ignore lint/a11y/useKeyWithClickEvents: the button inside takes the keys.
		<section className="waits" data-testid="human-decision" onClick={open}>
			<h3>
				<Waits /> human decision
				{others > 0 && `, and ${others} more`}
			</h3>
			<button type="button" onClick={open}>
				{{ keep: "Keep", drop: "Drop", "go on": "Continue" }[waiting.kind]}
			</button>{" "}
			<span className="cp-v">
				{numberOf(held, waiting.version)} {nameOf(held, waiting.version)}?
			</span>
			<p>
				{compared ? (
					<Explained
						says={
							<>
								{countOf(held.versionsCompared, "version")} compared.{" "}
								{SAYS.tried}
							</>
						}
					>
						<VerdictWord comparison={compared} />{" "}
						<Delta
							step={compared.numbers?.grades}
							verdict={compared.numbers?.verdict}
						/>
					</Explained>
				) : (
					<span>not compared</span>
				)}
				<span className="quiet">say yes or no to your agent in the chat</span>
				<button
					type="button"
					className="quiet cp-copy"
					title={`copy “${said}”`}
					onClick={(event) => {
						event.stopPropagation();
						copyText(said);
					}}
				>
					copy
				</button>
			</p>
			{compared && !compared.calibration && (
				<button
					type="button"
					className="cp-first-act"
					onClick={(event) => {
						// its own target in the card
						event.stopPropagation();
						props.onCalibrate(compared.n);
					}}
				>
					calibrate
				</button>
			)}
		</section>
	);
}
