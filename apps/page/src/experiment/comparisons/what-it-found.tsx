// What a finished comparison found, in the order it is asked about: which is better, where it gained and lost, and how sure
// that is. Every figure has its label beside it, and the label explains it.
import {
	type Comparison,
	type ComparisonNumbers,
	type Count,
	type ExperimentComparisons,
	type GradeStep,
	type MandateCheck,
	sharePercent,
	signedGrade,
	type VersionOpinion,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Earlier, ShareLine, VerdictWord } from "./comparison-words";
import { nameOf, ORIGINAL } from "./comparisons-reading";
import { useOpenRubric } from "./rubric-line";
import { SAYS } from "./says";
import { numberOf } from "./version-name";

interface Finished {
	held: ExperimentComparisons;
	comparison: Comparison;
	numbers: ComparisonNumbers;
}
const pairCount = ({ pairs }: ComparisonNumbers) =>
	pairs.won + pairs.lost + pairs.tied;

/** Which is better and by how much, then the picks it was read from as a sentence. */
export function VerdictHead({ held, comparison, numbers }: Finished) {
	const inForce = held.rubrics.at(-1)?.n;
	const { kind, human, casesShared } = comparison;
	const { verdict, grades, cases } = numbers;
	// picks and grades may point two ways: then no difference stands beside the word
	const isBy = grades && grades.value > 0 === (verdict === "better");
	return (
		<div className="cp-head" data-testid="verdict">
			<p className="cp-big">
				<Explained says={kind === "look" ? SAYS.look : SAYS[verdict]}>
					<VerdictWord comparison={comparison} />
					{verdict !== "not certain" && isBy && (
						<span className={`cp-verdict ${verdict}`}>
							&nbsp;by {Math.abs(grades.value).toFixed(1)}
						</span>
					)}
				</Explained>
				{cases < casesShared && (
					<span>
						on {cases} of {casesShared} cases
					</span>
				)}
				{grades && (
					<Explained says={SAYS.grades}>
						<b>{grades.a.toFixed(1)}</b> against <b>{grades.b.toFixed(1)}</b> of
						10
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
			</p>
			<Picks comparison={comparison} numbers={numbers} />
			<LeftOut leftOut={comparison.leftOut} />
			<Earlier comparison={comparison} />
			{human?.found && (
				<p data-testid="human-found">
					A human judged {human.judged.count} of them: <b>{human.found.a}</b>{" "}
					for it, <b>{human.found.b}</b> for the other, {human.found.ties} no
					difference; as the judges on {human.found.asJudges.count} of{" "}
					{human.found.asJudges.of}.
				</p>
			)}
		</div>
	);
}

const OPEN_FOR = {
	"few cases": "fewer than 6 cases had a winner",
	"pairs without a pick": "too many pairs have no pick",
	"failed sends": "too many sends failed on one side",
	"samples left out": "too many samples of one side were left out",
} as const;

/** What the agent kept from the judges, beside the verdict: the choice was its own. */
export const LeftOut = ({ leftOut }: Pick<Comparison, "leftOut">) =>
	leftOut ? (
		<p data-testid="left-out">
			Left out: <b>{leftOut.a}</b> of this version's samples, <b>{leftOut.b}</b>{" "}
			of the other's: {leftOut.why.join("; ")}.
		</p>
	) : null;

/** What the picks came to, as a sentence. */
export function Picks(props: {
	comparison: Comparison;
	numbers: ComparisonNumbers;
}) {
	const { kind, judges } = props.comparison;
	const { verdict, found, openFor, pairs } = props.numbers;
	const who = judges.of === 1 ? "One judge" : "The judges";
	const all = (
		<>
			<b>{pairCount(props.numbers)}</b>{" "}
			<Explained says={SAYS.pairs}>pairs</Explained>
		</>
	);
	if (kind === "full" && verdict !== "not certain")
		return (
			<p>
				{who} preferred {verdict === "better" ? "it" : "the other"} in{" "}
				<b>{verdict === "better" ? pairs.won : pairs.lost}</b> of {all}
				{pairs.tied > 0 && `; ${countOf(pairs.tied, "tie")}`}.
			</p>
		);
	return (
		<p>
			{who} preferred it in <b>{pairs.won}</b> of {all}, the other in{" "}
			<b>{pairs.lost}</b>:{" "}
			{kind === "look"
				? found === "leans neither way"
					? "too close for a look"
					: "it leans, and is no result"
				: openFor
					? `not certain, because ${OPEN_FOR[openFor]}`
					: "too even to say which is better"}
			.
		</p>
	);
}

/** Where it gained and lost: what the judges graded, then what scripts counted. */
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
								by criterion
							</Explained>
						</th>
						{column(a)}
						{column(b)}
						<th>
							<Explained says={SAYS.difference}>difference</Explained>
						</th>
					</tr>
				</thead>
				<tbody>
					{numbers.criteria.map((step) => (
						<tr key={step.name}>
							<th>
								<Explained
									says={`${asked?.criteria.find(({ name }) => name === step.name)?.asks ?? ""} The difference lies somewhere between ${signedGrade(step.low)} and ${signedGrade(step.high)}.`}
								>
									{step.name}
								</Explained>
							</th>
							<td>{step.a.toFixed(1)}</td>
							<td>{step.b.toFixed(1)}</td>
							<td>
								<Difference step={step} />
							</td>
						</tr>
					))}
					{checksOf(a).map((check) => {
						const other = checksOf(b).find(({ name }) => name === check.name);
						const rule = props.checks.find(
							({ name, by }) => by === "script" && name === check.name,
						)?.passesWhen;
						return (
							<tr key={check.name}>
								<th>
									<Explained
										says={
											<>
												{rule && <p>Passes: {rule}.</p>}
												{SAYS.scripts}
											</>
										}
									>
										{check.name}
									</Explained>{" "}
									<small>script</small>
								</th>
								<td>
									{check.count} of {check.of}
								</td>
								<td>{other && `${other.count} of ${other.of}`}</td>
								<td>
									{other && (
										<Passing shares={sharesOf(check, other)} isRule={!!rule} />
									)}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
const Difference = ({ step }: { step: GradeStep }) =>
	step.clear ? (
		<b className={step.value > 0 ? "up" : "down"}>{signedGrade(step.value)}</b>
	) : (
		<>{signedGrade(step.value)}, not certain</>
	);

const ofAll = ({ count, of }: Count) => `${sharePercent(count / of)}%`;
/** Of two counts, which may be of more or fewer answers, the share that passes: the other's, then its own. */
export const sharesOf = (count: Count, other: Count): [number, number] => [
	Math.round((100 * other.count) / other.of),
	Math.round((100 * count.count) / count.of),
];
/** Coloured only where the human agreed what passing is. */
function Passing(props: { shares: [number, number]; isRule: boolean }) {
	const [other, own] = props.shares;
	if (other === own) return "the same";
	return (
		<b className={props.isRule ? (own > other ? "up" : "down") : ""}>
			{other}% → {own}%
		</b>
	);
}

/** How far to trust it: one line in sight, and opened what that line is made of. */
export function HowSure({ held, comparison, numbers }: Finished) {
	const { kind, judges, failed, replies, againstItself, choseBy } = comparison;
	const { share, words, longer, alike, second, pairs, answersEach } = numbers;
	// the bench gives `alike` wherever the longer one wins over 60 % and any pair is about as long
	const isLongerAlone = longer && longer.count > 0.6 * longer.of && !alike;
	const isOpen = numbers.verdict === "not certain";
	const isSure =
		kind === "look"
			? "a look: not meant to be"
			: isOpen
				? "not yet"
				: isLongerAlone
					? `sure, but the longer answer won ${ofAll(longer)}`
					: "sure enough";
	const all = pairCount(numbers);
	const byCase = sharePercent(share.value);
	// with ties, or cases of unlike many pairs, the two are not the same figure
	// the count the sentence over it has
	const [picked, part] =
		numbers.verdict === "worse"
			? [pairs.lost, 1 - share.value]
			: [pairs.won, share.value];
	const isOther = Math.round((100 * picked) / all) !== Math.round(100 * part);
	const instructions = held.rubrics.find(
		(each) => each.n === comparison.rubric,
	)?.judge;
	const lines: [label: string, says: string, value: ReactNode][] = [
		[
			"by case",
			SAYS.sure,
			<>
				<ShareLine numbers={numbers} /> {byCase}%, between{" "}
				{sharePercent(share.low)} and {sharePercent(share.high)}
				{isOther &&
					`: every case counts once and a tie as half, so it is not ${picked} of ${all}`}
			</>,
		],
		[
			"cases",
			SAYS.cases,
			`${numbers.cases}${answersEach ? `, ${countOf(answersEach, "answer")} each: ` : ", "}${countOf(pairCount(numbers), "pair")}${pairs.noPick ? `, ${pairs.noPick} more with no pick` : ""}`,
		],
		[
			"length",
			SAYS.length,
			`${Math.round(words.a)} words against ${Math.round(words.b)}${longer ? `; the longer won ${ofAll(longer)}` : ""}${alike ? `; where both are about as long, ${sharePercent(alike.share)}% for it on ${countOf(alike.pairs, "pair")}` : isLongerAlone ? "; no two are about as long, so length alone may explain it" : ""}`,
		],
		[
			"read last",
			SAYS.second,
			second && `the answer read last won ${ofAll(second)}`,
		],
		[
			"no answer",
			SAYS.failed,
			failed.a + failed.b > 0 &&
				`${countOf(failed.a, "send")} of ${numberOf(held, comparison.a)}, ${failed.b} of ${numberOf(held, comparison.b)}: left out`,
		],
		[
			"judges",
			SAYS.judges,
			`${judges.of}, blind, none of them the agent that wrote a version${instructions ? `; instructions ${instructions}` : ""}`,
		],
		[
			"a judge, asked twice",
			SAYS.itself,
			againstItself &&
				`the same pick on ${ofAll(againstItself)} of pairs, compare:${againstItself.n}`,
		],
		[
			"replies",
			SAYS.replies,
			[
				replies && `as ${replies}`,
				comparison.messagesLeftOut > 0 &&
					`${countOf(comparison.messagesLeftOut, "message")} that differ kept from the judges`,
			]
				.filter(Boolean)
				.join("; "),
		],
		[
			"answers",
			SAYS.fresh,
			comparison.fresh && "new: no judge had read them before",
		],
		[
			"chosen by them",
			SAYS.chose,
			choseBy &&
				`${numberOf(held, comparison[choseBy.side])} was kept for these answers, compare:${choseBy.n}`,
		],
	];
	return (
		<details className="cp-sure" data-testid="how-sure">
			<summary>
				<b>how sure is this</b> <span>{isSure}</span>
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
						{by}: <b>{kind}</b>
					</summary>
					<q>{words}</q>
				</details>
			))}
			{kinds.size > 1 && <p className="cp-differ">they disagree</p>}
		</div>
	);
}
