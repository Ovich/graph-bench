// The baseline opened: why it is the one, how it came there, what was tried against it since, and where it is weakest.
import type {
	Comparison,
	ExperimentComparisons,
	VersionKey,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import { CompareLink, Delta, VerdictWord } from "./comparison-words";
import { DecisionCell } from "./comparisons-list";
import { baselinesOf, nameOf } from "./comparisons-reading";
import { SAYS } from "./says";
import { Confirmed, keptBy } from "./standing";
import { VersionName, VersionNumber } from "./version-name";

/** What an opened version is called: that it is the baseline, or until when it was. */
export function VersionTitle(props: {
	held: ExperimentComparisons;
	of: VersionKey;
}) {
	const { held, of } = props;
	const isBaseline = of === held.reference.version;
	const baselines = baselinesOf(held);
	const at = baselines.findIndex(({ version }) => version === of);
	const next = at < 0 || isBaseline ? undefined : baselines[at + 1];
	return (
		<>
			{isBaseline && (
				<span className="cp-mark">
					<Explained says={SAYS.baseline}>baseline</Explained>
				</span>
			)}
			<span title={nameOf(held, of)}>
				<VersionName held={held} of={of} />
			</span>
			{next && (
				<small>
					{" "}
					baseline until <VersionNumber held={held} of={next.version} />,{" "}
					<Moment at={next.at} what="kept" />
				</small>
			)}
		</>
	);
}

export function Baseline({ held }: { held: ExperimentComparisons }) {
	const { version, at: since = "" } = held.reference;
	const path = baselinesOf(held);
	const decision = path.findLast((each) => each.version === version)?.decision;
	const { basis, confirmation } = decision ?? {};
	const why = held.comparisons
		.filter(({ n }) =>
			[
				basis?.on === "comparison" && basis.n,
				confirmation?.older?.n,
				...(confirmation?.by ?? []).map((each) => each.n),
			].includes(n),
		)
		.reverse();
	const challengers = held.comparisons.filter(
		({ b, kind, at, fromStart }) =>
			b === version && kind !== "selfCheck" && !fromStart && at > since,
	);
	const rubric = held.rubrics.at(-1);
	// as it was graded last by what is asked now, whichever of the two it was
	const graded = held.comparisons.find(
		({ a, b, kind, numbers, rubric: by }) =>
			kind === "full" &&
			numbers?.criteria.length &&
			by === rubric?.n &&
			(a === version || b === version),
	);
	const side = graded?.a === version ? "a" : "b";
	const [weakest] = [...(graded?.numbers?.criteria ?? [])].sort(
		(one, other) => one[side] - other[side],
	);
	return (
		<div data-testid="baseline-view" data-component="experiment-baseline">
			{decision && (
				<p>
					<Confirmed held={held} decision={decision} /> · {keptBy(decision)}{" "}
					<Moment at={decision.at} what="kept" /> ·{" "}
					<q>{decision.humanWords ?? decision.words}</q>
				</p>
			)}
			<dl className="cp-baseline">
				{why.length > 0 && (
					<Told of="why">
						<Met held={held} met={why} other="b" />
					</Told>
				)}
				{decision && (
					<Told of="path">
						{path.map((each, index) => {
							const on = each.decision?.basis;
							const step = held.comparisons.find(
								({ n }) => on?.on === "comparison" && n === on.n,
							);
							return (
								<span key={each.version} className="cp-step">
									{index > 0 && "→ "}
									<VersionNumber held={held} of={each.version} />{" "}
									<Delta
										step={step?.numbers?.grades}
										verdict={step?.numbers?.verdict}
									/>
									{step && step.rubric !== rubric?.n && (
										<small> rubric {step.rubric}</small>
									)}
								</span>
							);
						})}
					</Told>
				)}
				<Told of="challengers">
					{challengers.length > 0 ? (
						<Met held={held} met={challengers} other="a" />
					) : (
						"none yet"
					)}
				</Told>
				{graded && weakest && (
					<Told of="weakest">
						<Explained
							says={
								rubric?.criteria.find(({ name }) => name === weakest.name)
									?.asks ?? ""
							}
						>
							{weakest.name}
						</Explained>{" "}
						<b>{weakest[side].toFixed(1)}</b> of 10, rubric {graded.rubric}, in{" "}
						<CompareLink n={graded.n} />
					</Told>
				)}
			</dl>
		</div>
	);
}

const Told = (props: { of: string; children: ReactNode }) => (
	<>
		<dt>{props.of}</dt>
		<dd>{props.children}</dd>
	</>
);

const SHOWN = 8;
/** Comparisons of the baseline, a line each: with what, what it found, and what came of it. */
function Met(props: {
	held: ExperimentComparisons;
	met: Comparison[];
	/** Which of the two is not the baseline. */
	other: "a" | "b";
}) {
	const { held, met, other } = props;
	const inForce = held.rubrics.at(-1)?.n;
	const [all, setAll] = useState(false);
	return (
		<>
			{(all ? met : met.slice(0, SHOWN)).map((each) => (
				<div key={each.n} className="cp-met">
					<span>
						{other === "b" && "vs "}
						<VersionNumber held={held} of={each[other]} />
					</span>
					<CompareLink n={each.n} />
					<VerdictWord comparison={each} />
					<span>
						<Delta
							step={each.numbers?.grades}
							verdict={each.numbers?.verdict}
						/>
					</span>
					<span>
						<DecisionCell decision={decidedOn(held, each.n)} />{" "}
						{[
							each.fresh && "fresh samples",
							each.rubric !== inForce && `rubric ${each.rubric}`,
						]
							.filter(Boolean)
							.join(", ")}
					</span>
				</div>
			))}
			{!all && met.length > SHOWN && (
				<button type="button" className="cp-link" onClick={() => setAll(true)}>
					+{met.length - SHOWN} more
				</button>
			)}
		</>
	);
}

const decidedOn = (held: ExperimentComparisons, n: number) =>
	held.decisions.findLast((each) => each.comparison === n);
