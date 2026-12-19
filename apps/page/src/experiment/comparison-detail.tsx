// A comparison read in detail (prototype `ComparisonDetail`, depth 2 of the atlas): context first (the experiment, the
// versions, each criterion's verdict with its interval, the decision on the version, the code changed), then the cases
// and their pairs; the pair beside it, the split between them resizable. Read-only (node-replay#D14); Esc goes back.
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	casesText,
	type Decision as DecisionRecord,
	type JudgeStanding,
	judgeText,
	missingText,
	type PairDetail,
	tooFewText,
	tooLongText,
	type VersionDiff,
	type VersionKeep,
	type WinsTiesLosses,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { isTextField } from "../lib/text-field";
import { useRetriedRead } from "../lib/use-read-json";
import { useVersionedRead } from "../lib/versioned-read";
import { CaseList } from "./case-list";
import { DiffBlock, DiffSummary } from "./code-diff";
import { comparisonAddressOf, wizardAddressOf } from "./experiment-places";
import { ColumnHeads, marksColumns } from "./experiments-overview";
import { verdictMarkOf, verdictRangeOf } from "./overview-figures";
import { usePairSplit } from "./pair-split";
import { PairView } from "./pair-view";
import {
	figureWords,
	GraderChip,
	IntervalBar,
	SetTag,
	standingToneOf,
	Tag,
	type TagTone,
} from "./verdict-parts";
import "./comparison-detail.css";

export const comparisonPathOf = (n: number) => `/api/comparisons/${n}`;
const pairPathOf = (n: number, pair: string) =>
	`/api/comparisons/${n}/pairs/${encodeURIComponent(pair)}`;
const diffPathOf = (version: string) =>
	`/api/versions/${encodeURIComponent(version)}/diff`;

const day = (iso: string) =>
	new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const time = (iso: string) =>
	new Date(iso).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	});

/** Judge answers in, of those asked: a comparison is judging until every file is answered. */
export function answersOf(detail: ComparisonDetail): {
	in: number;
	of: number;
} {
	const files = detail.comparison.files;
	return {
		in: files.reduce((sum, file) => sum + file.answered, 0),
		of: files.reduce((sum, file) => sum + file.items, 0),
	};
}

/** The bar above the detail (prototype `LevelBar`): back to the overview, where this is. */
export function LevelBar(props: {
	node?: string;
	experiment: number;
	comparison: number;
	onBack: () => void;
}) {
	return (
		<nav className="lvl" data-component="LevelBar" aria-label="where this is">
			<button
				type="button"
				className="lvl-back"
				title="Esc"
				onClick={props.onBack}
			>
				‹ Overview
			</button>
			{props.node && (
				<>
					<span className="faint">›</span>
					<code>{props.node}</code>
				</>
			)}
			<span className="faint">›</span>
			<b>
				exp:{props.experiment} · compare:{props.comparison}
			</b>
			<span className="lvl-k faint">Esc</span>
		</nav>
	);
}

/** What the column under the header shows: this comparison, or the experiment's versions. */
type HeaderTab = "comparisons" | "versions";

export function ExperimentHeader(props: {
	detail: ComparisonDetail;
	tab: HeaderTab;
	onTab: (tab: HeaderTab) => void;
	/** Opens the rubric that judged this comparison, in the experiment's setup. */
	onRubric?: (n: number) => void;
}) {
	const { experiment, siblings } = props.detail;
	const budget = experiment.mandate?.budget;
	const isRunning = experiment.phase === "running";
	const versions = experiment.versions ?? [];
	const { rubric: n, rubricNow } = props.detail.comparison;
	const rubric = experiment.rubrics.at(n - 1);
	const tabs: {
		tab: HeaderTab;
		words: string;
		count: number;
		title?: string;
	}[] = [
		{ tab: "comparisons", words: "Comparisons", count: siblings.length },
		{
			tab: "versions",
			words: "Versions",
			count: versions.length,
			title: versions
				.map((each) => `${each.name}: ${each.commit.slice(0, 7)}`)
				.join(" · "),
		},
	];
	return (
		<div className="xh" data-component="ExperimentHeader">
			<div className="xh-t">
				<b>{experiment.question}</b>
				<code>{experiment.address}</code>
			</div>
			<div className="xh-m">
				{isRunning ? (
					<Tag tone="wait">
						<span className="xd-dot pulsing" />
						running
					</Tag>
				) : (
					<Tag>{experiment.phase}</Tag>
				)}
				<span>
					<b>{experiment.samples.own + experiment.samples.reused}</b> samples
				</span>
				<span>
					<b>{versions.length}</b>{" "}
					{versions.length === 1 ? "version" : "versions"}
				</span>
				<span>
					<b>{props.detail.siblings.length}</b>{" "}
					{props.detail.siblings.length === 1 ? "comparison" : "comparisons"}
				</span>
				<span title="the experiment's spend, of its budget">
					<b>{dollarsOf(experiment.spent)}</b>
					{budget !== undefined ? ` of ${budgetOf(budget)}` : ""}
				</span>
			</div>
			<div className="tabs" role="tablist" aria-label="the experiment">
				{tabs.map((each) => (
					<button
						type="button"
						role="tab"
						key={each.tab}
						aria-selected={props.tab === each.tab}
						title={each.title}
						onClick={() => props.onTab(each.tab)}
					>
						{each.words} <span>{each.count}</span>
					</button>
				))}
				{rubric && (
					<button
						type="button"
						className="linkish tabs-r"
						data-testid="rubric-link"
						onClick={() => props.onRubric?.(n)}
					>
						rubric {rubricNow > 1 && n} · {rubric.criteria.length}{" "}
						{rubric.criteria.length === 1 ? "criterion" : "criteria"}
						{rubric.judge ? ` · judge ${rubric.judge.name}` : ""}
					</button>
				)}
			</div>
		</div>
	);
}

const DECISION_TONE: Record<DecisionRecord["kind"], TagTone> = {
	keep: "wait",
	confirmed: "ok",
	"not confirmed": "err",
	drop: "plain",
	continue: "plain",
};

/** One criterion's verdict as a mark; its figure in the tooltip. */
function VerdictMark(props: { verdict: CriterionVerdict; than?: string }) {
	const { verdict, than } = props;
	const { mark, tone } = verdictMarkOf(verdict);
	return (
		<span
			className={`xd-mark ${tone}`}
			title={`${verdict.reading}${than ? ` against ${than}` : ""} · ${verdictRangeOf(verdict)}`}
		>
			{mark}
		</span>
	);
}

/** The experiment's versions (the header's Versions tab), in the order they joined: each one's verdicts and decision. */
export function VersionsTab(props: {
	detail: ComparisonDetail;
	onComparison: (n: number) => void;
}) {
	const { siblings, comparison, standings, experiment } = props.detail;
	const readings = [
		...new Set(
			standings.flatMap((each) => each.verdicts.map(({ reading }) => reading)),
		),
	];
	return (
		<div
			className="xo-grp xd-versions"
			style={marksColumns(readings)}
			role="tabpanel"
			data-component="VersionsTab"
		>
			<ColumnHeads columns={readings} after={2} />
			{(experiment.versions ?? []).map((version, at) => {
				const { why, verdicts = [] } = standings[at] ?? {};
				const decision = experiment.decisions.findLast(
					(each) => each.version === version.name,
				);
				return (
					<div
						key={version.name}
						className="xd-version"
						data-testid={`standing-${version.name}`}
					>
						<b>{version.name}</b>
						<code className="faint" title={version.commit}>
							{version.commit.slice(0, 7)}
						</code>
						{readings.map((reading) => {
							const verdict = verdicts.find((each) => each.reading === reading);
							return verdict ? (
								<VerdictMark key={reading} verdict={verdict} />
							) : (
								<span key={reading} />
							);
						})}
						<span>
							{version.original && <Tag>original</Tag>}
							{verdicts.some((each) => each.olderRules) && (
								<Tag>older rules</Tag>
							)}
							{decision && (
								<Tag
									tone={DECISION_TONE[decision.kind]}
									title={decision.words ?? decision.reason}
								>
									{decision.kind}
									{decision.onTuning ? " on tuning" : ""}
								</Tag>
							)}
						</span>
						<div className="xd-version-more">
							<span className="soft xd-versions-why" title={why}>
								{why}
							</span>
							{siblings
								.filter(
									(each) => each.a === version.name || each.b === version.name,
								)
								.map((each) => (
									<button
										type="button"
										key={each.n}
										aria-pressed={each.n === comparison.n}
										title={`${each.a} vs ${each.b}`}
										onClick={() => props.onComparison(each.n)}
									>
										compare:{each.n}
									</button>
								))}
						</div>
					</div>
				);
			})}
		</div>
	);
}

/** The versions compared, and why the second was made. */
function VersionLine(props: { detail: ComparisonDetail }) {
	const { comparison, versions } = props.detail;
	return (
		<div className="vline" data-component="VersionLine">
			<span>{comparison.a}</span>
			<span className="faint">→</span>
			<b>{comparison.b}</b>
			{versions.b?.why && (
				<span className="soft" title={versions.b.why}>
					{versions.b.why}
				</span>
			)}
		</div>
	);
}

/** `Comparison between original and v2`, judging or judged, and the steps to the experiment's other comparisons. */
function ComparisonHead(props: {
	detail: ComparisonDetail;
	onComparison: (n: number) => void;
}) {
	const { comparison, siblings } = props.detail;
	const at = siblings.findIndex((each) => each.n === comparison.n);
	const answers = answersOf(props.detail);
	const isJudging = answers.in < answers.of;
	const tooFew = comparison.verdicts.find(
		(each) =>
			each.grader !== "programmatic" && each.standing === "too few cases",
	);
	const step = (by: number) => siblings[at + by]?.n;
	return (
		<div className="dh" data-component="ComparisonHead">
			<b>
				{comparison.selfCheck
					? `Self-check of ${comparison.a}`
					: `Comparison between ${comparison.a} and ${comparison.b}`}
			</b>
			<SetTag set={comparison.look ? "test" : comparison.isFresh && "fresh"} />
			{isJudging ? (
				<Tag tone="wait" title={`${answers.in} of ${answers.of} answers in`}>
					judging
				</Tag>
			) : !answers.of && tooFew ? (
				<Tag
					tone="wait"
					title={`no judge was asked: ${tooFewText(tooFew.cases, tooFew.n, tooFew.needed)}`}
				>
					too few cases
				</Tag>
			) : (
				<Tag>judged</Tag>
			)}
			{comparison.olderRules && (
				<Tag title={`it stays as it was shown: ${comparison.olderRules}`}>
					older rules
				</Tag>
			)}
			<CodeNotes comparison={comparison} />
			<span className="nav3">
				<button
					type="button"
					aria-label="newer comparison"
					disabled={step(-1) === undefined}
					onClick={() => {
						const n = step(-1);
						if (n !== undefined) props.onComparison(n);
					}}
				>
					‹
				</button>
				<span className="faint">
					{at + 1} of {siblings.length}
				</span>
				<button
					type="button"
					aria-label="older comparison"
					disabled={step(1) === undefined}
					onClick={() => {
						const n = step(1);
						if (n !== undefined) props.onComparison(n);
					}}
				>
					›
				</button>
			</span>
		</div>
	);
}

/**
 * One comparison, one code a version (FIX8): the samples of an older commit it left out, and a comparison drawn before
 * that rule over two commits of one version, said as a warning.
 */
export function CodeNotes(props: { comparison: ComparisonState }) {
	const { olderLeftOut = [], mixedCommits = [] } = props.comparison;
	if (olderLeftOut.length === 0 && mixedCommits.length === 0) return null;
	return (
		<span className="code-notes">
			{olderLeftOut.map((each) => (
				<span
					className="faint"
					data-testid="older-code-left-out"
					key={`${each.version}-${each.commit}`}
					title="a version is compared at its current commit only; its older samples stay in the records"
				>
					{each.version}: {each.samples}{" "}
					{each.samples === 1 ? "sample" : "samples"} of an older commit (
					{each.commit}) left out
				</span>
			))}
			{mixedCommits.map((each) => (
				<span
					className="err-t"
					data-testid="mixed-commits"
					key={each.version}
					title="drawn before one comparison held one code a version: the agent compares again"
				>
					{each.version} mixes commits {each.commits.join(", ")}: two codes
					under one name
				</span>
			))}
		</span>
	);
}

const keepWordsOf = ({ state, onTuning }: VersionKeep): string =>
	state === "to confirm"
		? "unconfirmed"
		: `${state} on the ${onTuning ? "tuning cases" : "test set"}`;

/** The decision on the second version (prototype `Decision`): its keep and where its confirmation stands. */
function Decision(props: { detail: ComparisonDetail }) {
	const { comparison, experiment, standings } = props.detail;
	const worse = Map.groupBy(
		standings.find((each) => each.name === comparison.b)?.worse ?? [],
		(each) => each.reading,
	);
	const keep = experiment.keeps.find((each) => each.version === comparison.b);
	const decided = [...experiment.decisions]
		.reverse()
		.find(
			(each) =>
				each.version === comparison.b &&
				(each.comparison === comparison.n || each.kind !== "keep"),
		);
	if (!keep && !decided) return null;
	const tone =
		keep?.state === "confirmed"
			? "ok"
			: keep?.state === "not confirmed"
				? "err"
				: keep
					? "wait"
					: "plain";
	return (
		<div
			className={`decision ${tone === "ok" && worse.size ? "mixed" : tone}`}
			data-component="Decision"
		>
			<Tag tone={tone}>
				{keep ? `kept · ${keep.state}` : (decided?.kind ?? "")}
			</Tag>
			<span className="faint">
				{keep ? keepWordsOf(keep) : ""}
				{decided ? ` · ${day(decided.at)} ${time(decided.at)}` : ""}
			</span>
			<q>{keep?.reason ?? decided?.reason}</q>
			{keep?.words && (
				<span className="faint found">
					the person: <q>{keep.words}</q>
				</span>
			)}
			{keep?.found && (
				<span className="faint found">
					{/* what got worse has its own line */}
					{keep.found.replace(/; worse: .*$/, "")}
				</span>
			)}
			{worse.size > 0 && (
				<span className="err-t found">
					worse:{" "}
					{[...worse]
						.map(
							([reading, held]) =>
								`${reading} (${held.map((each) => each.on).join(", ")})`,
						)
						.join(", ")}
				</span>
			)}
		</div>
	);
}

/** W·T·L over the pairs; while answers are still out, the answers in as well (what "Answered" said). */
function TallyCell(props: { verdict: CriterionVerdict; wtl?: WinsTiesLosses }) {
	const { answered } = props.verdict;
	const wtl = props.wtl;
	const isRead = wtl && wtl.wins + wtl.ties + wtl.losses > 0;
	const isWaiting = answered.count < answered.of;
	return (
		<td
			className="num"
			title={`wins · ties · losses of the second version over the pairs; ${answered.count} of ${answered.of} judged items answered`}
		>
			{isRead ? `${wtl.wins}·${wtl.ties}·${wtl.losses}` : "–"}
			{isWaiting && (
				<span className="faint range">
					{answered.count}/{answered.of} in
				</span>
			)}
		</td>
	);
}

/** A judge to read with care, against the person's own labels: in words, as a mark would read as the criterion's own. */
const JUDGE_DOUBT = {
	disagrees: "judge unreliable",
	unchecked: "judge not checked",
} as const;

const JudgeDoubt = ({ judge }: { judge: JudgeStanding }) =>
	judge.standing === "agrees" ? null : (
		<span className="xd-judge faint" title={`its judge ${judgeText(judge)}`}>
			{JUDGE_DOUBT[judge.standing]}
		</span>
	);

/** A guardrail as its cases say it; what would breach it in the tooltip. */
function GuardrailTag(props: { verdict: CriterionVerdict }) {
	const { guardrail, moved, breaksFrom, n, olderRules } = props.verdict;
	if (!guardrail) return null;
	return (
		<Tag
			tone={guardrail === "breached" && !olderRules ? "err" : "plain"}
			title={`${moved.down} of ${n} down${breaksFrom ? `; ${breaksFrom} down would breach it` : ""}`}
		>
			{guardrail === "drop not clear"
				? `${moved.down} of ${n} down`
				: guardrail}
		</Tag>
	);
}

function VerdictRow(props: {
	verdict: CriterionVerdict;
	wtl?: WinsTiesLosses;
	beside?: ComparisonState["beside"];
	judge?: JudgeStanding;
}) {
	const { verdict, beside } = props;
	const words = figureWords(verdict);
	const besideVerdict = beside?.verdicts.find(
		(each) => each.reading === verdict.reading,
	);
	return (
		<tr>
			<td title={verdict.reading}>
				{verdict.reading}
				{props.judge && verdict.answered.of > 0 && (
					<JudgeDoubt judge={props.judge} />
				)}
			</td>
			<td>
				<GraderChip grader={verdict.grader} />
			</td>
			<TallyCell verdict={verdict} wtl={props.wtl} />
			<td>
				<div className="wrc">
					<IntervalBar verdict={verdict} />
					<span className="num">
						{words ? words.figure : "–"}{" "}
						{words && <span className="faint range">{words.range}</span>}
					</span>
				</div>
			</td>
			<td>
				<Tag
					tone={standingToneOf(verdict)}
					title={`${verdict.standing} · ${casesText(verdict.cases, verdict.n, verdict.countedBy)}${verdict.standing === "too few cases" ? `, ${verdict.needed} needed for a verdict` : ""}`}
				>
					{verdict.olderRules &&
						["better", "worse"].includes(verdict.standing) &&
						"was "}
					{verdict.standing}
				</Tag>
				{verdict.standing === "better" && (
					<span className="faint xd-beside">
						{verdict.moved.down} of {verdict.n} lost
					</span>
				)}
				{beside && besideVerdict && (
					<span className="faint xd-beside">
						vs {beside.version}{" "}
						<VerdictMark verdict={besideVerdict} than={beside.version} />
					</span>
				)}
			</td>
			<td>
				<GuardrailTag verdict={verdict} />
				{verdict.failsNow && (
					<span
						className="err-t xd-beside"
						title={verdict.failsNow
							.map((each) => `${each.case} ${each.before} → ${each.now}`)
							.join("\n")}
					>
						{verdict.failsNow.length} fail now
					</span>
				)}
			</td>
		</tr>
	);
}

/** Each criterion's verdict (prototype `RubricTable`): the second version against the first, with its 95 % interval. */
function VerdictTable(props: { detail: ComparisonDetail }) {
	const { comparison, experiment } = props.detail;
	if (!comparison.verdicts.length)
		return <p className="faint xd-empty-line">No criterion judged.</p>;
	return (
		<table className="rtab" data-component="RubricTable">
			<caption>
				{experiment.rubric ? "rubric" : ""} · {comparison.b} against{" "}
				{comparison.a}
			</caption>
			<thead>
				<tr>
					<th>Criterion</th>
					<th title="grader: P pairwise, S single, D deterministic" />
					<th className="num">W·T·L</th>
					<th>
						{comparison.b}{" "}
						<span
							className="xd-hint"
							title="win rate (pairwise) or difference (single, checks), with its interval; the line is even"
						>
							?
						</span>
					</th>
					<th>Verdict</th>
					<th>Guardrail</th>
				</tr>
			</thead>
			<tbody>
				{comparison.verdicts.map((verdict) => (
					<VerdictRow
						key={verdict.reading}
						verdict={verdict}
						beside={comparison.beside}
						judge={props.detail.judges?.[verdict.criterion]}
						wtl={
							props.detail.tallies.find(
								(each) => each.reading === verdict.reading,
							)?.wtl
						}
					/>
				))}
			</tbody>
		</table>
	);
}

function Facts(props: { detail: ComparisonDetail }) {
	const { comparison, sentWith } = props.detail;
	const answers = answersOf(props.detail);
	const waiting = comparison.files.filter(
		(file) => file.answered < file.items,
	).length;
	return (
		<div className="facts">
			{waiting > 0 && (
				<span className="wait-t" title="each file waits for a fresh judge">
					{waiting} judge {waiting === 1 ? "file" : "files"} waiting ·{" "}
					{answers.in}/{answers.of} answers in
				</span>
			)}
			{sentWith && (
				<span title="model · effort, from the samples' recorded requests">
					sent with {sentWith.model}
					{sentWith.effort ? ` · ${sentWith.effort}` : ""}
				</span>
			)}
			{comparison.missing?.map((each) => (
				<span
					key={each.who}
					className="wait-t"
					title={[each.why, ...each.cases, ...each.short]
						.filter(Boolean)
						.join("\n")}
				>
					{missingText(each)}
				</span>
			))}
			{comparison.tooLong?.map((each) => (
				<span
					key={each.version}
					className="wait-t"
					title="past the replay's time limit: not counted, though later ones took their place"
				>
					{tooLongText(each)}
				</span>
			))}
			{comparison.failures?.map((each) => (
				<span
					key={each.version}
					className="err-t"
					title={[...new Set(each.why)].join("\n")}
				>
					{each.version} failed {each.failed} of {each.of}
				</span>
			))}
			{comparison.tried !== undefined && (
				<span
					title={
						comparison.byChance &&
						`about ${comparison.byChance} reads better on a criterion by chance`
					}
				>
					{[
						`${comparison.tried} ${comparison.tried === 1 ? "version" : "versions"} tried`,
						comparison.triedSince && `${comparison.triedSince} since`,
						comparison.look && `look ${comparison.look}`,
						comparison.judging && `judging ${comparison.judging}`,
						comparison.isFresh && "fresh tuning samples",
						`${Number((100 * comparison.confidence).toFixed(2))} % intervals`,
					]
						.filter(Boolean)
						.join(" · ")}
				</span>
			)}
			{comparison.leftOut.length > 0 && (
				<span title={comparison.leftOut.map((each) => each.why).join("\n")}>
					{comparison.leftOut.length} left out
				</span>
			)}
			{comparison.checksFailed.length > 0 && (
				<span className="err-t">{comparison.checksFailed.join("; ")}</span>
			)}
		</div>
	);
}

/** The code the second version changed, counted, then whole once read. */
function CodeChange(props: { detail: ComparisonDetail }) {
	const { versions } = props.detail;
	const changed = [versions.b, versions.a].find(
		(each) => each && !each.original,
	);
	const original = [versions.a, versions.b].find((each) => each?.original);
	const reading = useVersionedRead<VersionDiff>(
		changed ? diffPathOf(changed.name) : "",
		changed?.commit ?? "",
	);
	if (!changed) return null;
	const diff = reading && "value" in reading ? reading.value : undefined;
	// the Code block heads with the same count, so the summary stands only while the diff isn't there
	if (diff && diff.files.length > 0) return <DiffBlock diff={diff} />;
	return <DiffSummary version={changed} original={original} />;
}

/** The comparison's column: context first, then the cases. */
export function ComparisonColumn(props: {
	detail: ComparisonDetail;
	pair?: string;
	onComparison: (n: number) => void;
	onPair: (pair: string) => void;
	onRubric?: (n: number) => void;
}) {
	const { detail } = props;
	const [tab, setTab] = useState<HeaderTab>("comparisons");
	const header = (
		<ExperimentHeader
			detail={detail}
			tab={tab}
			onTab={setTab}
			onRubric={props.onRubric}
		/>
	);
	if (tab === "versions")
		return (
			<>
				{header}
				<VersionsTab
					detail={detail}
					onComparison={(n) => {
						setTab("comparisons");
						props.onComparison(n);
					}}
				/>
			</>
		);
	return (
		<>
			{header}
			<VersionLine detail={detail} />
			<ComparisonHead detail={detail} onComparison={props.onComparison} />
			<Decision detail={detail} />
			<VerdictTable detail={detail} />
			<Facts detail={detail} />
			<CodeChange detail={detail} />
			{detail.pairs.length ? (
				<CaseList
					pairs={detail.pairs}
					cases={detail.cases}
					threads={detail.comparison.threads}
					a={detail.comparison.a}
					b={detail.comparison.b}
					shown={props.pair}
					onPair={props.onPair}
				/>
			) : (
				<p className="faint xd-empty-line">
					No pair drawn: the versions share no case with samples yet.
				</p>
			)}
		</>
	);
}

/** No comparison to show: still reading, or none at this number. */
export function ComparisonEmpty(props: {
	comparison: number;
	problem?: string;
	onRetry?: () => void;
}) {
	// GP1 GUI-18: a failed read (not a missing comparison) says so, with a retry
	if (props.problem && !isNotThere(props.problem) && props.onRetry)
		return (
			<ReadProblem
				testId="comparison-problem"
				what={`compare:${props.comparison}`}
				problem={props.problem}
				onRetry={props.onRetry}
			/>
		);
	return (
		<div className="xd-col-empty" data-testid="comparison-empty">
			{props.problem ? (
				<>
					<b>No comparison compare:{props.comparison}</b>
					<span className="faint">
						Ask your agent to compare two versions; each comparison opens from
						the experiments overview.
					</span>
				</>
			) : (
				<span className="faint">Reading compare:{props.comparison}…</span>
			)}
		</div>
	);
}

/** The keys that move through the pairs, as the bottom bar says (GP1, GUI-10): ↓ or j the next, ↑ or k the previous. */
const PAIR_STEP_OF_KEY: Record<string, 1 | -1> = {
	ArrowDown: 1,
	j: 1,
	ArrowUp: -1,
	k: -1,
};

/** The pair a key moves to from `current`, in the list's order; none past either end, or for another key. */
export function pairAfterKey(
	key: string,
	pairs: readonly { id: string }[],
	current: string | undefined,
): string | undefined {
	const step = PAIR_STEP_OF_KEY[key];
	if (!step) return undefined;
	const at = pairs.findIndex((each) => each.id === current);
	return pairs[at + step]?.id;
}

/** The whole screen: the level bar, the comparison, the split line, the pair. */
export function ComparisonScreen(props: {
	experiment: number;
	comparison: number;
	pair?: string;
	liveSeq: number;
	onLab: (address: string) => void;
}) {
	const { experiment, comparison } = props;
	const { reading, retry } = useRetriedRead<ComparisonDetail>(
		comparisonPathOf(comparison),
		props.liveSeq,
	);
	const detail = reading && "value" in reading ? reading.value : undefined;
	const pair = props.pair ?? detail?.pairs[0]?.id;
	const answered = detail ? answersOf(detail).in : 0;
	const pairReading = useVersionedRead<PairDetail>(
		pair ? pairPathOf(comparison, pair) : "",
		`${answered}`,
	);
	const { width, line } = usePairSplit();
	const back = () => props.onLab("");
	const goTo = (n: number, pairId?: string) =>
		props.onLab(
			comparisonAddressOf(detail?.experiment.n ?? experiment, n, pairId),
		);
	const pairs = detail?.pairs;
	const experimentN = detail?.experiment.n ?? experiment;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (isTextField(event.target) || event.metaKey || event.ctrlKey) return;
			if (event.key === "Escape") {
				props.onLab("");
				return;
			}
			const next = pairAfterKey(event.key, pairs ?? [], pair);
			if (!next) return;
			event.preventDefault();
			props.onLab(comparisonAddressOf(experimentN, comparison, next));
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, [props.onLab, pairs, pair, experimentN, comparison]);
	return (
		<div className="xd" data-testid="comparison-screen">
			<LevelBar
				node={detail?.node?.name}
				experiment={detail?.experiment.n ?? experiment}
				comparison={comparison}
				onBack={back}
			/>
			{!detail ? (
				<ComparisonEmpty
					comparison={comparison}
					problem={
						reading && "problem" in reading ? reading.problem : undefined
					}
					onRetry={retry}
				/>
			) : (
				<div
					className="atlas"
					style={
						{
							"--side": `${width}fr`,
							"--rest": `${100 - width}fr`,
						} as React.CSSProperties
					}
				>
					<div className="col" data-component="ComparisonDetail">
						<ComparisonColumn
							detail={detail}
							pair={pair}
							onComparison={(n) => goTo(n)}
							onPair={(id) => goTo(comparison, id)}
							onRubric={(n) => props.onLab(wizardAddressOf(experimentN, n))}
						/>
					</div>
					{/* biome-ignore lint/a11y/useSemanticElements: a draggable separator, not a rule */}
					<div
						className="xd-split-line"
						role="separator"
						tabIndex={0}
						aria-orientation="vertical"
						aria-label="width of the pair"
						aria-valuenow={Math.round(width)}
						aria-valuemin={30}
						aria-valuemax={65}
						title="drag, or ← →; double-click for the width it began with"
						{...line}
					/>
					<div className="col" data-component="PairView">
						{pair ? (
							<PairView
								key={pair}
								pair={
									pairReading && "value" in pairReading
										? pairReading.value
										: undefined
								}
								problem={
									pairReading && "problem" in pairReading
										? pairReading.problem
										: undefined
								}
								a={detail.comparison.a}
								b={detail.comparison.b}
								node={detail.node?.name}
								onSample={props.onLab}
							/>
						) : (
							<div className="xd-col-empty faint">No pair to show.</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
