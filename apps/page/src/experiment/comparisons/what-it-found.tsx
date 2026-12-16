// What a finished comparison found, in the order it is asked about: which is better, where it gained and lost, and how sure
// that is. Every figure has its label beside it, and the label explains it.
import {
	type Comparison,
	type ComparisonNumbers,
	type Count,
	casesOutOf,
	DECISION_WORDS,
	type ExperimentComparisons,
	type MandateCheck,
	sharePercent,
	signedGrade,
	type VersionOpinion,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import {
	Delta,
	Earlier,
	Picks,
	ShareLine,
	VerdictWord,
} from "./comparison-words";
import { importedWords, nameOf, ORIGINAL } from "./comparisons-reading";
import { useOpenRubric } from "./rubric-line";
import { SAYS } from "./says";
import { numberOf } from "./version-name";

interface Finished {
	held: ExperimentComparisons;
	comparison: Comparison;
	numbers: ComparisonNumbers;
}

/** What it found, how far apart the two are, and the pairs it was read from. */
export function VerdictHead({ held, comparison, numbers }: Finished) {
	const inForce = held.rubrics.at(-1)?.n;
	const { kind, calibration, at } = comparison;
	const { verdict, grades, cases, openFor } = numbers;
	return (
		<div className="cp-head" data-testid="verdict">
			<p className="cp-big">
				<Explained says={kind === "look" ? SAYS.look : SAYS[verdict]}>
					<VerdictWord comparison={comparison} />
				</Explained>
				{grades && (
					<Explained
						says={
							<>
								{SAYS.delta}
								<br />
								{grades.a.toFixed(1)} against {grades.b.toFixed(1)}.
							</>
						}
					>
						<Delta step={grades} verdict={verdict} />
					</Explained>
				)}
				{grades && (
					<span className="cp-of">
						· {grades.a.toFixed(1)} vs {grades.b.toFixed(1)}{" "}
						<small>of 10</small>
					</span>
				)}
				<Explained says={SAYS.pairs}>
					<Picks pairs={numbers.pairs} />
				</Explained>
				{casesOutOf(comparison) && (
					<Explained says={unpairedWords(comparison, cases)}>
						<small>{casesOutOf(comparison)}</small>
					</Explained>
				)}
				{inForce !== undefined && comparison.rubric < inForce && (
					<Explained says={SAYS.older}>
						<small>under rubric {comparison.rubric}</small>
					</Explained>
				)}
				{grades && grades.cases < cases && (
					<small>
						graded in {grades.cases} of {cases} cases
					</small>
				)}
				<small>
					<Moment at={at} what="compared" />
				</small>
			</p>
			{comparison.imported && (
				<p data-testid="imported">
					{importedWords(comparison.imported)}
					{!grades && " · picks only"}
					{/* where its pairs were read both ways round, as the CLI says it on the same line */}
					{numbers.consistency && (
						<>
							{" · "}
							<Explained says={SAYS.consistency}>consistency</Explained>{" "}
							{ofAll(numbers.consistency)}
						</>
					)}
				</p>
			)}
			{openFor && <p>inconclusive because {OPEN_FOR[openFor]}</p>}
			{comparison.leftOut && (
				<p data-testid="left-out">
					left out:{" "}
					{(["a", "b"] as const)
						.filter((side) => comparison.leftOut?.[side])
						.map(
							(side) =>
								`${comparison.leftOut?.[side]} of ${numberOf(held, comparison[side])}`,
						)
						.join(", ")}
					: {comparison.leftOut.why.join("; ")}
				</p>
			)}
			<Earlier comparison={comparison} />
			{calibration?.found && (
				<p data-testid="calibration-found">
					human calibration: {calibration.judged.count} pairs ·{" "}
					{calibration.found.a} W · {calibration.found.b} L ·{" "}
					{calibration.found.ties} T · judge agreement{" "}
					{calibration.found.judgeAgreement.count}/
					{calibration.found.judgeAgreement.of}
				</p>
			)}
		</div>
	);
}

const OPEN_FOR = {
	"few cases": "fewer than 6 cases had a winner",
	"pairs without a pick": "too many pairs have no pick",
	"failed sends": "too many samples failed on one side",
	"samples left out": "too many samples of one side were left out",
} as const;

/** Where it gained and lost: what the judges graded, then what scripts counted. */
/** Which shared cases gave no pick, and why; where the bench cannot name them, how many. */
function unpairedWords(comparison: Comparison, cases: number) {
	const { unpaired, casesShared, casesFresh } = comparison;
	const on = casesFresh ?? casesShared;
	return (
		<>
			<p>
				{casesShared} cases have samples of both
				{casesFresh !== undefined &&
					`; ${casesFresh} of them have fresh ones, which no earlier comparison of the two read`}
				; {cases} of the {on} gave a pick.
			</p>
			{unpaired ? (
				unpaired.map((each) => (
					<p key={each.case}>
						<b>{each.case}</b>: {each.why}
					</p>
				))
			) : (
				<p>
					The other {on - cases}: their samples were left out, failed, or got no
					pick.
				</p>
			)}
		</>
	);
}

export function ByCriterion(
	props: Finished & {
		/** What each is asked to pass, as the human agreed it. */
		checks: MandateCheck[];
	},
) {
	const { held, comparison, numbers } = props;
	const openRubric = useOpenRubric();
	const { a, b } = comparison;
	const asked = held.rubrics.find((each) => each.n === comparison.rubric);
	const checksOf = (key: string) =>
		held.versions.find((version) => version.key === key)?.checks ?? [];
	const checks = checksOf(a).flatMap((check) => {
		const other = checksOf(b).find(({ name }) => name === check.name);
		const rule = props.checks.find(
			({ name, by }) => by === "script" && name === check.name,
		)?.passesWhen;
		return other
			? [{ check, other, rule, shares: sharesOf(check, other) }]
			: [];
	});
	const differ = checks.filter(({ shares }) => shares[0] !== shares[1]);
	const column = (key: string) => (
		<th>
			<Explained
				says={`${key === ORIGINAL ? "The request as it was recorded" : `“${nameOf(held, key)}”`}: its mean grade on each, from 1 to 10.`}
			>
				{numberOf(held, key)}
			</Explained>
		</th>
	);
	return (
		<div className="cp-by">
			<table className="cp-table" data-testid="by-criterion">
				<thead>
					<tr>
						<th>
							<Explained
								says={SAYS.rubric}
								onPress={() => openRubric(comparison.rubric)}
							>
								rubric {comparison.rubric}
							</Explained>
						</th>
						{column(a)}
						{column(b)}
						<th aria-label="difference" />
					</tr>
				</thead>
				<tbody>
					{numbers.criteria.map((step) => (
						<tr key={step.name}>
							<th>
								<Explained
									says={`${asked?.criteria.find(({ name }) => name === step.name)?.asks ?? ""} The difference lies between ${signedGrade(step.low)} and ${signedGrade(step.high)}.`}
								>
									{step.name}
								</Explained>
							</th>
							<td>{step.a.toFixed(1)}</td>
							<td>{step.b.toFixed(1)}</td>
							<td>
								{step.clear ? (
									<Delta step={step} />
								) : (
									<Explained
										says={`n.s., not significant: ${signedGrade(step.value)}. ${SAYS["not certain"]}`}
									>
										<span className="faint">
											{signedGrade(step.value)} n.s.
										</span>
									</Explained>
								)}
							</td>
						</tr>
					))}
					{differ.map(({ check, other, shares, rule }) => (
						<tr key={check.name}>
							<th>
								<Explained
									says={
										<>
											{rule && <p>Passes: {rule}.</p>}
											{SAYS.checks}
										</>
									}
								>
									{check.name}
								</Explained>{" "}
								<small>check</small>
							</th>
							<td>
								{check.count} of {check.of}
							</td>
							<td>
								{other.count} of {other.of}
							</td>
							<td>
								<b className={rule && (shares[1] > shares[0] ? "up" : "down")}>
									{shares[0]}% → {shares[1]}%
								</b>
							</td>
						</tr>
					))}
					{checks.length > differ.length && (
						<tr>
							<th colSpan={3}>
								<Explained says={SAYS.checks}>checks</Explained>
								{differ.length > 0 &&
									`: ${checks
										.filter((each) => !differ.includes(each))
										.map(({ check }) => check.name)
										.join(", ")}`}
							</th>
							<td>equal</td>
						</tr>
					)}
				</tbody>
			</table>
		</div>
	);
}
const ofAll = ({ count, of }: Count) => `${sharePercent(count / of)}%`;
/** Of two counts, which may be of more or fewer answers, the share that passes: the other's, then its own. */
export const sharesOf = (count: Count, other: Count): [number, number] => [
	Math.round((100 * other.count) / other.of),
	Math.round((100 * count.count) / count.of),
];
/** How far to trust it: the win rate in sight, and opened what would make it doubtful. */
export function HowSure({ held, comparison, numbers }: Finished) {
	const { judges, failed, selfCheck, choseBy, messagesLeftOut } = comparison;
	const { share, words, longer, alike, second, pairs, answersEach } = numbers;
	// the bench gives `alike` wherever the longer one wins over 60 % and any pair is about as long
	const isLongerAlone = longer && longer.count > 0.6 * longer.of && !alike;
	const bias = second && second.count / second.of;
	const instructions = held.rubrics.find(
		(each) => each.n === comparison.rubric,
	)?.judge;
	const count = pairs.won + pairs.lost + pairs.tied;
	const lines: [label: string, says: string, value: ReactNode][] = [
		[
			"cases",
			SAYS.cases,
			`${numbers.cases}${answersEach ? `, ${countOf(answersEach, "sample")} each: ` : ", "}${countOf(count, "pair")}${pairs.noPick ? `, ${pairs.noPick} more with no pick` : ""}`,
		],
		[
			"length bias",
			SAYS.length,
			// said only where the longer one wins much more often
			longer &&
				longer.count > 0.6 * longer.of &&
				`${ofAll(longer)}, 50 is none; ${Math.round(words.a)} words against ${Math.round(words.b)}${alike ? `; win rate at equal length ${sharePercent(alike.share)}% (${countOf(alike.pairs, "pair")})` : isLongerAlone ? "; no two are about as long" : ""}`,
		],
		[
			"position bias",
			SAYS.position,
			// said only where the place mattered
			second &&
				bias !== undefined &&
				(bias > 0.6 || bias < 0.4) &&
				`${ofAll(second)}, 50 is none`,
		],
		[
			"failed",
			SAYS.failed,
			failed.a + failed.b > 0 &&
				`${failed.a} of ${numberOf(held, comparison.a)}, ${failed.b} of ${numberOf(held, comparison.b)}: left out`,
		],
		[
			"judges",
			SAYS.judges,
			comparison.imported
				? `${comparison.imported.judge}, judged outside the bench${comparison.imported.blind ? ", blind" : ", not blind"}`
				: `${judges.of}, blind${instructions ? `; instructions ${instructions}` : ""}${messagesLeftOut > 0 ? `; ${countOf(messagesLeftOut, "message")} that differ kept from them` : ""}`,
		],
		[
			"consistency",
			SAYS.consistency,
			// this comparison's own where its pairs were read both ways round, else its judge's newest self-check
			numbers.consistency
				? `${ofAll(numbers.consistency)}, its pairs read both ways round`
				: selfCheck &&
					`${ofAll(selfCheck)}, compare:${selfCheck.n}${selfCheck.share === undefined ? "" : `; win rate ${sharePercent(selfCheck.share)}%, near 50 is good`}`,
		],
		[
			"chosen by them",
			SAYS.chose,
			choseBy &&
				`${numberOf(held, comparison[choseBy.side])} was kept for these samples, compare:${choseBy.n}`,
		],
	];
	return (
		<details className="cp-sure" data-testid="how-sure">
			<summary>
				<Explained says={SAYS.winRate}>win rate</Explained>{" "}
				<b>{sharePercent(share.value)}%</b>{" "}
				<span>
					95% CI {sharePercent(share.low)}–{sharePercent(share.high)}
					{isLongerAlone && `, length bias ${ofAll(longer)}`}
				</span>{" "}
				<ShareLine numbers={numbers} />
			</summary>
			<dl>
				{lines
					.filter(([, , value]) => value)
					.map(([label, says, value]) => (
						<div key={label}>
							<dt>
								<Explained says={says}>{label}</Explained>
							</dt>
							<dd>{value}</dd>
						</div>
					))}
			</dl>
		</details>
	);
}

/** What others than the judges say of the version, each in their own words: one press. */
export function Peers({ opinions }: { opinions: VersionOpinion[] }) {
	const kinds = new Set(opinions.map((opinion) => opinion.kind));
	return opinions.length === 0 ? null : (
		<div className="cp-peers">
			{opinions.map(({ by, kind, words, at }) => (
				<details key={`${by}${at}`}>
					<summary>
						{by}: <b>{DECISION_WORDS[kind]}</b>
					</summary>
					<q>{words}</q>
				</details>
			))}
			{kinds.size > 1 && <p className="cp-differ">they disagree</p>}
		</div>
	);
}
