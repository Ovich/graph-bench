// A human judges a comparison, blind: a place of its own, the only thing drawn while they are in it. Nothing here names a
// side or says how it ended: no version, length, grade, hour, address or result. Each pick is kept by the bench as it is made.
import type {
	BlindAct,
	BlindJudging,
	BlindPair,
	BlindReply,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isTextField } from "../../lib/text-field";
import { endJudging, sendPick, startJudging } from "./blind-judging";
import { CaseAsked } from "./case-asked";

type Better = Extract<BlindAct, { act: "pick" }>["better"];
const CHOICES: [key: string, better: Better, words: string][] = [
	["a", "1", "A"],
	["0", "tie", "no real difference"],
	["b", "2", "B"],
];

export function JudgePage(props: { n: number; onLeft: () => void }) {
	const { n } = props;
	const [judging, setJudging] = useState<BlindJudging>();
	const [problem, setProblem] = useState<string>();
	useEffect(() => {
		let isLeft = false;
		startJudging(n).then((answer) => {
			if (isLeft) return;
			if ("problem" in answer) setProblem(answer.problem);
			else setJudging(answer.value);
		});
		return () => {
			isLeft = true;
		};
	}, [n]);
	if (judging?.pairs.length)
		return <Judging {...props} pairs={judging.pairs} />;
	return (
		<div className="cp-pairs judging" data-testid="judge-page">
			<main>
				<p>
					{problem
						? `It cannot be judged now: ${problem}`
						: judging
							? "You have opened a pair of every case already: none is left to judge blind."
							: "reading the pairs…"}
				</p>
				{(problem || judging) && (
					<button type="button" onClick={props.onLeft}>
						← back
					</button>
				)}
			</main>
		</div>
	);
}

function Judging(props: { n: number; pairs: BlindPair[]; onLeft: () => void }) {
	const { n } = props;
	const [pairs, setPairs] = useState(props.pairs);
	const [place, setPlace] = useState(() =>
		Math.max(
			0,
			pairs.findIndex((pair) => !pair.better),
		),
	);
	// a reason goes with its pick; until then what is written stays with its pair
	const [whys, setWhys] = useState<Record<string, string>>({});
	const [isStopping, setStopping] = useState(false);
	const [problem, setProblem] = useState<string>();
	const page = useRef<HTMLDivElement>(null);
	const pair = pairs[place] as BlindPair;
	const picked = pairs.filter((each) => each.better).length;
	const why = whys[pair.id] ?? pair.why ?? "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: each pair is read from its top, and the keys are its own.
	useEffect(() => {
		page.current?.focus();
		page.current?.querySelector("main")?.scrollTo(0, 0);
	}, [place]);

	const turn = (to: number) => pairs[to] && setPlace(to);
	const keep = async (better: Better, at: BlindPair, reason: string) => {
		const answer = await sendPick(n, {
			id: at.id,
			better,
			...(reason.trim() ? { why: reason.trim() } : {}),
		});
		const isKept = !("problem" in answer);
		setProblem(isKept ? undefined : answer.problem);
		if (isKept)
			setPairs((was) =>
				was.map((each) =>
					each.id === at.id ? { ...each, better, why: reason } : each,
				),
			);
		return isKept;
	};
	const choose = async (better: Better) => {
		if (await keep(better, pair, why)) turn(place + 1);
	};
	/** Out of the reason: one that was written after the pick goes to the bench too. */
	const onReasonLeft = () => {
		if (pair.better && why.trim() !== (pair.why ?? "").trim())
			keep(pair.better, pair, why);
	};
	const leave = async (how?: "finish" | "giveUp") => {
		const answer = how && (await endJudging(n, how));
		if (answer && "problem" in answer) return setProblem(answer.problem);
		props.onLeft();
	};

	/** Before the first pick there is nothing to keep, and nothing was hidden. */
	const stop = () => (picked ? setStopping(true) : leave("giveUp"));

	const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
	onKey.current = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const { key } = event;
		if (isTextField(event.target)) {
			// the text stays
			if (key === "Escape") page.current?.focus();
			return;
		}
		const choice = CHOICES.find(([each]) => each === key.toLowerCase());
		if (choice) choose(choice[1]);
		else if (key === "ArrowLeft") turn(place - 1);
		else if (key === "ArrowRight" && pair.better) turn(place + 1);
		else if (key === "Escape") isStopping ? setStopping(false) : stop();
		else return;
		event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);

	const left = pairs.length - picked;
	return (
		<div
			className="cp-pairs judging"
			data-testid="judge-page"
			data-component="judge-page"
			ref={page}
			tabIndex={-1}
		>
			<header>
				<b>You are judging</b>
				<progress value={picked} max={pairs.length} />
				<span data-testid="judge-left">
					{left ? `${left} left` : "all picked"}
				</span>
				{problem && <span role="status">not kept: {problem}</span>}
				<span className="cp-grow" />
				{left === 0 && (
					<button
						type="button"
						className="first"
						onClick={() => leave("finish")}
					>
						finish, show the versions
					</button>
				)}
				{isStopping ? (
					<>
						<span>Your picks are kept.</span>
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
				) : (
					<button type="button" onClick={stop}>
						stop
					</button>
				)}
			</header>
			<main key={pair.id}>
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
					onChange={(event) =>
						setWhys({ ...whys, [pair.id]: event.target.value })
					}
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
