// Where the experiment stands, in one strip: the version to beat and what new answers said of it, and what waits for the
// human, each in two lines and as high with the side open as without.
import type {
	ExperimentComparisons,
	KeepConfirmation,
	VersionDecision,
	VersionKey,
} from "@graph-bench/contracts";
import { keepWords, NO_OTHER_JUDGE } from "@graph-bench/contracts";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import { Apart, VerdictWord } from "./comparison-words";
import {
	isKeptUncertain,
	ORIGINAL,
	waitingOf,
	withNoOtherJudge,
} from "./comparisons-reading";
import { RubricChanges, useOpenRubric } from "./rubric-line";
import { SAYS } from "./says";
import { numberOf, VersionNumber } from "./version-name";

export function Standing(props: {
	held: ExperimentComparisons;
	onVersion: (key: VersionKey) => void;
	onComparison: (n: number) => void;
	onJudge: (n: number) => void;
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
	return (
		<div className="cp-strip">
			<section data-testid="one-to-beat">
				<h3>the one to beat</h3>
				<VersionNumber held={held} of={reference.version} named />
				<p>
					{reference.version === ORIGINAL ? (
						<span>where it started</span>
					) : (
						<CheckedOnNew held={held} kept={kept} />
					)}
					{unjudged.count > 0 && (
						<span data-testid="no-other-judge">
							<b>
								{unjudged.count} of {countOf(unjudged.of, "version")}
							</b>
							: {NO_OTHER_JUDGE}
						</span>
					)}
					{reference.at && (
						<span className="quiet">
							{reference.by === "keep" ? keptBy(kept) : "named by the agent"}
							{kept && isKeptUncertain(held, kept) && ", not certain"}{" "}
							<Moment at={reference.at} what="since" />
						</span>
					)}
				</p>
			</section>
			{waiting && (
				<section className="waits" data-testid="human-decision">
					<Waiting {...props} waiting={waiting} others={others.length} />
				</section>
			)}
			{held.rubricProposed && (
				<section className="waits" data-testid="rubric-waits">
					<h3>human decision</h3>
					<button type="button" onClick={() => openRubric("proposed")}>
						Change what is graded?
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
const keptBy = (kept: VersionDecision | undefined) =>
	!kept ? "kept" : kept.humanWords ? "kept by human" : "kept by the agent";

const TIMES = ["", "", "second", "third", "fourth", "fifth"];
/** What new answers said of a kept version, short; `keepWords` is the whole sentence. */
function shortOf({ state, by, open, older }: KeepConfirmation): string {
	switch (state) {
		case "waiting":
			if (older)
				return `${older.found} on new answers under rubric ${older.rubric}, ${open ? "being checked" : "not checked"} under rubric ${older.now}${open ? "" : " yet"}`;
			return open
				? "kept for now, being checked on new answers"
				: "kept for now, not checked on new answers yet";
		case "confirmed":
			return by.length > 1
				? `better on new answers, but only the ${TIMES[by.length] ?? `${by.length}th`} time`
				: "better on new answers";
		case "not settled":
			return "not certain on new answers";
		case "worse":
			return "worse on new answers: human needed";
		case "overruled":
			return "worse on new answers, and kept";
		case "unchecked":
			return "kept, unchecked";
	}
}

function CheckedOnNew(props: {
	held: ExperimentComparisons;
	kept: VersionDecision | undefined;
}) {
	const { held, kept } = props;
	const confirmation = kept?.confirmation;
	if (!kept || !confirmation) return null;
	const { basis } = kept;
	const rubric =
		basis.on === "comparison"
			? held.comparisons.find((each) => each.n === basis.n)?.rubric
			: undefined;
	const inForce = held.rubrics.at(-1)?.n ?? 0;
	const measured =
		confirmation.state === "confirmed"
			? held.comparisons.find((each) => each.n === held.fromStart)
			: undefined;
	return (
		<span>
			<Explained says={keepWords(numberOf(held, kept.version), confirmation)}>
				{shortOf(confirmation)}
			</Explained>{" "}
			<Apart step={measured?.numbers?.grades} />
			{/* another rubric holds now: it was kept by what the older one asked */}
			{!confirmation.older && rubric !== undefined && rubric < inForce && (
				<small> under rubric {rubric}</small>
			)}
		</span>
	);
}

function Waiting(props: {
	held: ExperimentComparisons;
	waiting: VersionDecision;
	others: number;
	onVersion: (key: VersionKey) => void;
	onComparison: (n: number) => void;
	onJudge: (n: number) => void;
}) {
	const { held, waiting, others } = props;
	const compared = held.comparisons.find(
		(each) => each.n === waiting.comparison,
	);
	const open = () =>
		compared
			? props.onComparison(compared.n)
			: props.onVersion(waiting.version);
	return (
		<>
			<h3>
				human decision
				{others > 0 && `, and ${others} more`}
			</h3>
			<button type="button" onClick={open}>
				{{ keep: "Keep", drop: "Drop", "go on": "Go on from" }[waiting.kind]}
			</button>{" "}
			<VersionNumber held={held} of={waiting.version} named asked />
			<p>
				{compared ? (
					<span>
						<VerdictWord comparison={compared} />{" "}
						<Apart step={compared.numbers?.grades} />
					</span>
				) : (
					<span>not compared</span>
				)}
				{held.versionsCompared > 1 && (
					<span className="quiet">
						<Explained says={SAYS.tried}>
							{held.versionsCompared} versions compared
						</Explained>
					</span>
				)}
				<span className="quiet">say yes or no to your agent in the chat</span>
			</p>
			{compared && !compared.human && (
				<button
					type="button"
					className="cp-first-act"
					onClick={() => props.onJudge(compared.n)}
				>
					judge blind
				</button>
			)}
		</>
	);
}
