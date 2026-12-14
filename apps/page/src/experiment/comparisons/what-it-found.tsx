// What a finished comparison found, in the order it is asked about: which is better, where it gained and lost, and how sure
// that is. Every figure has its label beside it, and the label explains it.
import {
	type Comparison,
	type ComparisonNumbers,
	type Count,
	type ExperimentComparisons,
	type GradeStep,
	sharePercent,
	signedGrade,
	type VersionOpinion,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { ShareLine, VerdictWord } from "./comparison-words";
import { nameOf, ORIGINAL } from "./comparisons-reading";
import { RubricSheet } from "./rubric-sheet";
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
export function VerdictHead({ comparison, numbers }: Finished) {
	const { kind, earlier = [], human, casesShared } = comparison;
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
				{grades && grades.cases < cases && (
					<small>
						graded in {grades.cases} of {cases} cases
					</small>
				)}
			</p>
			<Picks comparison={comparison} numbers={numbers} />
			{earlier.length > 0 && (
				<p className="quiet">
					{earlier.length === 1
						? `Second comparison of these two; the first, compare:${earlier[0]?.n}, was ${earlier[0]?.found}.`
						: `Compared before: ${earlier.map(({ n, found }) => `compare:${n} ${found}`).join(", ")}.`}
				</p>
			)}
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
} as const;

function Picks(props: { comparison: Comparison; numbers: ComparisonNumbers }) {
	const { kind, judges } = props.comparison;
	const { verdict, openFor, pairs } = props.numbers;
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
				? "a direction, not a result"
				: openFor
					? `not certain, because ${OPEN_FOR[openFor]}`
					: "too even to say which is better"}
			.
		</p>
	);
}

/** Where it gained and lost: what the judges graded, then what scripts counted. */
export function ByCriterion({ held, comparison, numbers }: Finished) {
	const [rubric, setRubric] = useState<number | "proposed">();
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
							<button
								type="button"
								className="cp-link"
								onClick={() => setRubric(comparison.rubric)}
							>
								by criterion
							</button>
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
						return (
							<tr key={check.name}>
								<th>
									<Explained says={SAYS.scripts}>{check.name}</Explained>{" "}
									<small>script</small>
								</th>
								<td>
									{check.count} of {check.of}
								</td>
								<td>{other && `${other.count} of ${other.of}`}</td>
								<td>{other && apartIn(check, other)}</td>
							</tr>
						);
					})}
				</tbody>
			</table>
			{rubric !== undefined && (
				<RubricSheet held={held} at={rubric} onShow={setRubric} />
			)}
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
/** Two counts beside each other: how many more; or the two shares, where they are not of as many. */
export function apartIn(count: Count, other: Count): string {
	const [share, beside] = [ofAll(count), ofAll(other)];
	if (count.of !== other.of && share !== beside)
		return `${share} against ${beside}`;
	const by = count.of === other.of ? count.count - other.count : 0;
	return by === 0 ? "the same" : `${Math.abs(by)} ${by > 0 ? "more" : "fewer"}`;
}

/** How far to trust it: one line in sight, and opened what that line is made of. */
export function HowSure({ held, comparison, numbers }: Finished) {
	const { kind, judges, failed, replies, againstItself, choseBy } = comparison;
	const { share, words, longer, alike, second, pairs, answersEach } = numbers;
	const isLook = kind === "look";
	const isOpen = numbers.verdict === "not certain";
	const range = `${sharePercent(share.value)}% of picks, somewhere between ${sharePercent(share.low)} and ${sharePercent(share.high)}%`;
	const instructions = held.rubrics.find(
		(each) => each.n === comparison.rubric,
	)?.judge;
	const lines: [label: string, says: string, value: ReactNode][] = [
		[
			"share of picks",
			SAYS.sure,
			<>
				<ShareLine numbers={numbers} /> {sharePercent(share.value)}%, between{" "}
				{sharePercent(share.low)} and {sharePercent(share.high)}; 50 is no
				difference
			</>,
		],
		[
			"by luck",
			SAYS.luck,
			!isLook &&
				(isOpen
					? "equal versions often look this far apart"
					: "two equal versions look this far apart about once in 20"),
		],
		[
			"cases",
			SAYS.cases,
			`${numbers.cases}${answersEach ? `, ${countOf(answersEach, "answer")} each: ` : ", "}${countOf(pairCount(numbers), "pair")}${pairs.noPick ? `, ${pairs.noPick} more with no pick` : ""}`,
		],
		[
			"length",
			SAYS.length,
			`${Math.round(words.a)} words against ${Math.round(words.b)}${longer ? `; the longer won ${ofAll(longer)}` : ""}${alike ? `; where both are about as long, ${sharePercent(alike.share)}% for it on ${countOf(alike.pairs, "pair")}` : ""}`,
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
		["answers", SAYS.fresh, comparison.fresh && "none of them read before"],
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
				<b>how sure is this</b>{" "}
				<span>
					{isLook ? "a look is never sure" : isOpen ? "not yet" : "sure enough"}
					: {range}
				</span>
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
