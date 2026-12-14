// The grades over the experiment: how far each version stood from the one it was compared with. Every step starts at 0
// again, for steps do not add up; the diamond is the one measured against the original.
import {
	type Comparison,
	type ExperimentComparisons,
	type GradeStep,
	signedGrade,
} from "@graph-bench/contracts";
import { nameOf } from "./comparisons-reading";
import { RubricButton } from "./rubric-button";

const HEIGHT = 164;
const TOP = 2.6;
const FOOT = -2.3;
const yOf = (points: number) =>
	((TOP - Math.max(FOOT, Math.min(TOP, points))) / (TOP - FOOT)) * HEIGHT;

/** The row and its mark show each other: which comparison is pointed at, and how to point. */
export interface Pointing {
	at?: number;
	to: (n: number | undefined) => void;
}

/** What a thing carries to be shown elsewhere while it is pointed at. */
export const pointed = (pointing: Pointing, n: number) => ({
	onMouseEnter: () => pointing.to(n),
	onMouseLeave: () => pointing.to(undefined),
	onFocus: () => pointing.to(n),
	onBlur: () => pointing.to(undefined),
});

type Graded = Comparison & { step: GradeStep };

export function StepsGraph(props: {
	held: ExperimentComparisons;
	pointing: Pointing;
	onOpen: (n: number) => void;
}) {
	const { held, pointing } = props;
	const steps = held.comparisons
		.flatMap((each): Graded[] =>
			each.numbers?.grades && each.kind !== "same"
				? [{ ...each, step: each.numbers.grades }]
				: [],
		)
		.reverse();
	if (steps.length === 0) return null;
	const rubric = held.rubrics.at(-1);
	const lit = steps.find((each) => each.n === pointing.at);
	const kept = new Set(
		held.decisions
			.filter((decision) => decision.kind === "keep" && !decision.waits)
			.map((decision) => decision.comparison),
	);
	return (
		<section
			className="cp-over"
			aria-label="grades over the experiment"
			data-testid="steps-graph"
		>
			<div className="cp-titled">
				<p className="cp-said">
					{lit ? (
						<>
							<b>{signedGrade(lit.step.value)}</b>{" "}
							<i>
								{signedGrade(lit.step.low)} to {signedGrade(lit.step.high)}
							</i>{" "}
							{nameOf(held, lit.a)} <i>against {nameOf(held, lit.b)}</i>
						</>
					) : (
						<i>better or worse than the version named below, in grade points</i>
					)}
				</p>
				{rubric && <RubricButton rubric={rubric} />}
			</div>
			<Legend steps={steps} kept={kept.size > 0} />
			<div className="cp-field" style={{ height: HEIGHT }}>
				{[1, 0, -1].map((points) => (
					<span
						key={points}
						className={points ? "cp-tick" : "cp-tick zero"}
						style={{ top: yOf(points) }}
					>
						<i>{points ? signedGrade(points).replace(".0", "") : "0"}</i>
					</span>
				))}
				<div className="cp-marks">
					{steps.map((each, index) => (
						<button
							type="button"
							key={each.n}
							className={[
								"cp-dot",
								!each.step.clear
									? ""
									: each.step.value > 0
										? "better"
										: "worse",
								each.kind === "look" && "look",
								each.fromStart && "start",
								lit && lit !== each && "dim",
							]
								.filter(Boolean)
								.join(" ")}
							style={{ left: `${((index + 0.5) / steps.length) * 100}%` }}
							aria-label={`compare:${each.n}, ${nameOf(held, each.a)}: ${signedGrade(each.step.value)}`}
							{...pointed(pointing, each.n)}
							onClick={() => props.onOpen(each.n)}
						>
							<u
								style={{
									top: yOf(each.step.high),
									height: yOf(each.step.low) - yOf(each.step.high),
								}}
							/>
							<b style={{ top: yOf(each.step.value) }} />
							{each.step.clear && (
								<span
									style={{
										top:
											each.step.value > 0
												? yOf(each.step.high) - 17
												: yOf(each.step.low) + 1,
									}}
								>
									{signedGrade(each.step.value)}
								</span>
							)}
							{kept.has(each.n) && <em style={{ top: yOf(-0.1) }}>kept</em>}
						</button>
					))}
				</div>
			</div>
			<Against held={held} steps={steps} />
		</section>
	);
}

/** What each mark is; only those that are there. */
function Legend(props: { steps: Graded[]; kept: boolean }) {
	const { steps } = props;
	return (
		<p className="cp-legend">
			<span>
				<b />a comparison, grey while not certain
			</span>
			{steps.some((each) => each.kind === "look") && (
				<span>
					<b className="look" />a look
				</span>
			)}
			{steps.some((each) => each.fromStart) && (
				<span>
					<b className="start" />
					against the original
				</span>
			)}
			{props.kept && (
				<span>
					<em>kept</em>the next are compared with it
				</span>
			)}
		</p>
	);
}

/** Under the marks, what they were compared with: one stretch for each, as long as it was. */
function Against(props: { held: ExperimentComparisons; steps: Graded[] }) {
	const runs: { first: Graded; count: number }[] = [];
	for (const each of props.steps) {
		const run = runs.at(-1);
		if (run?.first.b === each.b && run.first.fromStart === each.fromStart)
			run.count++;
		else runs.push({ first: each, count: 1 });
	}
	return (
		<div className="cp-against">
			{runs.map(({ first, count }) => (
				<span
					key={first.n}
					className={first.fromStart && "start"}
					style={{ flexGrow: count }}
				>
					{nameOf(props.held, first.b)}
				</span>
			))}
		</div>
	);
}
