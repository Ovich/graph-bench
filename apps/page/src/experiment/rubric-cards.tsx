// A rubric as cards, the same in the start page and under a comparison: each judged criterion with who grades it, its
// scale and gate; each check with its rule; the judge's instructions folded. The words a newcomer needs sit on hover.
import type { Criterion, RubricWhole } from "@graph-bench/contracts";
import "./start-page.css";

export const RUBRIC_HELP = {
	judges:
		"Language models that compare a new version's answers with the current ones, blind, on each question.",
	own: "A judge of its own grades this question alone, each answer on its own.",
	code: "A small script that passes or fails each answer on a fixed rule.",
	agent: "The agent marks each answer pass or fail on this rule.",
	gate: "Must not get worse: a version clearly worse on it is never better, whatever it wins.",
} as const;
const HELP = RUBRIC_HELP;

const Term = (props: { help: string; children: React.ReactNode }) => (
	<span className="sp-term" title={props.help}>
		{props.children}
	</span>
);

export const GateChip = () => (
	<span className="sp-gate" title={HELP.gate}>
		<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
			<path
				d="M6 1 10.5 2.8v3c0 2.6-1.9 4.4-4.5 5.2C3.4 10.2 1.5 8.4 1.5 5.8v-3Z"
				fill="currentColor"
			/>
		</svg>
		must not get worse
	</span>
);

type Whole = RubricWhole;

/** A criterion as a card: its name, a gate marked, who grades it; its question; its levels folded; a script's rule. */
function CriterionCard(props: {
	name: string;
	asks: string;
	grader: string;
	graderHelp: string;
	gate?: true;
	script?: string;
	baseline?: Whole["checks"][number]["baseline"];
	dryRun?: Whole["checks"][number]["dryRun"];
	/** Its anchors, grade 1 first. */
	anchors?: string[];
	/** What its own judge is told beside the question. */
	brief?: string;
}) {
	const { baseline, dryRun, anchors, brief } = props;
	return (
		<li
			className={`sp-card${props.gate ? " gated" : ""}`}
			data-component="criterion-card"
		>
			<div className="sp-card-head">
				<b>{props.name}</b>
				{props.gate && <GateChip />}
				<span className="sp-tag" title={props.graderHelp}>
					{props.grader}
				</span>
			</div>
			<p>{props.asks}</p>
			{anchors && (
				<details className="sp-fold">
					<summary>1 to {anchors.length}</summary>
					<ol>
						{anchors.map((line) => (
							<li key={line}>{line}</li>
						))}
					</ol>
				</details>
			)}
			{brief && (
				<details className="sp-fold">
					<summary>its judge is told</summary>
					<p>{brief}</p>
				</details>
			)}
			{(props.script || baseline || dryRun) && (
				<div className="sp-card-foot">
					{props.script && <code>{props.script}</code>}
					{baseline && (
						<span title="Its pass rate on the baseline, as the self-check ran it">
							baseline {baseline.count}/{baseline.of}
						</span>
					)}
					{dryRun && (
						<span title="Its pass rates in the last dry run, on answers the cases already held">
							dry run: {dryRun.a.name} {dryRun.a.count}/{dryRun.a.of} ·{" "}
							{dryRun.b.name} {dryRun.b.count}/{dryRun.b.of}
							{dryRun.gate && (
								<b className={`sp-gate-state ${dryRun.gate.replace(" ", "-")}`}>
									{" "}
									· {dryRun.gate}
								</b>
							)}
						</span>
					)}
				</div>
			)}
		</li>
	);
}

/** Judged criteria, then checks, then the judge's instructions folded. */
export function RubricCards(props: {
	criteria: Criterion[];
	checks: Whole["checks"];
	/** Its text, when it is known here. */
	judge?: { name: string; text?: string };
}) {
	const { criteria, checks, judge } = props;
	return (
		<>
			<h4 className="sp-subhead">
				<Term help={HELP.judges}>Graded by AI judges</Term>{" "}
				<span>{criteria.length}</span>
			</h4>
			<ul className="sp-cards">
				{criteria.map(({ name, asks, gate, own, scale, brief }) => (
					<CriterionCard
						key={name}
						name={name}
						asks={asks}
						grader={`${own ? "own AI judge" : "AI judge"} · 1–${scale ? scale.length : 10}`}
						graderHelp={own ? HELP.own : HELP.judges}
						{...(gate ? { gate } : {})}
						{...(scale ? { anchors: scale } : {})}
						{...(brief ? { brief } : {})}
					/>
				))}
			</ul>
			{checks.length > 0 && (
				<>
					<h4 className="sp-subhead">
						<Term help={HELP.code}>Checked by code</Term>{" "}
						<span>{checks.length}</span>
					</h4>
					<ul className="sp-cards">
						{checks.map(
							({ name, passesWhen, gate, script, baseline, dryRun }) => (
								<CriterionCard
									key={name}
									name={name}
									asks={passesWhen}
									grader={`${script ? "code check" : "agent check"} · pass/fail`}
									graderHelp={script ? HELP.code : HELP.agent}
									{...(gate ? { gate } : {})}
									{...(script ? { script } : {})}
									{...(baseline ? { baseline } : {})}
									{...(dryRun ? { dryRun } : {})}
								/>
							),
						)}
					</ul>
				</>
			)}
			{judge?.text && (
				<details className="sp-brief" data-component="judge-brief">
					<summary>Judge's instructions</summary>
					<pre>{judge.text}</pre>
				</details>
			)}
		</>
	);
}

/** What a rubric holds, counted: `5 judged · 3 checks · 2 gates`. */
export function rubricCount(rubric: {
	criteria: Criterion[];
	checks?: { gate?: true }[];
}): string {
	const checks = rubric.checks ?? [];
	const gates = [...rubric.criteria, ...checks].filter(
		(each) => each.gate,
	).length;
	return [
		`${rubric.criteria.length} judged`,
		checks.length &&
			`${checks.length} ${checks.length === 1 ? "check" : "checks"}`,
		gates && `${gates} ${gates === 1 ? "gate" : "gates"}`,
	]
		.filter(Boolean)
		.join(" · ");
}
