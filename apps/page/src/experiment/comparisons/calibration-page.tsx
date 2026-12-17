// The person's calibration of the graders (criterion-verdicts#D4, D7; the prototype of doc 1324): blind baseline pairs
// labelled A / tie / B per criterion, no overall pick; then per criterion its agreement and κ, trusted from 0.6, with the
// disagreements of a criterion not trusted; or the skip in their words. Key indicators only; help in tooltips.
import {
	type BlindReply,
	CALIBRATION_TRUSTED_FROM,
	type CalibrationCriterion,
	type CalibrationLabel,
	type CalibrationView,
	type CriterionAgreement,
	type GoldenCriterionView,
} from "@graph-bench/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTextField } from "../../lib/text-field";
import {
	gradersCountOf,
	graderWordsOf,
	readCalibrationView,
	sendConfirm,
	sendLabel,
} from "./calibration";
import { CaseAsked } from "./case-asked";

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const KEYS: Record<string, CalibrationLabel> = { a: "A", t: "tie", b: "B" };
const KEYS_HELP =
	"A · T tie · B answers and moves on · ← → questions · after the last criterion: review";

interface CalibrationPageProps {
	/** `exp:<n>`. */
	experiment: string;
	/** The bench has something new: another tab may have labelled. */
	liveSeq: number;
	onLeft: () => void;
	/** A criterion whose disagreements are shown, by their own address (`…/calibration/disagreements/<criterion>`). */
	disagreements?: string;
	onDisagreements: (criterion: string | undefined) => void;
}

/** Where the person is: labelling pairs, reviewing every label, or reading the result. */
type Screen = "pairs" | "review" | "result";

/** The place kept across a reload: the screen and the pair, per draw. */
const placeKeyOf = (experiment: string, set: number) =>
	`gbench:calibration:${experiment}:${set}`;
function keptPlace(
	experiment: string,
	set: number | undefined,
): { screen?: Screen; criterion?: number; pair?: number } {
	if (set === undefined) return {};
	try {
		return JSON.parse(
			sessionStorage.getItem(placeKeyOf(experiment, set)) ?? "{}",
		);
	} catch {
		return {};
	}
}
function keepPlace(
	experiment: string,
	set: number | undefined,
	place: { screen: Screen; criterion: number; pair: number },
) {
	if (set === undefined) return;
	try {
		sessionStorage.setItem(placeKeyOf(experiment, set), JSON.stringify(place));
	} catch {}
}

export function CalibrationPage(props: CalibrationPageProps) {
	const { experiment, liveSeq } = props;
	const [view, setView] = useState<CalibrationView>();
	const [problem, setProblem] = useState<string>();
	const [screen, setScreen] = useState<Screen>();
	const read = useCallback(async () => {
		const answer = await readCalibrationView(experiment);
		if ("problem" in answer) setProblem(answer.problem);
		else {
			setView(answer.value);
			setProblem(undefined);
		}
	}, [experiment]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads again.
	useEffect(() => {
		read();
	}, [read, liveSeq]);
	// the screen is fixed on the first read, then moves only on the person's act: the last label never jumps away
	useEffect(() => {
		if (view && screen === undefined)
			setScreen(firstScreenOf(view, experiment));
	}, [view, screen, experiment]);
	// a new draw opens on its pairs
	const setN = view?.set?.n;
	const shownN = useRef(setN);
	useEffect(() => {
		if (setN === shownN.current) return;
		if (shownN.current !== undefined && view?.state === "labelling")
			setScreen("pairs");
		shownN.current = setN;
	}, [setN, view?.state]);
	return (
		<div
			className="cal-page"
			data-testid="calibration-page"
			data-component="calibration-page"
		>
			<div className="cal-pane">
				{!view ? (
					<p className="cal-faint">{problem ?? "reading…"}</p>
				) : props.disagreements !== undefined ? (
					<DisagreementsView
						view={view}
						criterion={props.disagreements}
						onCriterion={props.onDisagreements}
						onLeft={() => props.onDisagreements(undefined)}
					/>
				) : (screen ?? firstScreenOf(view, experiment)) !== "result" &&
					view.set?.pairs.length ? (
					<Labelling
						view={view}
						experiment={experiment}
						screen={
							(screen ?? firstScreenOf(view, experiment)) as "pairs" | "review"
						}
						onScreen={setScreen}
						onView={setView}
						onLeft={props.onLeft}
					/>
				) : (
					<Standing
						view={view}
						onLeft={props.onLeft}
						onEdit={
							view.set?.pairs.length ? () => setScreen("review") : undefined
						}
						onDisagreements={props.onDisagreements}
					/>
				)}
			</div>
		</div>
	);
}

/** The screen a fresh visit opens on: the kept place, else the pairs while labelling, else the result. */
function firstScreenOf(view: CalibrationView, experiment: string): Screen {
	const isOpen = !!view.set?.pairs.length;
	if (!isOpen) return "result";
	const kept = keptPlace(experiment, view.set?.n).screen;
	if (kept === "pairs" || kept === "review") return kept;
	return view.state === "labelling" ? "pairs" : "review";
}

const Head = (props: {
	title: string;
	sub: string;
	children?: React.ReactNode;
	onLeft: () => void;
}) => (
	<div className="cal-head">
		<button
			type="button"
			className="cal-back"
			title="back"
			aria-label="back"
			onClick={props.onLeft}
		>
			←
		</button>
		<h2>{props.title}</h2>
		<span className="cal-sub">{props.sub}</span>
		<div className="cal-right">{props.children}</div>
	</div>
);

const Tag = (props: {
	kind?: "ok" | "bad" | "wait" | "plain" | "ghost";
	title?: string;
	children: React.ReactNode;
}) => (
	<span
		className={props.kind ? `cal-tag ${props.kind}` : "cal-tag"}
		title={props.title}
	>
		{props.children}
	</span>
);

const CriterionName = (props: { criterion: CalibrationCriterion }) => (
	<>
		<b title={props.criterion.asks}>{props.criterion.name}</b>
		{props.criterion.guardrail && (
			<>
				{" "}
				<Tag kind="ghost">guardrail</Tag>
			</>
		)}
	</>
);

// ── labelling ────────────────────────────────────────────────────────────

/** A stable order of the pairs for one criterion: each criterion its own, so a pair's place says nothing of the last. */
function orderOf(count: number, seed: string): number[] {
	let state = 2166136261;
	for (const char of seed)
		state = Math.imul(state ^ char.charCodeAt(0), 16777619);
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const order = Array.from({ length: count }, (_, at) => at);
	for (let at = count - 1; at > 0; at--) {
		const other = Math.floor(next() * (at + 1));
		[order[at], order[other]] = [order[other] as number, order[at] as number];
	}
	return order;
}

const shortOf = (label: CalibrationLabel | undefined) =>
	label === "tie" ? "T" : label;

function Labelling(props: {
	view: CalibrationView;
	experiment: string;
	screen: "pairs" | "review";
	onScreen: (screen: Screen) => void;
	onView: (view: CalibrationView) => void;
	onLeft: () => void;
}) {
	const { view, experiment, screen } = props;
	const set = view.set as NonNullable<CalibrationView["set"]>;
	const { pairs, criteria } = set;
	const orders = useMemo(
		() =>
			new Map(
				criteria.map(({ name }) => [
					name,
					orderOf(pairs.length, `${set.n}:${name}`),
				]),
			),
		[criteria, pairs.length, set.n],
	);
	const doneOn = (name: string) =>
		pairs.filter((pair) => pair.labels[name]).length;
	const allDone = criteria.every(({ name }) => doneOn(name) === pairs.length);
	const firstOpen = () => {
		for (const [at, { name }] of criteria.entries()) {
			const order = orders.get(name) ?? [];
			const step = order.findIndex((index) => !pairs[index]?.labels[name]);
			if (step >= 0) return { criterion: at, step };
		}
		return { criterion: 0, step: 0 };
	};
	const [place, setPlace] = useState(() => {
		const kept = keptPlace(experiment, set.n);
		return kept.criterion !== undefined &&
			kept.criterion < criteria.length &&
			kept.pair !== undefined &&
			kept.pair < pairs.length
			? { criterion: kept.criterion, step: kept.pair }
			: firstOpen();
	});
	const [problem, setProblem] = useState<string>();
	const criterion = criteria[place.criterion] ?? criteria[0];
	const order = orders.get(criterion?.name ?? "") ?? [];
	const index = order[place.step] ?? 0;
	const pair = pairs[index];
	const top = useRef<HTMLDivElement>(null);
	const isLastStep = place.step === pairs.length - 1;
	// biome-ignore lint/correctness/useExhaustiveDependencies: each question is read from its top.
	useEffect(() => {
		top.current?.scrollIntoView({ block: "start" });
	}, [place, screen]);
	useEffect(() => {
		keepPlace(experiment, set.n, {
			screen,
			criterion: place.criterion,
			pair: place.step,
		});
	}, [experiment, set.n, screen, place]);

	const openOn = (criterionAt: number, pairIndex: number) => {
		const step = (orders.get(criteria[criterionAt]?.name ?? "") ?? []).indexOf(
			pairIndex,
		);
		setPlace({ criterion: criterionAt, step: Math.max(step, 0) });
		props.onScreen("pairs");
	};
	const openPass = (criterionAt: number) => {
		const name = criteria[criterionAt]?.name ?? "";
		const step = (orders.get(name) ?? []).findIndex(
			(at) => !pairs[at]?.labels[name],
		);
		setPlace({ criterion: criterionAt, step: Math.max(step, 0) });
		props.onScreen("pairs");
	};
	/** The next question: the next pair of this criterion, else the next criterion's first open pair, else the review. */
	const forward = () => {
		if (!isLastStep) return setPlace({ ...place, step: place.step + 1 });
		const after = criteria.findIndex(
			({ name }, at) => at > place.criterion && doneOn(name) < pairs.length,
		);
		if (after >= 0) return openPass(after);
		props.onScreen("review");
	};
	const back = () => {
		if (place.step > 0) return setPlace({ ...place, step: place.step - 1 });
		if (place.criterion > 0)
			setPlace({ criterion: place.criterion - 1, step: pairs.length - 1 });
	};
	const choose = async (pick: CalibrationLabel) => {
		if (!pair || !criterion) return;
		const was = pair.labels[criterion.name];
		if (was !== pick) {
			const answer = await sendLabel(experiment, {
				id: pair.id,
				criterion: criterion.name,
				pick,
				...(was ? { was } : {}),
			});
			if ("problem" in answer) return setProblem(answer.problem);
			setProblem(undefined);
			props.onView(answer.value);
		}
		forward();
	};
	const confirm = async () => {
		const answer = await sendConfirm(experiment, set.n);
		if ("problem" in answer) return setProblem(answer.problem);
		setProblem(undefined);
		props.onView(answer.value);
		props.onScreen("result");
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
	onKey.current = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTextField(event.target)) return;
		const { key } = event;
		if (screen === "review") {
			if (key === "ArrowLeft" || key === "Escape") {
				setPlace({ criterion: criteria.length - 1, step: pairs.length - 1 });
				props.onScreen("pairs");
			} else if (key === "Enter" && allDone) confirm();
			else return;
			event.preventDefault();
			return;
		}
		const pick = KEYS[key.toLowerCase()];
		if (pick) choose(pick);
		else if (key === "ArrowLeft") back();
		else if (key === "ArrowRight" || key === "Enter") forward();
		else return;
		event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);
	if (!pair || !criterion) return null;
	const { count, of } = set.labelled;
	const head = (
		<Head
			title="Calibration"
			sub={`rubric ${view.rubric}${set.kind === "verify" ? " · verifying" : ""}`}
			onLeft={props.onLeft}
		>
			<span data-testid="calibration-progress">
				{count} of {of}
			</span>
			<div className="cal-bar">
				<i style={{ width: `${(count / Math.max(of, 1)) * 100}%` }} />
			</div>
		</Head>
	);
	const passes = (
		<nav className="cal-chips" aria-label="criteria">
			{criteria.map(({ name, asks }, at) => (
				<button
					type="button"
					key={name}
					title={asks}
					aria-current={
						screen === "pairs" && at === place.criterion ? "true" : undefined
					}
					onClick={() => openPass(at)}
				>
					{name}{" "}
					<span className="cal-faint">
						{doneOn(name)}/{pairs.length}
					</span>
				</button>
			))}
			<button
				type="button"
				aria-current={screen === "review" ? "true" : undefined}
				onClick={() => props.onScreen("review")}
			>
				review
			</button>
		</nav>
	);
	if (screen === "review")
		return (
			<section data-component="CalibrationReview" ref={top}>
				{head}
				{passes}
				<div className="cal-review-wrap">
					<table className="cal-review" data-testid="calibration-review">
						<thead>
							<tr>
								<th>case</th>
								{criteria.map((each) => (
									<th key={each.name} className="c" title={each.asks}>
										{each.name}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{pairs.map((each, at) => (
								<tr key={each.id}>
									<td className="cal-cid">{each.case}</td>
									{criteria.map(({ name }, criterionAt) => (
										<td key={name} className="c">
											<button
												type="button"
												className="cal-pick"
												title="open this question"
												onClick={() => openOn(criterionAt, at)}
											>
												{shortOf(each.labels[name]) ?? "·"}
											</button>
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<div className="cal-foot">
					{set.changes > 0 && (
						<span title="labels changed after they were given; each is kept with its time">
							{set.changes} changed
						</span>
					)}
					{problem && (
						<span className="cal-problem" role="status">
							{problem}
						</span>
					)}
					<button
						type="button"
						className="cal-go"
						data-testid="calibration-confirm"
						disabled={!allDone}
						title={
							allDone
								? "your labels are final once confirmed; then the result"
								: `${of - count} pairs to label`
						}
						onClick={confirm}
					>
						confirm
					</button>
				</div>
			</section>
		);
	const picked = pair.labels[criterion.name];
	return (
		<section data-component="CalibrationLabel" ref={top}>
			{head}
			{passes}
			<PairStrip
				cells={order.map((at) => !!pairs[at]?.labels[criterion.name])}
				current={place.step}
				onOpen={(step) => setPlace({ ...place, step })}
			/>
			<div className="cal-meta">
				<span className="cal-cid" data-testid="calibration-case">
					{pair.case}
				</span>
				<span className="cal-faint">
					{criterion.name} · {place.step + 1} of {pairs.length}
				</span>
				{problem && (
					<span className="cal-problem" role="status">
						not kept: {problem}
					</span>
				)}
			</div>
			<div className="cal-answers">
				{pair.replies.map((reply, side) => (
					<Reply
						key={side === 0 ? "A" : "B"}
						name={side === 0 ? "A" : "B"}
						reply={reply}
					/>
				))}
			</div>
			<div className="cal-question" data-testid="calibration-question">
				<p>
					{criterion.asks}
					{criterion.scale && (
						<span
							className="cal-kbd"
							title={criterion.scale
								.map((line, at) => `${at + 1} ${line}`)
								.join("\n")}
						>
							?
						</span>
					)}
				</p>
				<fieldset className="cal-big" aria-label={criterion.name}>
					{LABELS.map((label) => (
						<button
							type="button"
							key={label}
							aria-pressed={picked === label}
							onClick={() => choose(label)}
						>
							{shortOf(label)}
						</button>
					))}
				</fieldset>
			</div>
			<details className="cal-facts">
				<summary>the case</summary>
				<CaseAsked facts={pair.facts} />
			</details>
			<div className="cal-foot">
				<span className="cal-kbd" title={KEYS_HELP}>
					?
				</span>
				<button
					type="button"
					className="plain"
					disabled={place.step === 0 && place.criterion === 0}
					aria-label="previous"
					onClick={back}
				>
					←
				</button>
				<button
					type="button"
					className="cal-go"
					aria-label="next"
					onClick={forward}
				>
					next
				</button>
			</div>
		</section>
	);
}

/** One cell per question of the criterion, in its order: labelled or not, the current one marked; a click opens it. */
const PairStrip = (props: {
	cells: boolean[];
	current: number;
	onOpen: (step: number) => void;
}) => (
	<nav className="cal-strip" aria-label="pairs" data-testid="calibration-strip">
		{props.cells.map((done, step) => (
			<button
				type="button"
				// biome-ignore lint/suspicious/noArrayIndexKey: the steps keep their order.
				key={step}
				className={[
					"cal-cell",
					done ? "done" : "",
					step === props.current ? "cur" : "",
				]
					.filter(Boolean)
					.join(" ")}
				aria-current={step === props.current ? "true" : undefined}
				title={`${step + 1}${done ? "" : " · to label"}`}
				onClick={() => props.onOpen(step)}
			/>
		))}
	</nav>
);

const Reply = (props: { name: string; reply: BlindReply }) => (
	<div className="cal-ans">
		<h4>{props.name}</h4>
		<div className="cal-text">{props.reply.text}</div>
		{props.reply.translation && (
			<div className="cal-translated">{props.reply.translation}</div>
		)}
	</div>
);

// ── where it stands ──────────────────────────────────────────────────────

const percent = (share: number | undefined) =>
	share === undefined ? "—" : `${Math.round(share * 100)} %`;
const kappaText = (kappa: number) => kappa.toFixed(2);
const dayOf = (at: string) =>
	new Date(at).toLocaleString(undefined, {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});

function Standing(props: {
	view: CalibrationView;
	onLeft: () => void;
	/** Back to the labels of the newest draw, while its words still hold. */
	onEdit?: () => void;
	onDisagreements: (criterion: string) => void;
}) {
	const { view } = props;
	const golden = new Map(
		(view.golden ?? []).map((each) => [each.criterion, each]),
	);
	const untrusted = (view.agreement ?? []).filter(
		({ trust }) => trust === "not trusted",
	).length;
	const due = view.due && (
		<Tag kind="wait" title={view.due}>
			due again
		</Tag>
	);
	if (view.state === "done")
		return (
			<section data-component="CalibrationResult">
				<Head
					title="Calibration"
					sub={`rubric ${view.rubric}${view.set ? ` · ${view.set.labelled.of} pairs · ${dayOf(view.set.at)}` : ""}`}
					onLeft={props.onLeft}
				>
					{props.onEdit && (
						<button
							type="button"
							className="plain cal-edit"
							data-testid="calibration-edit"
							onClick={props.onEdit}
						>
							edit labels
						</button>
					)}
					{due}
					{untrusted ? (
						<Tag kind="bad">
							{untrusted} {untrusted === 1 ? "criterion" : "criteria"} not
							trusted
						</Tag>
					) : (
						<Tag kind="ok">trusted</Tag>
					)}
				</Head>
				<AgreementTable view={view} onDisagreements={props.onDisagreements} />
			</section>
		);
	return (
		<section
			data-component={
				view.state === "skipped" ? "CalibrationSkipped" : "CalibrationNone"
			}
		>
			<Head
				title={`Rubric ${view.rubric}`}
				sub={gradersCountOf(view)}
				onLeft={props.onLeft}
			>
				{due}
				<Tag kind="plain" title="gbench calibrate">
					not calibrated
				</Tag>
			</Head>
			{view.skipped && (
				<p className="cal-quote">
					“{view.skipped.words}” · {dayOf(view.skipped.at)}
				</p>
			)}
			<table className="cal-table" data-component="RubricCalibrationColumn">
				<thead>
					<tr>
						<th>criterion</th>
						<th>grader</th>
						<th>calibration</th>
						{golden.size > 0 && (
							<th
								className="n"
								title="golden samples: graded as expected · within one, of the grades given"
							>
								golden
							</th>
						)}
					</tr>
				</thead>
				<tbody>
					{view.criteria.map((criterion) => (
						<GoldenRows
							key={criterion.name}
							golden={golden.get(criterion.name)}
							isShown={golden.size > 0}
						>
							<td>
								<CriterionName criterion={criterion} />
							</td>
							<td>
								<Tag>{graderWordsOf(criterion.grader)}</Tag>
							</td>
							<td>
								<Tag kind="plain">not calibrated</Tag>
							</td>
						</GoldenRows>
					))}
					{(view.checks ?? []).map((check) => (
						<tr key={check.name}>
							<td>
								<b>{check.name}</b>
								{check.guardrail && (
									<>
										{" "}
										<Tag kind="ghost">guardrail</Tag>
									</>
								)}
							</td>
							<td>
								<Tag kind="ghost">programmatic grader · deterministic</Tag>
							</td>
							<td
								className="cal-cid"
								title="a script grades it: no calibration"
							>
								—
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

/** A criterion's golden figure, `11/12 · 12/12` (matched · within one, of the grades given); `—` when not graded. */
function GoldenCell(props: {
	golden?: GoldenCriterionView;
	isOpen: boolean;
	onToggle: () => void;
}) {
	const { golden } = props;
	if (!golden)
		return (
			<td className="n cal-faint" title="no golden samples graded on it">
				—
			</td>
		);
	const { n, matched, withinOne, split, waiting } = golden.figures;
	return (
		<td className="n">
			<button
				type="button"
				className="cal-link"
				data-testid="calibration-golden"
				aria-expanded={props.isOpen}
				title={`golden samples: ${matched} of ${n} grades as expected, ${withinOne} within one${split ? `; ${split} split` : ""}${waiting ? `; ${waiting} judges still out` : ""}`}
				onClick={(event) => {
					event.stopPropagation();
					props.onToggle();
				}}
			>
				{matched}/{n} · {withinOne}/{n}
			</button>
		</td>
	);
}

/** What a criterion's judges graded otherwise on the golden samples, or split on. */
const GoldenMisses = ({ golden }: { golden: GoldenCriterionView }) =>
	golden.misses.length ? (
		<div className="cal-golden" data-component="GoldenMisses">
			{golden.misses.map((miss) => (
				<div key={miss.sample} className="cal-golden-miss">
					<div className="cal-golden-top">
						<b>{miss.title ?? miss.sample}</b>
						<span className="cal-faint">expected {miss.expected}</span>
						<span>judges {miss.grades.join(" · ") || "—"}</span>
					</div>
					<p className="cal-golden-text">{miss.text}</p>
					{miss.whys.map((why) => (
						<p key={why} className="cal-faint cal-golden-why">
							{why}
						</p>
					))}
				</div>
			))}
		</div>
	) : (
		<p className="cal-faint">every judge gave the grade expected</p>
	);

/** A criterion's row with its golden cell, and its misses below once opened. */
function GoldenRows(props: {
	golden?: GoldenCriterionView;
	isShown: boolean;
	children: React.ReactNode;
}) {
	const [isOpen, setOpen] = useState(false);
	return (
		<>
			<tr>
				{props.children}
				{props.isShown && (
					<GoldenCell
						golden={props.golden}
						isOpen={isOpen}
						onToggle={() => setOpen(!isOpen)}
					/>
				)}
			</tr>
			{isOpen && props.golden && (
				<tr className="cal-detail">
					<td colSpan={4}>
						<GoldenMisses golden={props.golden} />
					</td>
				</tr>
			)}
		</>
	);
}

function AgreementTable(props: {
	view: CalibrationView;
	onDisagreements: (criterion: string) => void;
}) {
	const [opened, setOpened] = useState<string>();
	const [goldenOpen, setGoldenOpen] = useState<string>();
	const goldenBy = new Map(
		(props.view.golden ?? []).map((each) => [each.criterion, each]),
	);
	const disagreeing = new Map(
		(props.view.disagreements ?? []).map(({ criterion, pairs }) => [
			criterion,
			pairs.length,
		]),
	);
	const byName = new Map(props.view.criteria.map((each) => [each.name, each]));
	return (
		<table className="cal-table" data-component="AgreementTable">
			<thead>
				<tr>
					<th>criterion</th>
					<th>grader</th>
					<th className="n" title="same label, of the pairs both labelled">
						agreement
					</th>
					<th
						className="n"
						title="Cohen's κ on A / tie / B, its 95 % range by bootstrap"
					>
						Cohen's κ
					</th>
					{goldenBy.size > 0 && (
						<th
							className="n"
							title="golden samples: graded as expected · within one, of the grades given"
						>
							golden
						</th>
					)}
					<th title={`trusted at κ ≥ ${CALIBRATION_TRUSTED_FROM}`} />
					<th />
					<th className="n" title="pairs you and the grader labelled otherwise">
						disagreements
					</th>
				</tr>
			</thead>
			{(props.view.agreement ?? []).map((row) => {
				const criterion = byName.get(row.criterion);
				const isOpen = opened === row.criterion;
				const isBad = row.trust === "not trusted";
				return (
					<tbody key={row.criterion}>
						<tr
							className={isBad ? "bad cal-row" : "cal-row"}
							onClick={() => setOpened(isOpen ? undefined : row.criterion)}
							aria-expanded={isOpen}
						>
							<td>
								{criterion ? (
									<CriterionName criterion={criterion} />
								) : (
									<b>{row.criterion}</b>
								)}
							</td>
							<td>
								{criterion && <Tag>{graderWordsOf(criterion.grader)}</Tag>}
							</td>
							<td className="n">{percent(row.agreement)}</td>
							{!row.kappaNa ? (
								<td
									className="n"
									title={`95 % range ${kappaText(row.kappaCi[0])}–${kappaText(row.kappaCi[1])}`}
								>
									{kappaText(row.kappa)}{" "}
									<span className="cal-faint">
										{kappaText(row.kappaCi[0])}–{kappaText(row.kappaCi[1])}
									</span>
								</td>
							) : (
								<td className="n" title={row.kappaNa}>
									n/a
								</td>
							)}
							{goldenBy.size > 0 && (
								<GoldenCell
									golden={goldenBy.get(row.criterion)}
									isOpen={goldenOpen === row.criterion}
									onToggle={() =>
										setGoldenOpen(
											goldenOpen === row.criterion ? undefined : row.criterion,
										)
									}
								/>
							)}
							<td>
								<div className={isBad ? "cal-meter low" : "cal-meter"}>
									<i
										style={{
											width: `${Math.max(0, Math.min(1, row.kappa)) * 100}%`,
										}}
									/>
								</div>
							</td>
							<td>
								<Tag
									kind={isBad ? "bad" : "ok"}
									title={
										row.fromRubric
											? `calibrated on rubric ${row.fromRubric}`
											: undefined
									}
								>
									{row.trust}
								</Tag>
							</td>
							<td className="n">
								{disagreeing.get(row.criterion) ? (
									<button
										type="button"
										className="cal-link"
										data-testid="calibration-disagreements-link"
										onClick={(event) => {
											event.stopPropagation();
											props.onDisagreements(row.criterion);
										}}
									>
										{disagreeing.get(row.criterion)}
									</button>
								) : (
									<span className="cal-faint">0</span>
								)}
							</td>
						</tr>
						{isOpen && (
							<tr className="cal-detail">
								<td colSpan={8}>
									<Detail row={row} />
								</td>
							</tr>
						)}
						{goldenOpen === row.criterion && goldenBy.get(row.criterion) && (
							<tr className="cal-detail">
								<td colSpan={8}>
									<GoldenMisses
										golden={goldenBy.get(row.criterion) as GoldenCriterionView}
									/>
								</td>
							</tr>
						)}
					</tbody>
				);
			})}
		</table>
	);
}

/** The confusion table, the agreement without ties, and the two halves. */
const Detail = ({ row }: { row: CriterionAgreement }) => (
	<div className="cal-detail-body" data-component="ConfusionTable">
		<table className="cal-confusion">
			<thead>
				<tr>
					<th title="your label, then the grader's">you \ grader</th>
					{LABELS.map((label) => (
						<th key={label} className="n">
							{label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{LABELS.map((person) => (
					<tr key={person}>
						<th>{person}</th>
						{LABELS.map((grader) => (
							<td key={grader} className={person === grader ? "n same" : "n"}>
								{row.confusion[person][grader]}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
		<dl className="cal-kpis">
			<div>
				<dt title="of the pairs neither called a tie">without ties</dt>
				<dd>{percent(row.agreementNoTies)}</dd>
			</div>
			<div>
				<dt title="pairs drawn by lot">random · {row.half.random.n}</dt>
				<dd>
					{percent(row.half.random.agreement)} · κ{" "}
					{kappaText(row.half.random.kappa)}
				</dd>
			</div>
			<div>
				<dt title="pairs where the judges split">split · {row.half.split.n}</dt>
				<dd>
					{percent(row.half.split.agreement)} · κ{" "}
					{kappaText(row.half.split.kappa)}
				</dd>
			</div>
		</dl>
	</div>
);

/** One criterion's disagreements, read on a phone too: each pair's two replies, both labels, the grader's reason. */
function DisagreementsView(props: {
	view: CalibrationView;
	criterion: string;
	onCriterion: (criterion: string) => void;
	onLeft: () => void;
}) {
	const all = props.view.disagreements ?? [];
	const shown = all.find(({ criterion }) => criterion === props.criterion);
	return (
		<section data-component="DisagreementsView" className="cal-disview">
			<Head
				title={props.criterion}
				sub={`disagreements · ${shown?.pairs.length ?? 0}`}
				onLeft={props.onLeft}
			/>
			{all.length > 1 && (
				<nav className="cal-chips" aria-label="criteria">
					{all.map(({ criterion, pairs }) => (
						<button
							type="button"
							key={criterion}
							aria-current={criterion === props.criterion ? "true" : undefined}
							onClick={() => props.onCriterion(criterion)}
						>
							{criterion} <span className="cal-faint">{pairs.length}</span>
						</button>
					))}
				</nav>
			)}
			{!shown ? (
				<p className="cal-faint">none</p>
			) : (
				shown.pairs.map((pair) => (
					<article key={pair.id} className="cal-dis-card">
						<div className="cal-meta">
							<span className="cal-cid">{pair.case}</span>
							<span>
								you <b>{pair.person === "tie" ? "T" : pair.person}</b> · grader{" "}
								<b>{pair.grader === "tie" ? "T" : pair.grader}</b>
							</span>
						</div>
						<div className="cal-answers">
							{pair.replies.map((reply, side) => (
								<Reply
									key={side === 0 ? "A" : "B"}
									name={side === 0 ? "A" : "B"}
									reply={reply}
								/>
							))}
						</div>
						{pair.why && (
							<p className="cal-why">
								<span className="cal-who">grader:</span> {pair.why}
							</p>
						)}
					</article>
				))
			)}
		</section>
	);
}
