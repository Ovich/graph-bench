// The Calibration screen (node-replay#D14), ported from the tag's calibration page as the person shaped it: blind pairs,
// one criterion per pass, each output read on that criterion's nodes; A / tie / B, prev / next, the pair strip, the review
// grid; labels editable until confirmed. Then per criterion its agreement and κ, trusted from 0.6, and the disagreements.
// The page's one write besides Record: nothing else here writes.
import {
	CALIBRATION_TRUSTED_FROM,
	type CalibrationCriterion,
	type CalibrationLabel,
	type CalibrationView,
	type CriterionAgreement,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { ReadProblem } from "../lib/read-problem";
import { isTextField } from "../lib/text-field";
import { useRetriedRead } from "../lib/use-read-json";
import type { CalibrationPlace } from "./calibration-address";
import {
	back,
	firstPlace,
	forward,
	isAllLabelled,
	type LabellingPlace,
	type LabellingShape,
	openOn,
	openPass,
	ordersOf,
	pairAt,
} from "./calibration-place";
import { calibrationPathOf, sendCalibrationAct } from "./calibration-reads";
import "./calibration-screen.css";
import { Loading } from "../lib/loading";
import { CriterionName, identifierOf } from "./criterion-name";
import { ReadableOutput } from "./readable-output";

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const KEYS: Record<string, CalibrationLabel> = { a: "A", t: "tie", b: "B" };
const KEYS_HELP =
	"Keys: A, T (tie) or B labels the pair and moves on; ← → change criterion. After the last criterion comes the review.";

const shortOf = (label: CalibrationLabel | undefined) =>
	label === "tie" ? "T" : label;

interface CalibrationScreenProps {
	place: CalibrationPlace;
	liveSeq: number;
	onPlace: (place: CalibrationPlace | undefined) => void;
}

export function CalibrationScreen(props: CalibrationScreenProps) {
	const { experiment, disagreements } = props.place;
	const { reading, retry } = useRetriedRead<CalibrationView>(
		calibrationPathOf(experiment),
		props.liveSeq,
	);
	// a label's answer is shown at once, before the next live read
	const [told, setTold] = useState<CalibrationView>();
	const [isEditing, setEditing] = useState(false);
	const read = reading && "value" in reading ? reading.value : undefined;
	const view = told ?? read;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a fresh read replaces what a label told.
	useEffect(() => setTold(undefined), [read]);
	// once labelling, the screen stays on the labels until confirmed: the last label never jumps to the result
	const isLabelling = view?.state === "labelling";
	useEffect(() => {
		if (isLabelling) setEditing(true);
	}, [isLabelling]);
	const onLeft = () => props.onPlace(undefined);
	return (
		<div
			className="cal-page"
			data-testid="calibration-page"
			data-component="CalibrationScreen"
		>
			<div className="cal-pane">
				{!view && reading && "problem" in reading ? (
					<ReadProblem
						testId="calibration-problem"
						what={`exp:${experiment}'s calibration`}
						problem={reading.problem}
						onRetry={retry}
					/>
				) : !view ? (
					<Loading what={`reading exp:${experiment}'s calibration…`} />
				) : disagreements !== undefined ? (
					<DisagreementsView
						view={view}
						criterion={disagreements}
						onCriterion={(criterion) =>
							props.onPlace({ experiment, disagreements: criterion })
						}
						onLeft={() => props.onPlace({ experiment })}
					/>
				) : view.set?.pairs.length &&
					(view.state === "labelling" || isEditing) ? (
					<Labelling
						view={view}
						onView={setTold}
						onLeft={onLeft}
						onDone={() => setEditing(false)}
					/>
				) : (
					<Standing
						view={view}
						onLeft={onLeft}
						onEdit={view.set?.pairs.length ? () => setEditing(true) : undefined}
						onDisagreements={(criterion) =>
							props.onPlace({ experiment, disagreements: criterion })
						}
					/>
				)}
			</div>
		</div>
	);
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
			title="Back"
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

const nodesOf = (criterion: CalibrationCriterion) => criterion.nodes.join(", ");

const NameCell = (props: { criterion: CalibrationCriterion }) => (
	<>
		<b>
			<CriterionName name={props.criterion.name} asked={props.criterion} />
		</b>
		{props.criterion.guardrail && (
			<>
				{" "}
				<Tag kind="ghost">guardrail</Tag>
			</>
		)}
	</>
);

// ── labelling ────────────────────────────────────────────────────────────

/** Labels given over labels asked: every pair on every criterion of the draw, so the head and the passes agree (GP1 GUI-16). */
export function labelsCountOf(set: {
	criteria: readonly { name: string }[];
	pairs: readonly { labels: Partial<Record<string, CalibrationLabel>> }[];
}): { given: number; of: number } {
	const given = set.criteria.reduce(
		(sum, { name }) =>
			sum + set.pairs.filter((each) => each.labels[name]).length,
		0,
	);
	return { given, of: set.criteria.length * set.pairs.length };
}

/** The pairs in the order the first pass walks them: the review grid reads as the labelling did (GP1 GUI-16). */
export const walkOrderOf = (shape: LabellingShape): number[] =>
	shape.orders.get(shape.criteria[0] ?? "") ?? shape.pairs.map((_, at) => at);

/** A pair's case, with the pair's id beside it when another pair of the draw has the same case (GP1 GUI-16). */
function CaseName(props: {
	pair: { id: string; case: string };
	pairs: readonly { case: string }[];
}) {
	const isShared =
		props.pairs.filter((each) => each.case === props.pair.case).length > 1;
	return (
		<>
			{props.pair.case}
			{isShared && (
				<span
					className="cal-pid"
					title="This case appears more than once; the id tells its pairs apart."
				>
					{props.pair.id}
				</span>
			)}
		</>
	);
}

/** The place a draw's labelling starts at, kept per draw across a reload. */
const placeKeyOf = (experiment: number, set: number) =>
	`gbench:calibration:${experiment}:${set}`;
function keptPlace(experiment: number, set: number) {
	try {
		return JSON.parse(
			sessionStorage.getItem(placeKeyOf(experiment, set)) ?? "null",
		) as LabellingPlace | null;
	} catch {
		return null;
	}
}

export function Labelling(props: {
	view: CalibrationView;
	onView: (view: CalibrationView) => void;
	onLeft: () => void;
	onDone: () => void;
	/** Where to open; by default the kept place, else the first pair to label. */
	at?: LabellingPlace;
}) {
	const { view } = props;
	const set = view.set as NonNullable<CalibrationView["set"]>;
	const { pairs, criteria } = set;
	const names = useMemo(() => criteria.map(({ name }) => name), [criteria]);
	const shape: LabellingShape = useMemo(
		() => ({
			criteria: names,
			pairs,
			orders: ordersOf(set.n, names, pairs.length),
		}),
		[names, pairs, set.n],
	);
	const [place, setPlace] = useState<LabellingPlace>(() => {
		const kept =
			typeof sessionStorage === "undefined"
				? null
				: keptPlace(view.experiment, set.n);
		return (
			props.at ??
			(kept && kept.criterion < criteria.length && kept.step < pairs.length
				? kept
				: firstPlace(shape))
		);
	});
	const [problem, setProblem] = useState<string>();
	const top = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each question is read from its top.
	useEffect(() => {
		top.current?.scrollIntoView?.({ block: "start" });
		try {
			sessionStorage.setItem(
				placeKeyOf(view.experiment, set.n),
				JSON.stringify(place),
			);
		} catch {}
	}, [place]);
	const criterion = criteria[place.criterion] ?? criteria[0];
	const pairIndex = pairAt(shape, place) ?? 0;
	const pair = pairs[pairIndex];
	const allDone = isAllLabelled(shape);

	const choose = async (pick: CalibrationLabel) => {
		if (!pair || !criterion) return;
		const was = pair.labels[criterion.name];
		let after = shape;
		if (was !== pick) {
			const answer = await sendCalibrationAct(view.experiment, {
				act: "label",
				id: pair.id,
				criterion: criterion.name,
				pick,
				...(was ? { was } : {}),
			});
			if ("problem" in answer) return setProblem(answer.problem);
			setProblem(undefined);
			props.onView(answer.value);
			after = { ...shape, pairs: answer.value.set?.pairs ?? pairs };
		}
		setPlace(forward(after, place));
	};
	const confirm = async () => {
		const answer = await sendCalibrationAct(view.experiment, {
			act: "confirm",
			n: set.n,
		});
		if ("problem" in answer) return setProblem(answer.problem);
		setProblem(undefined);
		props.onView(answer.value);
		props.onDone();
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
	onKey.current = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTextField(event.target)) return;
		const { key } = event;
		if (place.screen === "review") {
			if (key === "ArrowLeft" || key === "Escape") setPlace(back(shape, place));
			else if (key === "Enter" && allDone) confirm();
			else return;
			event.preventDefault();
			return;
		}
		const pick = KEYS[key.toLowerCase()];
		if (pick) choose(pick);
		else if (key === "ArrowLeft") setPlace(back(shape, place));
		else if (key === "ArrowRight" || key === "Enter")
			setPlace(forward(shape, place));
		else return;
		event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);
	if (!pair || !criterion) return null;
	const { given, of } = labelsCountOf(set);
	const head = (
		<Head
			title="Calibration"
			sub={`exp:${view.experiment}`}
			onLeft={props.onLeft}
		>
			<span
				data-testid="calibration-progress"
				title="Labels given, across all criteria"
			>
				{given} of {of} labels
			</span>
			<div className="cal-bar">
				<i style={{ width: `${(given / Math.max(of, 1)) * 100}%` }} />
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
						place.screen === "pairs" && at === place.criterion
							? "true"
							: undefined
					}
					onClick={() => setPlace(openPass(shape, at))}
				>
					{identifierOf(name)}{" "}
					<span className="cal-faint">
						{pairs.filter((each) => each.labels[name]).length}/{pairs.length}
					</span>
				</button>
			))}
			<button
				type="button"
				aria-current={place.screen === "review" ? "true" : undefined}
				onClick={() => setPlace({ ...place, screen: "review" })}
			>
				review
			</button>
		</nav>
	);
	if (place.screen === "review")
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
							{walkOrderOf(shape).map((at) => {
								const each = pairs[at];
								if (!each) return null;
								return (
									<tr key={each.id}>
										<td className="cal-cid">
											<CaseName pair={each} pairs={pairs} />
										</td>
										{criteria.map(({ name }, criterionAt) => (
											<td key={name} className="c">
												<button
													type="button"
													className="cal-pick"
													title="Open this criterion"
													onClick={() =>
														setPlace(openOn(shape, criterionAt, at))
													}
												>
													{shortOf(each.labels[name]) ?? "·"}
												</button>
											</td>
										))}
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
				<div className="cal-foot">
					{set.changes > 0 && (
						<span title="Labels changed after they were given. Each change is kept with its time.">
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
								? "Once confirmed, your labels are final and the agreement is shown."
								: `${of - given} labels left to give`
						}
						onClick={confirm}
					>
						confirm
					</button>
				</div>
			</section>
		);
	const picked = pair.labels[criterion.name];
	const outputs = pair.outputs[criterion.name] ?? ["", ""];
	return (
		<section data-component="CalibrationLabel" ref={top}>
			{head}
			{passes}
			<nav
				className="cal-strip"
				aria-label="pairs"
				data-testid="calibration-strip"
			>
				{(shape.orders.get(criterion.name) ?? []).map((at, step) => {
					const isDone = !!pairs[at]?.labels[criterion.name];
					return (
						<button
							type="button"
							key={pairs[at]?.id ?? step}
							className={[
								"cal-cell",
								isDone ? "done" : "",
								step === place.step ? "cur" : "",
							]
								.filter(Boolean)
								.join(" ")}
							aria-current={step === place.step ? "true" : undefined}
							title={`Pair ${step + 1}${isDone ? "" : ", not labelled yet"}`}
							onClick={() => setPlace({ ...place, step })}
						/>
					);
				})}
			</nav>
			<div className="cal-meta">
				<span className="cal-cid" data-testid="calibration-case">
					<CaseName pair={pair} pairs={pairs} />
				</span>
				<span className="cal-faint">
					{identifierOf(criterion.name)} · {nodesOf(criterion)} ·{" "}
					{place.step + 1} of {pairs.length}
				</span>
				{problem && (
					<span className="cal-problem" role="status">
						not kept: {problem}
					</span>
				)}
			</div>
			<div className="cal-answers">
				{outputs.map((text, side) => (
					<div className="cal-ans" key={`${pair.id} ${side === 0 ? "A" : "B"}`}>
						<h4>{side === 0 ? "A" : "B"}</h4>
						<Answer text={text} />
					</div>
				))}
			</div>
			{pair.input !== undefined && (
				<details className="cal-input" data-testid="case-input">
					<summary>the case's input</summary>
					<ReadableOutput output={pair.input} name="input" />
				</details>
			)}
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
							scale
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
			<div className="cal-foot">
				<span className="cal-kbd" title={KEYS_HELP}>
					?
				</span>
				<button
					type="button"
					className="plain"
					disabled={place.step === 0 && place.criterion === 0}
					aria-label="previous"
					data-testid="calibration-previous"
					onClick={() => setPlace(back(shape, place))}
				>
					←
				</button>
				<button
					type="button"
					className="cal-go"
					aria-label="next"
					data-testid="calibration-next"
					onClick={() => setPlace(forward(shape, place))}
				>
					next
				</button>
			</div>
		</section>
	);
}

// ── where it stands ──────────────────────────────────────────────────────

const percent = (share: number | undefined) =>
	share === undefined ? "—" : `${Math.round(share * 100)} %`;
const kappaText = (kappa: number) => kappa.toFixed(2);

export function Standing(props: {
	view: CalibrationView;
	onLeft: () => void;
	/** Back to the labels of the newest draw, while unconfirmed and its words still hold. */
	onEdit?: () => void;
	onDisagreements: (criterion: string) => void;
}) {
	const { view } = props;
	const untrusted = (view.agreement ?? []).filter(
		({ trust }) => trust === "not trusted",
	).length;
	const isShort = view.agreement?.some(
		({ trust }) => trust === "too few pairs",
	);
	return (
		<section
			data-component={
				view.state === "done" ? "CalibrationResult" : "CalibrationNone"
			}
		>
			<Head
				title="Calibration"
				sub={`exp:${view.experiment}${view.set ? ` · ${view.set.labelled.of} pairs` : ""}`}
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
				{view.state !== "done" ? (
					<Tag kind="plain">not calibrated</Tag>
				) : untrusted ? (
					<Tag kind="bad">
						{untrusted} {untrusted === 1 ? "criterion" : "criteria"} not trusted
					</Tag>
				) : (
					<Tag kind={isShort ? "wait" : "ok"}>
						{isShort ? "too few pairs" : "trusted"}
					</Tag>
				)}
			</Head>
			{view.state === "done" ? (
				<AgreementTable view={view} onDisagreements={props.onDisagreements} />
			) : (
				<p className="cal-faint">No pairs to label yet.</p>
			)}
		</section>
	);
}

function AgreementTable(props: {
	view: CalibrationView;
	onDisagreements: (criterion: string) => void;
}) {
	const [opened, setOpened] = useState<string>();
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
					<th
						className="n"
						title="How often you and the judge gave the same label"
					>
						agreement
					</th>
					<th
						className="n"
						title="Cohen's κ: agreement beyond chance, with its 95 % confidence interval"
					>
						Cohen's κ
					</th>
					<th title={`Trusted from κ ${CALIBRATION_TRUSTED_FROM}`} />
					<th />
					<th className="n" title="Pairs where you and the judge disagree">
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
									<NameCell criterion={criterion} />
								) : (
									<b>{identifierOf(row.criterion)}</b>
								)}
							</td>
							<td>{criterion && <Tag>LLM grader · {criterion.grader}</Tag>}</td>
							<td className="n">{percent(row.agreement)}</td>
							{!row.kappaNa ? (
								<td
									className="n"
									title={`95 % confidence interval: ${kappaText(row.kappaCi[0])} to ${kappaText(row.kappaCi[1])}`}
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
									kind={isBad ? "bad" : row.trust === "trusted" ? "ok" : "wait"}
									title={`On ${row.n} labelled pairs`}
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
								<td colSpan={7}>
									<Detail row={row} />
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
					<th title="Your labels in rows, the judge's in columns">
						you \ grader
					</th>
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
				<dt title="Agreement on the pairs neither of you called a tie">
					without ties
				</dt>
				<dd>{percent(row.agreementNoTies)}</dd>
			</div>
			<div>
				<dt title="Pairs chosen at random">random · {row.half.random.n}</dt>
				<dd>
					{percent(row.half.random.agreement)} · κ{" "}
					{kappaText(row.half.random.kappa)}
				</dd>
			</div>
			<div>
				<dt title="Pairs where the judges disagreed with each other">
					split · {row.half.split.n}
				</dt>
				<dd>
					{percent(row.half.split.agreement)} · κ{" "}
					{kappaText(row.half.split.kappa)}
				</dd>
			</div>
		</dl>
	</div>
);

/** One of the two outputs, as it is read beside a case: a step's fields each as what it holds, words as they are. */
export function Answer({ text }: { text: string }) {
	const held = fieldsIn(text);
	return held === undefined ? (
		<div className="cal-text">{text}</div>
	) : (
		<ReadableOutput output={held} />
	);
}

/** What an output's text holds when it is a step's output written whole; nothing for a text. */
function fieldsIn(text: string): object | undefined {
	if (!/^\s*[[{]/.test(text)) return undefined;
	try {
		return JSON.parse(text) as object;
	} catch {
		return undefined;
	}
}

/** One criterion's disagreements: each pair's two outputs, both labels, the grader's reason. */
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
				title={identifierOf(props.criterion)}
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
							{identifierOf(criterion)}{" "}
							<span className="cal-faint">{pairs.length}</span>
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
								you <b>{shortOf(pair.person)}</b> · grader{" "}
								<b>{shortOf(pair.grader)}</b>
							</span>
						</div>
						<div className="cal-answers">
							{pair.outputs.map((text, side) => (
								<div className="cal-ans" key={side === 0 ? "A" : "B"}>
									<h4>{side === 0 ? "A" : "B"}</h4>
									<Answer text={text} />
								</div>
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
