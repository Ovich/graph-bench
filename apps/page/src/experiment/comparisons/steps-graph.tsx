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
import { Explained, Tip, type TipPlace, useTip } from "../../lib/explained";
import { Waits } from "../../lib/pulse";
import { isCalibrating } from "./calibration";
import { VerdictWord } from "./comparison-words";
import { nameOf, ORIGINAL, waitingOf } from "./comparisons-reading";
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
/** Of a mark's tip. */
const WIDE = 300;

/** The row and its mark show each other: which comparison is pointed at, and how to point. */
export interface Pointing {
	at?: number;
	/** From the keys: the chart follows at once, not after the pointer rests. */
	now?: boolean;
	to: (n: number | undefined, now?: boolean) => void;
}

/** What a thing carries to be shown elsewhere while it is pointed at. */
export const pointed = (pointing: Pointing, n: number) => ({
	onMouseEnter: () => pointing.to(n),
	onMouseLeave: () => pointing.to(undefined),
	onFocus: () => pointing.to(n, true),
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
				each.kind !== "selfCheck" &&
				(each.numbers?.grades || isCalibrating(each)),
		)
		.reverse();
	const plots = held.rubrics
		.map((rubric) => ({
			rubric,
			marks: marked.filter((each) => each.rubric === rubric.n),
		}))
		.filter((plot) => plot.marks.length > 0);
	const { frame, more } = useNewestEnd(marked.length, props.opened, pointing);
	// in a window too low for six rows under it the chart is its title line, until pressed
	const [unfolded, setUnfolded] = useState(false);
	const inForce = held.rubrics.at(-1);
	if (marked.length === 0 || !inForce) return null;
	const lit = marked.find((each) => each.n === pointing.at);
	return (
		<section
			className={unfolded ? "cp-over unfolded" : "cp-over"}
			aria-label="grades over the experiment"
			data-testid="steps-graph"
		>
			<button
				type="button"
				className="cp-fold"
				aria-expanded={unfolded}
				onClick={() => setUnfolded(!unfolded)}
			>
				chart {unfolded ? "▾" : "▸"}
			</button>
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
function useNewestEnd(
	count: number,
	opened: number | undefined,
	pointing: Pointing,
) {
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
	/** A mark out of sight to the middle, smoothly; one in sight stays where it is. */
	const bringIn = (n: number | undefined) => {
		const box = frame.current;
		const mark = box
			?.querySelector(`[data-mark="${n}"]`)
			?.getBoundingClientRect();
		if (!box || !mark) return;
		const { left, right } = box.getBoundingClientRect();
		if (mark.left < left + ROOM || mark.right > right - ROOM)
			box.scrollBy({
				left: (mark.left + mark.right) / 2 - (left + right) / 2,
				behavior: "smooth",
			});
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: what is opened, once.
	useEffect(() => bringIn(opened), [opened]);
	// the row the list is at: from the keys at once, under the pointer once it rests there
	// biome-ignore lint/correctness/useExhaustiveDependencies: where the list is, each time it moves.
	useEffect(() => {
		if (pointing.at === undefined) return;
		const later = setTimeout(
			() => bringIn(pointing.at),
			pointing.now ? 0 : 300,
		);
		return () => clearTimeout(later);
	}, [pointing.at]);
	return { frame, more };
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
	const waiting = new Set(waitingOf(held).map(({ comparison }) => comparison));
	return (
		<div className="cp-field" style={{ height: HEIGHT }}>
			{marks.map((each, index) => {
				return (
					<Mark
						key={each.n}
						held={held}
						comparison={each}
						isKept={kept.has(each.n)}
						waits={waiting.has(each.n)}
						className={[
							lit && lit !== each && "dim",
							each.n === props.opened && "open",
						]
							.filter(Boolean)
							.join(" ")}
						left={`${((index + 0.5) / marks.length) * 100}%`}
						pointing={pointing}
						onOpen={() => props.onOpen(each.n)}
					/>
				);
			})}
		</div>
	);
}

function Mark(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	isKept: boolean;
	/** A decision on it waits for the human. */
	waits: boolean;
	className: string;
	left: string;
	pointing: Pointing;
	onOpen: () => void;
}) {
	const { held, comparison, isKept } = props;
	const { n, a, b, kind, numbers, fromStart } = comparison;
	const step = numbers?.grades;
	const on = pointed(props.pointing, n);
	const { at, show, hide } = useTip<TipPlace>();
	const open = (event: { currentTarget: HTMLElement }) => {
		on.onFocus();
		const box = event.currentTarget.getBoundingClientRect();
		show({
			left: Math.min(box.right + 4, window.innerWidth - WIDE - 12),
			top: box.top,
		});
	};
	const leave = () => {
		on.onBlur();
		hide();
	};
	return (
		<>
			<button
				type="button"
				data-mark={n}
				className={[
					"cp-dot",
					step?.clear && (step.value > 0 ? "better" : "worse"),
					(kind === "look" || !step) && "look",
					fromStart && "start",
					props.className,
				]
					.filter(Boolean)
					.join(" ")}
				style={{ left: props.left }}
				aria-label={`compare:${n}, ${numberOf(held, a)} ${nameOf(held, a)}: ${step ? signedGrade(step.value) : "calibrating"}`}
				onMouseEnter={open}
				onMouseLeave={leave}
				onFocus={open}
				onBlur={leave}
				onClick={props.onOpen}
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
				{step && isKept && <em style={{ top: yOf(0) + 3 }}>kept</em>}
				{props.waits && (
					<s className="cp-waits" style={{ top: yOf(step?.value ?? 0) + 6 }}>
						<Waits />
					</s>
				)}
			</button>
			{at && (
				<Tip at={at} width={WIDE}>
					<p>
						{n} · <VersionName held={held} of={a} /> vs {numberOf(held, b)}
					</p>
					{step && (
						<p>
							<VerdictWord comparison={comparison} />, {signedGrade(step.value)}
							, between {signedGrade(step.low)} and {signedGrade(step.high)}
						</p>
					)}
					{fromStart && <p className="f">{SAYS.start}</p>}
					{isKept && <p className="f">{SAYS.kept}</p>}
				</Tip>
			)}
		</>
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
