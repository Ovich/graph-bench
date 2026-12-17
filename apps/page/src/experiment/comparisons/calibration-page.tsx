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
} from "@graph-bench/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { isTextField } from "../../lib/text-field";
import {
	gradersCountOf,
	graderWordsOf,
	readCalibrationView,
	sendLabel,
} from "./calibration";
import { CaseAsked } from "./case-asked";

const LABELS: readonly CalibrationLabel[] = ["A", "tie", "B"];
const KEYS: Record<string, CalibrationLabel> = { a: "A", t: "tie", b: "B" };
const KEYS_HELP =
	"A · T tie · B, then the next row · ↑ ↓ move · ← → pairs · enter next pair";

interface CalibrationPageProps {
	/** `exp:<n>`. */
	experiment: string;
	/** The bench has something new: another tab may have labelled. */
	liveSeq: number;
	onLeft: () => void;
}

export function CalibrationPage(props: CalibrationPageProps) {
	const { experiment, liveSeq } = props;
	const [view, setView] = useState<CalibrationView>();
	const [problem, setProblem] = useState<string>();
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
	return (
		<div
			className="cal-page"
			data-testid="calibration-page"
			data-component="calibration-page"
		>
			<div className="cal-pane">
				{!view ? (
					<p className="cal-faint">{problem ?? "reading…"}</p>
				) : view.state === "labelling" ? (
					<Labelling
						view={view}
						experiment={experiment}
						onView={setView}
						onLeft={props.onLeft}
					/>
				) : (
					<Standing view={view} onLeft={props.onLeft} />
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

function Labelling(props: {
	view: CalibrationView;
	experiment: string;
	onView: (view: CalibrationView) => void;
	onLeft: () => void;
}) {
	const { view, experiment } = props;
	const set = view.set as NonNullable<CalibrationView["set"]>;
	const { pairs, criteria } = set;
	const isDone = (at: number) =>
		criteria.every(({ name }) => pairs[at]?.labels[name]);
	const [place, setPlace] = useState(() =>
		Math.max(
			0,
			pairs.findIndex((_, at) => !isDone(at)),
		),
	);
	const [row, setRow] = useState(0);
	const [problem, setProblem] = useState<string>();
	const pair = pairs[Math.min(place, pairs.length - 1)];
	const top = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each pair is read from its top.
	useEffect(() => {
		top.current?.scrollIntoView({ block: "start" });
		setRow(0);
	}, [place]);

	const choose = async (criterion: string, pick: CalibrationLabel) => {
		if (!pair) return;
		const was = pair.labels[criterion];
		const answer = await sendLabel(experiment, {
			id: pair.id,
			criterion,
			pick,
			...(was ? { was } : {}),
		});
		if ("problem" in answer) return setProblem(answer.problem);
		setProblem(undefined);
		props.onView(answer.value);
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
	onKey.current = (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTextField(event.target)) return;
		const { key } = event;
		const pick = KEYS[key.toLowerCase()];
		const criterion = criteria[row]?.name;
		if (pick && criterion) {
			choose(criterion, pick);
			setRow(Math.min(row + 1, criteria.length - 1));
		} else if (key === "ArrowDown")
			setRow(Math.min(row + 1, criteria.length - 1));
		else if (key === "ArrowUp") setRow(Math.max(row - 1, 0));
		else if (key === "ArrowLeft") setPlace(Math.max(place - 1, 0));
		else if (key === "ArrowRight" || key === "Enter")
			setPlace(Math.min(place + 1, pairs.length - 1));
		else return;
		event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);
	if (!pair) return null;
	const { count, of } = set.labelled;
	return (
		<section data-component="CalibrationLabel" ref={top}>
			<Head
				title="Calibration"
				sub={`rubric ${view.rubric}${set.kind === "verify" ? ` · verifying ${criteria.map(({ name }) => name).join(", ")}` : ""}`}
				onLeft={props.onLeft}
			>
				<span data-testid="calibration-progress">
					{count} of {of}
				</span>
				<div className="cal-bar">
					<i style={{ width: `${(count / Math.max(of, 1)) * 100}%` }} />
				</div>
			</Head>
			<div className="cal-meta">
				<span className="cal-cid" data-testid="calibration-case">
					{pair.case}
				</span>
				<span className="cal-faint">
					pair {place + 1} of {pairs.length}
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
			<table className="cal-grades">
				<thead>
					<tr>
						<th>better on</th>
						<th />
					</tr>
				</thead>
				<tbody>
					{criteria.map((criterion, at) => (
						<tr
							key={criterion.name}
							className={at === row ? "cur" : undefined}
							onFocus={() => setRow(at)}
						>
							<td className="cal-crit">
								<CriterionName criterion={criterion} />
							</td>
							<td>
								<fieldset className="cal-seg" aria-label={criterion.name}>
									{LABELS.map((label) => (
										<button
											type="button"
											key={label}
											aria-pressed={pair.labels[criterion.name] === label}
											onClick={() => {
												setRow(at);
												choose(criterion.name, label);
											}}
										>
											{label}
										</button>
									))}
								</fieldset>
							</td>
						</tr>
					))}
				</tbody>
			</table>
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
					disabled={place === 0}
					onClick={() => setPlace(place - 1)}
				>
					←
				</button>
				<button
					type="button"
					className="cal-go"
					disabled={place === pairs.length - 1}
					onClick={() => setPlace(place + 1)}
				>
					next
				</button>
			</div>
		</section>
	);
}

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

function Standing(props: { view: CalibrationView; onLeft: () => void }) {
	const { view } = props;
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
				<AgreementTable view={view} />
				{(view.disagreements ?? []).map(({ criterion, pairs }) => (
					<div
						className="cal-dis"
						key={criterion}
						data-component="Disagreements"
					>
						<h3>
							Disagreements on {criterion} · {pairs.length}
						</h3>
						{pairs.map((pair) => (
							<details key={pair.id} className="cal-dis-row">
								<summary>
									<span className="cal-cid">{pair.case}</span>
									<span>
										you <b>{pair.person}</b> · grader <b>{pair.grader}</b>
									</span>
								</summary>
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
										<span className="cal-who">grader {pair.grader}:</span>{" "}
										{pair.why}
									</p>
								)}
							</details>
						))}
					</div>
				))}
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
					</tr>
				</thead>
				<tbody>
					{view.criteria.map((criterion) => (
						<tr key={criterion.name}>
							<td>
								<CriterionName criterion={criterion} />
							</td>
							<td>
								<Tag>{graderWordsOf(criterion.grader)}</Tag>
							</td>
							<td>
								<Tag kind="plain">not calibrated</Tag>
							</td>
						</tr>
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

function AgreementTable(props: { view: CalibrationView }) {
	const [opened, setOpened] = useState<string>();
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
					<th title={`trusted at κ ≥ ${CALIBRATION_TRUSTED_FROM}`} />
					<th />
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
								<Tag kind={isBad ? "bad" : "ok"}>{row.trust}</Tag>
							</td>
						</tr>
						{isOpen && (
							<tr className="cal-detail">
								<td colSpan={6}>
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
