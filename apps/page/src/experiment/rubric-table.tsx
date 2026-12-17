// A rubric as the standard analytic grid, the same in the start page and under a comparison: each LLM-graded criterion
// a row, its levels 1 to 5 the columns; the programmatic graders a table of their own, deterministic; the instructions
// folded. The words a newcomer needs sit on hover.
import {
	CALIBRATION_TRUSTED_FROM,
	type Criterion,
	type RubricWhole,
	type Trust,
	type TrustFigures,
} from "@graph-bench/contracts";
import "./start-page.css";

export const RUBRIC_HELP = {
	pairwise:
		"An LLM reads both versions' answers to a case, blind, and picks the better one while grading this criterion. A judgement: it can vary between runs.",
	single:
		"An LLM grades this criterion alone, each answer on its own. A judgement: it can vary between runs.",
	programmatic:
		"A script passes or fails each answer on a fixed rule. Deterministic: the same answer always gets the same result.",
	guardrail:
		"Guardrail: a version clearly worse on it, case by case, is never better, whatever it wins.",
	agent:
		"The agent marks each answer pass or fail on this rule. A judgement, not deterministic.",
	threshold:
		"A bar each side is read against: met or below. It never blocks a keep.",
} as const;
const HELP = RUBRIC_HELP;

/** Whether a criterion's grader agreed with the person's own labels (criterion-verdicts#D4). */
export const TRUST_HELP: Record<Trust, string> = {
	trusted: "Its grader agreed with your own labels.",
	"not trusted":
		"Its grader disagreed with your own labels: read its figures with care.",
	"not calibrated": "Its grader was not checked against your own labels.",
};

/** The served figures a trust rests on, as 1323: `κ 0.41 (0.18–0.63) on 30 pairs, bar 0.6`; no figure worked out here. */
export const trustFiguresWords = (figures: TrustFigures): string =>
	(figures.kappaNa
		? `κ n/a: ${figures.kappaNa}; on ${figures.n} pairs`
		: `κ ${figures.kappa.toFixed(2)} (${figures.kappaCi[0].toFixed(2)}–${figures.kappaCi[1].toFixed(2)}) on ${figures.n} pairs, bar ${CALIBRATION_TRUSTED_FROM}`) +
	(figures.fromRubric ? `; calibrated on rubric ${figures.fromRubric}` : "");

export const TrustChip = ({
	trust,
	figures,
}: {
	trust: Trust;
	figures?: TrustFigures;
}) => (
	<span
		className={`ev-trust ${trust.replace(" ", "-")}`}
		title={
			figures
				? `${trustFiguresWords(figures)}. ${TRUST_HELP[trust]}`
				: TRUST_HELP[trust]
		}
		data-testid="trust"
	>
		{trust}
	</span>
);

/** The guardrail's mark, as prototype 1323 draws it. */
const Shield = () => (
	<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
		<path
			d="M6 1 10.5 2.8v3c0 2.6-1.9 4.4-4.5 5.2C3.4 10.2 1.5 8.4 1.5 5.8v-3Z"
			fill="currentColor"
		/>
	</svg>
);

export const GuardrailChip = () => (
	<span className="sp-guardrail" title={HELP.guardrail}>
		<Shield />
		guardrail
	</span>
);

/** Deterministic or an LLM's judgement: what the person must see at a glance on every criterion and result; its scale on hover. */
export const GraderTag = (props: {
	grader: "pairwise" | "single" | "programmatic" | "agent";
	scale?: string;
}) => (
	<span
		className={`sp-kind ${props.grader === "programmatic" ? "det" : "llm"}`}
		title={`${HELP[props.grader]}${props.scale ? ` Scale: ${props.scale}.` : ""}`}
	>
		{props.grader === "programmatic"
			? "programmatic grader · deterministic"
			: props.grader === "agent"
				? "agent grader"
				: `LLM grader · ${props.grader}`}
	</span>
);

type Check = RubricWhole["checks"][number];

const LEVELS = [1, 2, 3, 4, 5] as const;

const thresholdWords = (threshold: Criterion["threshold"]) =>
	threshold
		? `bar: ${threshold.min !== undefined ? `≥ ${threshold.min} on ` : ""}${Math.round(threshold.share * 100)} %`
		: undefined;

function CriterionRow({
	criterion,
	trust,
	figures,
}: {
	criterion: Criterion;
	trust?: Trust;
	figures?: TrustFigures;
}) {
	const { name, asks, guardrail, grader, scale, threshold } = criterion;
	const bar = thresholdWords(threshold);
	return (
		<tr
			data-component="rubric-criterion"
			className={guardrail ? "rt-gated" : undefined}
		>
			<th scope="row" className="rt-crit">
				<b>{name}</b>
				<span className="rt-q">{asks}</span>
				<span className="rt-meta">
					<GraderTag
						grader={grader}
						scale={scale ? "anchored 1–5 scale" : "1–10"}
					/>
					{guardrail && <GuardrailChip />}
					{bar && (
						<span className="sp-tag" title={HELP.threshold}>
							{bar}
						</span>
					)}
				</span>
			</th>
			{scale ? (
				LEVELS.map((level) => <td key={level}>{scale[level - 1]}</td>)
			) : (
				<td colSpan={LEVELS.length} className="rt-none">
					1–10, no levels described
				</td>
			)}
			{trust !== undefined && (
				<td className="rt-trust">
					<TrustChip trust={trust} figures={figures} />
				</td>
			)}
		</tr>
	);
}

function CheckRow({ check }: { check: Check }) {
	const { name, passesWhen, guardrail, script, baseline, dryRun, threshold } =
		check;
	const bar = thresholdWords(threshold);
	return (
		<tr
			data-component="rubric-check"
			className={guardrail ? "rt-gated" : undefined}
		>
			<th scope="row" className="rt-crit">
				<b>{name}</b>
				<span className="rt-meta">
					<GraderTag grader={script ? "programmatic" : "agent"} />
					{guardrail && <GuardrailChip />}
					{bar && (
						<span className="sp-tag" title={HELP.threshold}>
							{bar}
						</span>
					)}
				</span>
			</th>
			<td>{passesWhen}</td>
			<td>{script && <code>{script}</code>}</td>
			<td className="rt-fig">
				{baseline && (
					<span title="Its pass rate on the baseline, as the self-check ran it">
						baseline {baseline.count}/{baseline.of}
					</span>
				)}
				{dryRun && (
					<span title="Its pass rates in the last dry run, on answers the cases already held">
						{dryRun.a.name} {dryRun.a.count}/{dryRun.a.of} · {dryRun.b.name}{" "}
						{dryRun.b.count}/{dryRun.b.of}
						{dryRun.guardrail && (
							<b
								className={`sp-guardrail-state ${dryRun.guardrail.replace(" ", "-")}`}
							>
								{" "}
								· guardrail {dryRun.guardrail}
							</b>
						)}
					</span>
				)}
			</td>
		</tr>
	);
}

/** The rubric whole: LLM-graded criteria as a levels grid, then the programmatic graders, then what the LLMs are told. */
export function RubricTable(props: {
	criteria: Criterion[];
	checks: RubricWhole["checks"];
	/** Its text, when it is known here. */
	judge?: { name: string; text?: string };
	/** Each criterion's trust, where a comparison under it said: a column of its own. */
	trust?: Record<string, Trust>;
	/** By criterion, the figures its trust rests on, for the rubric in force. */
	figures?: Record<string, TrustFigures>;
}) {
	const { criteria, checks, judge, trust } = props;
	const isTrustShown = trust !== undefined && Object.keys(trust).length > 0;
	const briefs = criteria.filter((each) => each.brief);
	const figures = checks.some((each) => each.baseline || each.dryRun);
	return (
		<div className="rt" data-component="RubricTable">
			{criteria.length > 0 && (
				<div className="rt-scroll">
					<table className="rt-grid">
						<thead>
							<tr>
								<th scope="col" className="rt-crit">
									LLM-graded <span className="rt-n">{criteria.length}</span>
								</th>
								{LEVELS.map((level) => (
									<th scope="col" key={level} className="rt-lv">
										{level}
									</th>
								))}
								{isTrustShown && (
									<th scope="col" className="rt-lv">
										trust
									</th>
								)}
							</tr>
						</thead>
						<tbody>
							{criteria.map((criterion) => (
								<CriterionRow
									key={criterion.name}
									criterion={criterion}
									trust={
										isTrustShown
											? (trust[criterion.name] ?? "not calibrated")
											: undefined
									}
									figures={props.figures?.[criterion.name]}
								/>
							))}
						</tbody>
					</table>
				</div>
			)}
			{checks.length > 0 && (
				<div className="rt-scroll">
					<table className="rt-checks">
						<thead>
							<tr>
								<th scope="col" className="rt-crit">
									{checks.every((each) => each.script)
										? "Programmatic · deterministic"
										: "Checks"}{" "}
									<span className="rt-n">{checks.length}</span>
								</th>
								<th scope="col">passes when</th>
								<th scope="col">script</th>
								<th scope="col">{figures ? "pass rates" : ""}</th>
							</tr>
						</thead>
						<tbody>
							{checks.map((check) => (
								<CheckRow key={check.name} check={check} />
							))}
						</tbody>
					</table>
				</div>
			)}
			{briefs.map((each) => (
				<details key={each.name} className="sp-brief">
					<summary>{each.name}: what its single grader is told</summary>
					<pre>{each.brief}</pre>
				</details>
			))}
			{judge?.text && (
				<details className="sp-brief" data-component="judge-brief">
					<summary>
						What the pairwise grader is told{" "}
						<span className="rt-n">{judge.name}</span>
					</summary>
					<pre>{judge.text}</pre>
				</details>
			)}
		</div>
	);
}

/** What a rubric holds, counted: `3 deterministic · 5 LLM-graded · 2 guardrails`. */
export function rubricCount(rubric: {
	criteria: Criterion[];
	checks?: { guardrail?: true; script?: string }[];
}): string {
	const checks = rubric.checks ?? [];
	const deterministic = checks.filter((each) => each.script).length;
	const judged = rubric.criteria.length + checks.length - deterministic;
	const guardrails = [...rubric.criteria, ...checks].filter(
		(each) => each.guardrail,
	).length;
	return [
		deterministic && `${deterministic} deterministic`,
		judged && `${judged} LLM-graded`,
		guardrails &&
			`${guardrails} ${guardrails === 1 ? "guardrail" : "guardrails"}`,
	]
		.filter(Boolean)
		.join(" · ");
}
