// The versions, one line each, the newest sent first: how far each stood from the one it was compared with, never a bare
// grade, what a script counted, and its replies' number. A lab outside any experiment has this list alone.
import type { ExperimentComparisons } from "@graph-bench/contracts";
import { countOf } from "../../lib/amount-words";
import { ToolRow } from "../../lib/tool-page";
import { SentAt } from "../idea-parts";
import { type IdeaRow, newestRoundOf, type RepliesFirst } from "../idea-rows";
import { CheckFigures } from "../marks";
import { Apart } from "./comparison-words";
import { judgedByOf, judgedSoFarOf, versionOfRow } from "./comparisons-reading";

export function VersionsList(props: {
	held?: ExperimentComparisons;
	rows: IdeaRow[];
	checks: string[];
	opened?: string;
	onOpen: (row: IdeaRow, first?: RepliesFirst) => void;
}) {
	const { held } = props;
	return (
		<div className="cp-list versions" data-testid="versions">
			<div className="cp-head">
				<span />
				<span>version</span>
				<span className="cp-step">{held && "against the one to beat"}</span>
				<span>{held && "judged by"}</span>
				<span>{props.checks.length > 0 && "its replies"}</span>
				<span />
			</div>
			{props.rows.map((row) => {
				const version = held && versionOfRow(held, row);
				const comparison = held?.comparisons.find(
					(each) => each.n === version?.comparison,
				);
				const soFar = held && version && judgedSoFarOf(held, version);
				const open = row.key === props.opened;
				return (
					<ToolRow
						key={row.key}
						className={open ? "cp-item open" : "cp-item"}
						address={`v:${newestRoundOf(row).variant}`}
						expanded={open}
						testId="version-row"
						component="experiment-version-row"
						attributes={{ "data-open-key": row.key }}
						onOpen={() => props.onOpen(row)}
					>
						<SentAt at={row.at} rounds={row.rounds} stacked />
						<span className="cp-names">
							<b>{row.title}</b>
							{version && version.key === held?.reference.version && (
								<span>the one to beat</span>
							)}
							{held && version && (
								<span className="cp-judged narrow">
									{judgedByOf(held, version)}
								</span>
							)}
						</span>
						<span className="cp-step">
							<Apart step={comparison?.numbers?.grades} />
						</span>
						<span className="cp-judged">
							{held && version && judgedByOf(held, version)}
							{soFar && (
								<>
									<br />
									{soFar}
								</>
							)}
						</span>
						<span className="cp-counts">
							{props.checks.map((check) =>
								row.counts.get(check)?.[1] ? (
									<span key={check}>
										{check}{" "}
										<CheckFigures check={check} count={row.counts.get(check)} />
									</span>
								) : null,
							)}
						</span>
						<span className="cp-tries">
							{countOf(row.tryCount, "try", "tries")}
							{row.lost > 0 && (
								<button
									type="button"
									className="lost"
									title={`open the ${row.lost} with no reply`}
									onClick={() => props.onOpen(row, { kind: "lost" })}
								>
									{row.lost} no reply
								</button>
							)}
						</span>
					</ToolRow>
				);
			})}
		</div>
	);
}
