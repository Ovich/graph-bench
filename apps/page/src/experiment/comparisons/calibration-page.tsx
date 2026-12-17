// A human judges a comparison, blind: a place of its own, the only thing drawn while they are in it. Nothing here names a
// side or says how it ended: no version, length, grade, hour, address or result. Each pick is kept by the bench as it is made.
import {
	type BlindPair,
	type BlindReply,
	type CalibrationAct,
	type CalibrationPairs,
	CORRECTION_PAIRS,
	type ComparisonDetail,
} from "@graph-bench/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readJson } from "../../lib/read-json";
import { isTextField } from "../../lib/text-field";
import {
	endCalibration,
	keepWhys,
	readCalibration,
	sendPick,
	startCalibration,
	whysOf,
} from "./calibration";
import { CaseAsked } from "./case-asked";
import { comparisonPathOf } from "./comparisons-reading";

type Better = Extract<CalibrationAct, { act: "pick" }>["better"];
const CHOICES: [key: string, better: Better, words: string][] = [
	["a", "1", "A"],
	["0", "tie", "no real difference"],
	["b", "2", "B"],
];

interface CalibrationPageProps {
	n: number;
	/** The bench has something new: another tab may have picked. */
	liveSeq: number;
	onLeft: () => void;
}

export function CalibrationPage(props: CalibrationPageProps) {
	const { n } = props;
	const [drawn, setDrawn] = useState<CalibrationPairs>();
	const [problem, setProblem] = useState<string>();
	/** How many pairs it will ask, before anything is drawn; none, it was started before and goes on. */
	const [cases, setCases] = useState<number | "started">();
	useEffect(() => {
		let isLeft = false;
		readCalibration(n).then(async (going) => {
			if (going) {
				if (!isLeft) setDrawn(going);
				return;
			}
			const read = await readJson<ComparisonDetail>(comparisonPathOf(n));
			if (isLeft) return;
			if ("problem" in read) setProblem(read.problem);
			else setCases(Math.min(read.value.pairs.length, CORRECTION_PAIRS));
		});
		return () => {
			isLeft = true;
		};
	}, [n]);
	const start = async () => {
		setCases("started");
		const answer = await startCalibration(n);
		if ("problem" in answer) setProblem(answer.problem);
		else setDrawn(answer.value);
	};
	// nothing is drawn before they say so: a press that opened this by mistake leaves no trace
	if (typeof cases === "number" && !drawn && !problem)
		return (
			<div className="cp-pairs calibration-page" data-testid="calibration-page">
				<main className="calibration-first">
					<h2>Correct the judges: {cases} pairs</h2>
					<p>
						Mostly pairs the judges found close, a few clear ones, the two in an
						order drawn for you. Which version wrote which, and what the judges
						found, stay hidden until you finish; your picks are kept beside
						theirs, never in their numbers.
					</p>
					<p>
						<button type="button" className="cp-go" onClick={start}>
							start
						</button>
						<button type="button" onClick={props.onLeft}>
							← back
						</button>
					</p>
				</main>
			</div>
		);
	if (drawn?.pairs.length)
		return <Calibrating {...props} pairs={drawn.pairs} unseen={drawn.unseen} />;
	return (
		<div className="cp-pairs calibration-page" data-testid="calibration-page">
			<main>
				<p>
					{problem
						? `The judges cannot be corrected on it now: ${problem}`
						: drawn
							? "You have opened every pair already: none is left to judge."
							: "reading the pairs…"}
				</p>
				{(problem || drawn) && (
					<button type="button" onClick={props.onLeft}>
						← back
					</button>
				)}
			</main>
		</div>
	);
}

function Calibrating(
	props: CalibrationPageProps & Pick<CalibrationPairs, "pairs" | "unseen">,
) {
	const { n, liveSeq } = props;
	const [pairs, setPairs] = useState(props.pairs);
	const [place, setPlace] = useState(() =>
		Math.max(
			0,
			pairs.findIndex((pair) => !pair.better),
		),
	);
	// a reason goes with its pick; until then what is written stays with its pair
	const [whys, setWhys] = useState(() => whysOf(n));
	const [isStopping, setStopping] = useState(false);
	const [problem, setProblem] = useState<string>();
	/** The pair another tab judged while it stood here, or that it ended there. */
	const [elsewhere, setElsewhere] = useState<string | "ended">();
	const reading = useRef<HTMLElement>(null);
	const said = useRef<HTMLSpanElement>(null);
	/** Picks sent and answered: a read begun before one of them is older than it. */
	const acts = useRef(0);
	const pair = pairs[place] as BlindPair;
	const picked = pairs.filter((each) => each.better).length;
	const why = whys[pair.id] ?? pair.why ?? "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: each pair is read from its top, and the keys are its own.
	useEffect(() => {
		reading.current?.focus();
		reading.current?.scrollTo(0, 0);
	}, [place]);

	// the last one picked, Tab goes to the end that is next
	useEffect(() => {
		if (picked === pairs.length) said.current?.focus();
	}, [picked, pairs.length]);

	const turn = (to: number) => pairs[to] && setPlace(to);
	/** What the bench has now, where another tab picked too. */
	const take = (newest: CalibrationPairs) => {
		const now = newest.pairs.find((each) => each.id === pair.id);
		if (now?.better && now.better !== pair.better) setElsewhere(pair.id);
		setPairs(newest.pairs);
		setProblem(undefined);
	};
	const readAgain = useRef<() => void>(() => undefined);
	readAgain.current = async () => {
		if (elsewhere === "ended") return;
		const began = acts.current;
		const newest = await readCalibration(n).catch(() => "silent" as const);
		if (newest === "silent" || began !== acts.current) return;
		if (newest) take(newest);
		else setElsewhere("ended");
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads again.
	useEffect(() => {
		readAgain.current();
	}, [liveSeq]);

	const keep = async (better: Better, at: BlindPair, reason: string) => {
		acts.current++;
		const answer = await sendPick(n, {
			id: at.id,
			better,
			...(reason.trim() ? { why: reason.trim() } : {}),
			...(at.better ? { was: at.better } : {}),
		});
		acts.current++;
		if ("problem" in answer) {
			if (answer.now) take(answer.now);
			else {
				setProblem(answer.problem);
				// refused for another tab ended it: that is said then
				readAgain.current();
			}
			return false;
		}
		setProblem(undefined);
		setPairs((was) =>
			was.map((each) =>
				each.id === at.id ? { ...each, better, why: reason } : each,
			),
		);
		return true;
	};
	const choose = async (better: Better) => {
		setElsewhere(undefined);
		if (await keep(better, pair, why)) turn(place + 1);
	};
	const writeWhy = (words: string) => {
		const next = { ...whys, [pair.id]: words };
		setWhys(next);
		keepWhys(n, next);
	};
	/** Out of the reason: one that was written after the pick goes to the bench too. */
	const onReasonLeft = () => {
		if (pair.better && why.trim() !== (pair.why ?? "").trim())
			keep(pair.better, pair, why);
	};
	const leave = async (how?: "finish" | "giveUp") => {
		const answer = how && (await endCalibration(n, how));
		if (answer && "problem" in answer) return setProblem(answer.problem);
		props.onLeft();
	};

	const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
	onKey.current = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const { key } = event;
		if (isTextField(event.target)) {
			// the text stays
			if (key === "Escape") reading.current?.focus();
			return;
		}
		const choice = CHOICES.find(([each]) => each === key.toLowerCase());
		if (choice) choose(choice[1]);
		else if (key === "ArrowLeft") turn(place - 1);
		else if (key === "ArrowRight" && pair.better) turn(place + 1);
		else if (key === "Escape") setStopping(!isStopping);
		else return;
		event.preventDefault();
	};
	// before it is drawn: a key pressed at the first sight of a pair is a pick
	useLayoutEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);

	const left = pairs.length - picked;
	if (elsewhere === "ended")
		return (
			<div className="cp-pairs calibration-page" data-testid="calibration-page">
				<main>
					<p>You finished it, or gave it up, in another tab.</p>
					<button type="button" onClick={props.onLeft}>
						← back
					</button>
				</main>
			</div>
		);
	return (
		<div
			className="cp-pairs calibration-page"
			data-testid="calibration-page"
			data-component="calibration-page"
		>
			<header>
				<b>You are correcting the judges</b>
				<progress value={picked} max={pairs.length} />
				<span data-testid="calibration-left" ref={said} tabIndex={-1}>
					{left ? `${left}\u00a0left` : "all picked: finish to see the result"}
				</span>
				{props.unseen !== undefined && !isStopping && (
					<span>
						only{" "}
						{props.unseen === 1 ? "1 pair was" : `${props.unseen} pairs were`}{" "}
						left that you had not seen
					</span>
				)}
				{problem && <span role="status">not kept: {problem}</span>}
				<span className="cp-grow" />
				{isStopping ? (
					<>
						<span>
							{picked ? "Your picks are kept." : "You have picked none yet."}
						</span>
						<button type="button" onClick={() => leave()}>
							go on later
						</button>
						<button type="button" onClick={() => leave("giveUp")}>
							give up, drop my picks
						</button>
						<button type="button" onClick={() => setStopping(false)}>
							stay
						</button>
					</>
				) : left ? (
					<button type="button" onClick={() => setStopping(true)}>
						stop
					</button>
				) : (
					<button
						type="button"
						className="cp-end"
						onClick={() => leave("finish")}
					>
						finish, show the versions
					</button>
				)}
			</header>
			{/* the keys that scroll go to what has the focus */}
			<main key={pair.id} ref={reading} tabIndex={-1}>
				{elsewhere === pair.id && (
					<p className="cp-differ" role="status">
						You judged this pair in another tab: your pick there is marked
						below.
					</p>
				)}
				<CaseAsked facts={pair.facts} />
				<h2>Which one would you rather receive?</h2>
				<div className="cp-two">
					{pair.replies.map((reply, side) => (
						<Reply
							key={side === 0 ? "A" : "B"}
							name={side === 0 ? "A" : "B"}
							reply={reply}
						/>
					))}
				</div>
			</main>
			<footer>
				<button
					type="button"
					className="plain"
					disabled={place === 0}
					onClick={() => turn(place - 1)}
				>
					← the one before
				</button>
				<input
					value={why}
					placeholder="why, if you like"
					aria-label="why"
					onChange={(event) => writeWhy(event.target.value)}
					onBlur={onReasonLeft}
				/>
				{CHOICES.map(([key, better, words]) => (
					<button
						type="button"
						key={better}
						aria-pressed={pair.better === better}
						onClick={() => choose(better)}
					>
						<kbd>{key}</kbd> {words}
					</button>
				))}
			</footer>
		</div>
	);
}

const Reply = (props: { name: string; reply: BlindReply }) => (
	<section>
		<h5>{props.name}</h5>
		<div>{props.reply.text}</div>
		{props.reply.translation && (
			<div className="cp-translated">{props.reply.translation}</div>
		)}
	</section>
);
