// A comparison's evidence, one criterion at a time, as the API gives it (criterion-verdicts#D1, D3): the targets first,
// each criterion's win rate with its 95 % CI, its guardrail and whether its grader is trusted. No single pick: the page only
// reads where each interval lies against even; it never counts a win rate itself.
import type {
	Comparison,
	CriterionEvidence,
	Trust,
	TrustFigures,
} from "@graph-bench/contracts";
import { GraderTag, TrustChip } from "../rubric-table";

export type Standing = "better" | "worse" | "same";

/** Where a criterion's interval lies against even: the same rule the CLI's line reads it by. */
export const standingOf = ({
	cases,
	ci95: [low, high],
}: CriterionEvidence): Standing | undefined =>
	!cases ? undefined : low > 0.5 ? "better" : high < 0.5 ? "worse" : "same";

const percent = (share: number) => Math.round(share * 100);

/** The criteria the version targets first, each in the API's order, then the rest. */
export const targetsFirst = (
	evidence: readonly CriterionEvidence[],
	targets: readonly string[] = [],
): CriterionEvidence[] => [
	...targets.flatMap((name) =>
		evidence.filter((each) => each.criterion === name),
	),
	...evidence.filter((each) => !targets.includes(each.criterion)),
];

/** In a few words, for a line in a list: `better on clear · worse on plain`, or `same on all`. */
export function evidenceWords(
	evidence: readonly CriterionEvidence[],
	targets?: readonly string[],
): string {
	const ordered = targetsFirst(evidence, targets);
	const on = (standing: Standing) =>
		ordered.filter((each) => !each.guardrail && standingOf(each) === standing);
	const apart = (["better", "worse"] as const).flatMap((standing) =>
		on(standing).length
			? [
					`${standing} on ${on(standing)
						.map((each) => each.criterion)
						.join(", ")}`,
				]
			: [],
	);
	const breached = evidence.some((each) => each.guardrail === "breached");
	return [
		...(apart.length ? apart : on("same").length ? ["same on all"] : []),
		...(breached ? ["guardrail breached"] : []),
	].join(" · ");
}

/** Its subject the better side, as the CLI says it: `v6 better on clear · original better on plain`, or `same on all`. */
export function betterSideWords(
	evidence: readonly CriterionEvidence[],
	names: { a: string; b: string },
): string {
	const on = (standing: Standing) =>
		evidence
			.filter((each) => !each.guardrail && standingOf(each) === standing)
			.map((each) => each.criterion);
	const sides: [string, string[]][] = [
		[names.a, on("better")],
		[names.b, on("worse")],
	];
	const apart = sides.flatMap(([name, criteria]) =>
		criteria.length ? [`${name} better on ${criteria.join(", ")}`] : [],
	);
	const breached = evidence.some((each) => each.guardrail === "breached");
	return [
		...(apart.length ? apart : on("same").length ? ["same on all"] : []),
		...(breached ? ["guardrail breached"] : []),
	].join(" · ");
}

/** A win rate on a line whose middle is even, its interval drawn round it. */
function RateLine({ evidence }: { evidence: CriterionEvidence }) {
	const {
		winRate,
		ci95: [low, high],
	} = evidence;
	return (
		<span
			className={`cp-share ${standingOf(evidence) ?? "same"}`}
			role="img"
			aria-label={`${percent(winRate)}%, between ${percent(low)} and ${percent(high)}; even is 50%`}
		>
			<u style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />
			<b style={{ left: `${winRate * 100}%` }} />
		</span>
	);
}

/** A guardrail is said in its own state only: never held when it was not checked (v1-F27). */
const GUARD_STATES = ["breached", "not checked", "held"] as const;
const GUARD_WORDS = {
	breached: "guardrail breached",
	"not checked": "not checked",
	held: "held",
} as const;

/** The lead: one chip per criterion, the targets first, then the guardrails' state. */
export function EvidenceLead(props: {
	evidence: readonly CriterionEvidence[];
	targets?: readonly string[];
}) {
	const all = targetsFirst(props.evidence, props.targets);
	// a guardrail says held or breached, never a side better on it
	const ordered = all.filter((each) => !each.guardrail);
	const guarded = all.filter((each) => each.guardrail);
	const guardedNames = guarded.map((each) => each.criterion).join(", ");
	return (
		<p className="ev-lead" data-testid="evidence-line">
			{ordered.map((each) => (
				<span
					key={each.criterion}
					className={`ev-chip ${standingOf(each) ?? "unread"}${props.targets?.includes(each.criterion) ? " target" : ""}`}
					title={`${each.wins} won · ${each.ties} tied · ${each.losses} lost, of ${each.cases} cases`}
				>
					{standingOf(each) ?? "not read"} on <b>{each.criterion}</b>
					{each.cases > 0 && (
						<small>
							{" "}
							{percent(each.winRate)} % ({percent(each.ci95[0])}–
							{percent(each.ci95[1])})
						</small>
					)}
				</span>
			))}
			{GUARD_STATES.map((state) => {
				const on = guarded.filter((each) => each.guardrail === state);
				return on.length ? (
					<span
						key={state}
						className={`ev-guard ${state.replace(" ", "-")}`}
						data-testid="guardrails"
						title={`guardrails: ${guardedNames}`}
					>
						{GUARD_WORDS[state]} on{" "}
						{on.map((each) => each.criterion).join(", ")}
					</span>
				) : null;
			})}
		</p>
	);
}

const GRADER = {
	pairwise: "pairwise",
	single: "single",
	script: "programmatic",
} as const;

/** One row per criterion: its cases won, tied and lost, the win rate and its CI, the guardrail, the trust. */
export function EvidenceRows(props: {
	evidence: readonly CriterionEvidence[];
	targets?: readonly string[];
	/** By criterion, what its trust rests on: given when the comparison is under the rubric in force. */
	figures?: Record<string, TrustFigures>;
}) {
	return (
		<table className="cp-table ev-rows" data-testid="by-criterion">
			<thead>
				<tr>
					<th>criterion</th>
					<th title="Cases won · tied · lost">W · T · L</th>
					<th title="By case, a tie as half; 50 is no difference. The range: its 95 % CI.">
						win rate
					</th>
					<th aria-label="interval" />
					<th aria-label="state" />
				</tr>
			</thead>
			<tbody>
				{targetsFirst(props.evidence, props.targets).map((each) => (
					<tr
						key={each.criterion}
						data-testid="evidence-row"
						className={
							each.guardrail === "breached" ? "guardrail-worse" : undefined
						}
					>
						<th>
							{each.criterion}{" "}
							{props.targets?.includes(each.criterion) && (
								<span
									className="ev-target"
									title="A criterion it was made to improve"
								>
									target
								</span>
							)}{" "}
							<GraderTag grader={GRADER[each.grader]} />
						</th>
						<td>
							{each.wins} · {each.ties} · {each.losses}
						</td>
						<td>
							{each.cases > 0 ? (
								<>
									<b>{percent(each.winRate)} %</b>{" "}
									<small>
										{percent(each.ci95[0])}–{percent(each.ci95[1])}
									</small>
								</>
							) : (
								<span className="faint">no cases</span>
							)}
						</td>
						<td>{each.cases > 0 && <RateLine evidence={each} />}</td>
						<td>
							{each.guardrail && (
								<span
									className={`ev-guard ${each.guardrail.replace(" ", "-")}`}
									title="Guardrail: the version must not be clearly worse on it"
								>
									guardrail {each.guardrail}
								</span>
							)}{" "}
							<TrustChip
								trust={each.trust}
								figures={props.figures?.[each.criterion]}
							/>
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** Each criterion's trust, by name: what the rubric table shows beside it. */
export const trustOf = (
	evidence: readonly CriterionEvidence[] = [],
): Record<string, Trust> =>
	Object.fromEntries(evidence.map((each) => [each.criterion, each.trust]));

/** The criteria the compared version was made to improve, from its `--targets`. */
export const targetsOf = (
	held: { versions: readonly { key: string; targets?: string[] }[] },
	{ a }: { a: string },
): string[] | undefined =>
	held.versions.find((each) => each.key === a)?.targets;

/** A comparison's evidence in a few words, its version's targets first: what stands where a grade step stood. */
export const ComparisonWords = (props: {
	held: { versions: readonly { key: string; targets?: string[] }[] };
	comparison: Pick<Comparison, "a" | "numbers">;
}) =>
	props.comparison.numbers ? (
		<span className="cp-apart" title={props.comparison.numbers.evidenceLine}>
			{props.comparison.numbers.evidenceLine}
		</span>
	) : null;
