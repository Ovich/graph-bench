// Where the experiment stands, in two cards: the version to beat and how far it is from the original, measured and never
// added up; and the decision that waits for the human.
import {
	type ExperimentComparisons,
	NO_OTHER_JUDGE,
	type VersionDecision,
	type VersionKey,
} from "@graph-bench/contracts";
import { countOf } from "../../lib/amount-words";
import { Moment } from "../idea-parts";
import { Apart, VerdictWord } from "./comparison-words";
import {
	isKeptUncertain,
	nameOf,
	ORIGINAL,
	waitingOf,
	withNoOtherJudge,
} from "./comparisons-reading";

export function Standing(props: {
	held: ExperimentComparisons;
	onVersion: (key: VersionKey) => void;
	onComparison: (n: number) => void;
	onJudge: (n: number) => void;
}) {
	const { held } = props;
	const { reference } = held;
	const [waiting, ...others] = waitingOf(held);
	const compared = held.comparisons.find(
		(each) => each.n === waiting?.comparison,
	);
	const unjudged = withNoOtherJudge(held);
	const kept = held.decisions.findLast(
		(decision) =>
			decision.kind === "keep" &&
			!decision.waits &&
			decision.version === reference.version,
	);
	return (
		<div className="cp-cards">
			<section data-testid="one-to-beat">
				<h3>the one to beat</h3>
				<button
					type="button"
					onClick={() => props.onVersion(reference.version)}
				>
					{nameOf(held, reference.version)}
				</button>
				{reference.version === ORIGINAL ? (
					<p>where it started</p>
				) : (
					<FromStart held={held} />
				)}
				{unjudged.count > 0 && (
					<p className="cp-count" data-testid="no-other-judge">
						<b>
							{unjudged.count} of {countOf(unjudged.of, "version")}
						</b>
						: {NO_OTHER_JUDGE}
					</p>
				)}
				{reference.at && (
					<p className="quiet">
						{reference.by === "keep" ? keptBy(kept) : "named by the agent"}
						{kept && isKeptUncertain(held, kept) && ", not certain"}{" "}
						<Moment at={reference.at} what="since" />
					</p>
				)}
			</section>
			{waiting && (
				<section className="waits" data-testid="human-decision">
					<h3>
						human decision
						{others.length > 0 && `, and ${others.length} more`}
					</h3>
					<button
						type="button"
						onClick={() =>
							waiting.comparison === undefined
								? props.onVersion(waiting.version)
								: props.onComparison(waiting.comparison)
						}
					>
						{titleOf(held, waiting)}
					</button>
					<Evidence held={held} waiting={waiting} />
					<p className="quiet">
						say yes or no to your agent in the chat
						{compared && !compared.human && (
							<button
								type="button"
								className="cp-go"
								onClick={() => props.onJudge(compared.n)}
							>
								judge blind
							</button>
						)}
					</p>
				</section>
			)}
		</div>
	);
}

/** As its line in the list has it; while a human judges what it rests on, the bench leaves the decision out. */
const keptBy = (kept: VersionDecision | undefined) =>
	!kept ? "kept" : kept.humanWords ? "kept by human" : "kept by the agent";

/** The best against the original, as the list has it: what confirmed it, else the newest there is. */
function FromStart(props: { held: ExperimentComparisons }) {
	const { held } = props;
	const measured =
		held.comparisons.find((each) => each.n === held.fromStart) ??
		held.comparisons.find(
			(each) =>
				each.kind === "full" &&
				each.numbers &&
				each.a === held.reference.version &&
				each.b === ORIGINAL,
		);
	return (
		<p>
			{measured ? (
				<>
					against the original: <VerdictWord comparison={measured} />{" "}
					<Apart step={measured.numbers?.grades} />
				</>
			) : (
				"not compared with the original yet"
			)}
		</p>
	);
}

function titleOf(held: ExperimentComparisons, decision: VersionDecision) {
	const name = `“${nameOf(held, decision.version)}”`;
	switch (decision.kind) {
		case "keep":
			return `Keep ${name} instead?`;
		case "drop":
			return `Drop ${name}?`;
		case "go on":
			return `Go on from ${name}?`;
	}
}

function Evidence(props: {
	held: ExperimentComparisons;
	waiting: VersionDecision;
}) {
	const { waiting } = props;
	const comparison = props.held.comparisons.find(
		(each) => each.n === waiting.comparison,
	);
	const grades = comparison?.numbers?.grades;
	return (
		<p>
			{comparison ? (
				<>
					<VerdictWord comparison={comparison} /> <Apart step={grades} />
					{grades && (
						<span>
							<b>{grades.a.toFixed(1)}</b> against <b>{grades.b.toFixed(1)}</b>{" "}
							of 10
						</span>
					)}
				</>
			) : (
				<span>not compared</span>
			)}
		</p>
	);
}
