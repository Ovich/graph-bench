// The grades over the experiment: how far each version stood from the one it was compared with. Every step starts at 0
// again, for steps do not add up; the diamond is the kept one measured against the original. Each mark keeps the room it is
// read in: where there are too many the chart scrolls in its own frame, and the scale stays.
import {
	type Comparison,
	type ExperimentComparisons,
	signedGrade,
	type VersionKey,
} from "@graph-bench/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { isBeingJudgedByHuman } from "./blind-judging";
import { nameOf, ORIGINAL } from "./comparisons-reading";
import { useOpenRubric } from "./rubric-line";
import { SAYS } from "./says";
import { numberOf, useOpenVersion, VersionName } from "./version-name";

const HEIGHT = 119;
const TOP = 1.6;
/** A bar may stand a little out of the field, over what is written there; further out it is cut. */
const CUT = 1.8;
const yOf = (points: number) =>
	((TOP - Math.max(-CUT, Math.min(CUT, points))) / (2 * TOP)) * HEIGHT;
/** A mark and its value, read without touching the next; and between the plots of two rubrics. */
const ROOM = 48;
const GAP = 22;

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

interface GraphProps {
	held: ExperimentComparisons;
	pointing: Pointing;
	opened: number | undefined;
	onOpen: (n: number) => void;
}

export function StepsGraph(props: GraphProps) {
	const { held, pointing } = props;
	const openRubric = useOpenRubric();
	// one a human judges keeps its place, and nothing of how it ended
	const marked = held.comparisons
		.filter(
			(each) =>
				each.kind !== "same" &&
				(each.numbers?.grades || isBeingJudgedByHuman(each)),
		)
		.reverse();
	const plots = held.rubrics
		.map((rubric) => ({
			rubric,
			marks: marked.filter((each) => each.rubric === rubric.n),
		}))
		.filter((plot) => plot.marks.length > 0);
	const { frame, more } = useNewestEnd(marked.length, props.opened);
	// in a window too low for six rows under it the chart is its title line, until pressed
	const [unfolded, setUnfolded] = useState(false);
	const inForce = held.rubrics.at(-1);
	if (marked.length === 0 || !inForce) return null;
	const lit = marked.find((each) => each.n === pointing.at);
	const step = lit?.numbers?.grades;
	return (
		<section
			className={unfolded ? "cp-over unfolded" : "cp-over"}
			aria-label="grades over the experiment"
			data-testid="steps-graph"
		>
			<div className="cp-titled">
				{lit && step ? (
					<p className="cp-said">
						<b>{signedGrade(step.value)}</b>{" "}
						<i>
							{signedGrade(step.low)} to {signedGrade(step.high)}
						</i>{" "}
						<VersionName held={held} of={lit.a} /> <i>against</i>{" "}
						<VersionName held={held} of={lit.b} />
					</p>
				) : (
					<Legend held={held} marked={marked} />
				)}
				<button
					type="button"
					className="cp-fold"
					aria-expanded={unfolded}
					onClick={() => setUnfolded(!unfolded)}
				>
					chart {unfolded ? "▾" : "▸"}
				</button>
				<button
					type="button"
					className="cp-link"
					data-testid="rubric-button"
					onClick={() => openRubric()}
				>
					<i>graded on </i>
					{countOf(inForce.criteria.length, "criterion", "criteria")}
				</button>
			</div>
			<div className={plots.length > 1 ? "cp-frame named" : "cp-frame"}>
				{[1, 0, -1].map((points) => (
					<span
						key={points}
						className={points ? "cp-tick" : "cp-tick zero"}
						style={{ top: yOf(points) }}
					>
						<i>{points ? signedGrade(points).replace(".0", "") : "0"}</i>
					</span>
				))}
				<section
					className="cp-scroll"
					ref={frame}
					data-more={more || undefined}
					aria-label={`${marked.length} comparisons, the newest at the right`}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: what scrolls is reached by the keyboard, and its arrows scroll it.
					tabIndex={more ? 0 : undefined}
				>
					<div
						className="cp-plots"
						style={{
							minWidth: marked.length * ROOM + plots.length * GAP,
							gap: GAP,
						}}
					>
						{plots.map(({ rubric, marks }, index) => (
							<div
								key={rubric.n}
								className="cp-plot"
								style={{ flexGrow: marks.length }}
							>
								{plots.length > 1 && (
									<button
										type="button"
										className="cp-band"
										onClick={() => openRubric(rubric.n)}
									>
										rubric {rubric.n}{" "}
										{index > 0 && (
											<em>
												{rubric.why
													? "proposed by agent, agreed by human"
													: "changed by human"}
											</em>
										)}
									</button>
								)}
								<Marks {...props} marks={marks} lit={lit} />
								<Against held={held} marks={marks} />
							</div>
						))}
					</div>
				</section>
			</div>
		</section>
	);
}

/** Opened at its newest end and kept there while the human is at it; anywhere else it stays where they left it. */
function useNewestEnd(count: number, opened: number | undefined) {
	const frame = useRef<HTMLElement>(null);
	const atEnd = useRef(true);
	const [more, setMore] = useState("");
	const isThere = count > 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the frame is drawn with the first mark.
	useEffect(() => {
		const box = frame.current;
		if (!box) return;
		const read = () => {
			const left = box.scrollWidth - box.clientWidth - box.scrollLeft;
			setMore(
				[box.scrollLeft > 1 && "before", left > 1 && "after"]
					.filter(Boolean)
					.join(" "),
			);
			return left;
		};
		const onScroll = () => {
			atEnd.current = read() <= 1;
		};
		const onWheel = (event: WheelEvent) => {
			const before = box.scrollLeft;
			box.scrollLeft += event.deltaX || event.deltaY;
			// at either end the wheel is the page's again
			if (box.scrollLeft !== before) event.preventDefault();
		};
		const sized = new ResizeObserver(() => {
			if (atEnd.current) box.scrollLeft = box.scrollWidth;
			read();
		});
		sized.observe(box);
		box.addEventListener("scroll", onScroll);
		box.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			sized.disconnect();
			box.removeEventListener("scroll", onScroll);
			box.removeEventListener("wheel", onWheel);
		};
	}, [isThere]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: one more comparison makes it longer.
	useLayoutEffect(() => {
		if (frame.current && atEnd.current)
			frame.current.scrollLeft = frame.current.scrollWidth;
	}, [count]);
	useEffect(() => {
		const box = frame.current;
		const mark = box
			?.querySelector(`[data-mark="${opened}"]`)
			?.getBoundingClientRect();
		if (!box || !mark) return;
		const { left, right } = box.getBoundingClientRect();
		if (mark.left < left + ROOM || mark.right > right - ROOM)
			box.scrollLeft += (mark.left + mark.right) / 2 - (left + right) / 2;
	}, [opened]);
	return { frame, more };
}

/** What each mark is; only those that are there. */
function Legend(props: { held: ExperimentComparisons; marked: Comparison[] }) {
	const { held, marked } = props;
	return (
		<p className="cp-legend">
			<span className="cp-unit">
				points better or worse than the version named below
			</span>
			<span>
				<b />
				<Explained says={SAYS.range}>
					comparison<i>, grey while not certain</i>
				</Explained>
			</span>
			{marked.some((each) => each.kind === "look") && (
				<span>
					<b className="look" />
					<Explained says={SAYS.lookMark}>look</Explained>
				</span>
			)}
			{marked.some((each) => each.fromStart) && (
				<span>
					<b className="start" />
					<Explained says={SAYS.start}>
						<i>against the </i>original
					</Explained>
				</span>
			)}
			{held.decisions.some((each) => each.kind === "keep" && !each.waits) && (
				<span>
					<Explained says={SAYS.kept}>
						<em>kept</em>
					</Explained>
				</span>
			)}
		</p>
	);
}

function Marks(
	props: GraphProps & { marks: Comparison[]; lit: Comparison | undefined },
) {
	const { held, pointing, marks, lit } = props;
	const kept = new Set(
		held.decisions
			.filter((decision) => decision.kind === "keep" && !decision.waits)
			.map((decision) => decision.comparison),
	);
	return (
		<div className="cp-field" style={{ height: HEIGHT }}>
			{marks.map((each, index) => {
				const step = each.numbers?.grades;
				return (
					<button
						type="button"
						key={each.n}
						data-mark={each.n}
						className={[
							"cp-dot",
							step?.clear && (step.value > 0 ? "better" : "worse"),
							(each.kind === "look" || !step) && "look",
							each.fromStart && "start",
							lit && lit !== each && "dim",
							each.n === props.opened && "open",
						]
							.filter(Boolean)
							.join(" ")}
						style={{ left: `${((index + 0.5) / marks.length) * 100}%` }}
						aria-label={`compare:${each.n}, ${numberOf(held, each.a)} ${nameOf(held, each.a)}: ${step ? signedGrade(step.value) : "you are judging"}`}
						{...pointed(pointing, each.n)}
						onClick={() => props.onOpen(each.n)}
					>
						{step && (
							<u
								style={{
									top: yOf(step.high),
									height: yOf(step.low) - yOf(step.high),
								}}
							/>
						)}
						<b style={{ top: yOf(step?.value ?? 0) }} />
						{step?.clear && (
							<span style={{ top: yOf(step.value) - 9 }}>
								{signedGrade(step.value)}
							</span>
						)}
						{step && kept.has(each.n) && (
							<em style={{ top: yOf(0) + 3 }}>kept</em>
						)}
					</button>
				);
			})}
		</div>
	);
}

/** Under the marks, what they were compared with: one stretch for each, as long as it was. */
function Against(props: { held: ExperimentComparisons; marks: Comparison[] }) {
	const { held } = props;
	const open = useOpenVersion();
	const runs: { first: Comparison; count: number }[] = [];
	for (const each of props.marks) {
		const run = runs.at(-1);
		if (run?.first.b === each.b && run.first.fromStart === each.fromStart)
			run.count++;
		else runs.push({ first: each, count: 1 });
	}
	const named = (key: VersionKey) =>
		key === ORIGINAL ? "the request as it was recorded" : nameOf(held, key);
	return (
		<div className="cp-against">
			{runs.map(({ first, count }) => (
				<span
					key={first.n}
					className={first.fromStart && "start"}
					style={{ flexGrow: count }}
				>
					<Explained says={named(first.b)} onPress={() => open(first.b)}>
						{numberOf(held, first.b)}
					</Explained>
				</span>
			))}
		</div>
	);
}
