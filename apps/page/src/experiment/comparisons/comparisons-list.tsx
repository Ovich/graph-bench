// The comparisons of an experiment, newest first: what against what, what it found, what was decided. How sure, how many
// and how long stand in the comparison, one press away. A decision that stands on no comparison has a line of its own.
import type { ExperimentComparisons } from "@graph-bench/contracts";
import { countOf, dollarsOf } from "../../lib/amount-words";
import { ToolRow } from "../../lib/tool-page";
import { RowMoment } from "../idea-parts";
import type { IdeaRow } from "../idea-rows";
import { Decided, Found } from "./comparison-words";
import {
	type ComparisonRow,
	decisionOf,
	judgedByKeyOf,
	nameOf,
	versionOfRow,
} from "./comparisons-reading";
import { type Pointing, pointed } from "./steps-graph";

export function ComparisonsList(props: {
	held: ExperimentComparisons;
	rows: ComparisonRow[];
	versions: IdeaRow[];
	opened?: string;
	pointing: Pointing;
	onOpen: (row: ComparisonRow) => void;
}) {
	const { held, rows, pointing } = props;
	if (rows.length === 0) return <p className="cp-none">None yet.</p>;
	return (
		<div className="cp-list" data-testid="comparisons">
			{rows.map((row) => {
				const { comparison, decision } = row;
				const graphed = comparison?.numbers && comparison.kind !== "same";
				return (
					<div
						key={row.key}
						className="cp-holds"
						{...(graphed ? pointed(pointing, comparison.n) : {})}
					>
						<ToolRow
							className={[
								"cp-item",
								row.key === props.opened && "open",
								comparison && comparison.n === pointing.at && "lit",
							]
								.filter(Boolean)
								.join(" ")}
							address={comparison && `compare:${comparison.n}`}
							expanded={row.key === props.opened}
							testId="comparison-row"
							component="experiment-comparison-row"
							attributes={{ "data-open-key": row.key }}
							onOpen={() => props.onOpen(row)}
						>
							<RowMoment
								at={row.at}
								what={comparison ? "compared" : "decided"}
							/>
							<span className="cp-names">
								<b>{nameOf(held, comparison?.a ?? decision?.version ?? "")}</b>
								{comparison && (
									<span>
										against{" "}
										{comparison.kind === "same"
											? "itself, to check the judge"
											: nameOf(held, comparison.b)}
									</span>
								)}
							</span>
							{comparison ? (
								<Found comparison={comparison} />
							) : (
								<span className="cp-found wide">
									{decision && judgedByKeyOf(held, decision.version)}
								</span>
							)}
							<span className="cp-what">
								{decision && <Decided held={held} decision={decision} />}
								{comparison && <Disagree held={held} version={comparison.a} />}
							</span>
						</ToolRow>
					</div>
				);
			})}
			{held.comparisons.length === 0 && (
				<Unexplained held={held} versions={props.versions} />
			)}
		</div>
	);
}

/** Of what was sent before decisions had to say what they rest on, the part nobody decided or judged anything on. */
function Unexplained(props: {
	held: ExperimentComparisons;
	versions: IdeaRow[];
}) {
	const { held } = props;
	const rows = props.versions.filter((row) => {
		const version = versionOfRow(held, row);
		return (
			row.idea &&
			version &&
			!version.judged &&
			decisionOf(held, version.key) === undefined
		);
	});
	if (rows.length === 0) return null;
	const tries = rows.reduce((sum, row) => sum + row.tryCount, 0);
	const cost = rows.reduce((sum, row) => sum + row.cost, 0);
	return (
		<p className="cp-none">
			{countOf(tries, "try", "tries")} of these, under{" "}
			{countOf(rows.length, "name")}, {dollarsOf(cost)}: what they were for is
			not on record
		</p>
	);
}

function Disagree(props: { held: ExperimentComparisons; version: string }) {
	const version = props.held.versions.find(
		(each) => each.key === props.version,
	);
	const said = new Set(version?.opinions.map((opinion) => opinion.kind));
	return said.size > 1 ? (
		<small className="cp-differ">the peers disagree</small>
	) : null;
}

/** How its comparisons ended, beside the tabs; looks apart, and no check of the judge. */
export function Tally(props: { held: ExperimentComparisons }) {
	const finished = props.held.comparisons.filter(
		(each) => each.numbers && each.kind !== "same",
	);
	const looks = finished.filter((each) => each.kind === "look").length;
	return (
		<span className="cp-tally">
			{(["better", "worse", "not certain"] as const).map((verdict) => {
				const count = finished.filter(
					(each) => each.kind === "full" && each.numbers?.verdict === verdict,
				).length;
				return count ? (
					<span
						key={verdict}
						className={`cp-verdict ${verdict.replace(" ", "-")}`}
					>
						{count} {verdict}
					</span>
				) : null;
			})}
			{looks > 0 && (
				<span className="cp-verdict look">
					{looks} {looks === 1 ? "look" : "looks"}
				</span>
			)}
		</span>
	);
}
