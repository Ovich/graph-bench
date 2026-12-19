// A rubric's criteria in the page's words: each one's grader as its chip, its check said, the node it reads only when the
// rubric reads several. Shown whole as a table: in the setup, or a set of questions unfolded.
import {
	checkParts,
	checkWordsOf,
	type NodesNamed,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { GraderChip, Tag } from "./verdict-parts";

const nodesWords = (nodes: NodesNamed) =>
	nodes === "*" ? "every node" : nodes.join(", ");

/** The nodes a criterion reads: its check's own (`--node`), else its own. */
const readsOf = ({ check, nodes }: RubricCriterion): NodesNamed => {
	const { node } = checkParts(check ?? "");
	return node ? [node] : nodes;
};

const readsSeveral = (criteria: readonly RubricCriterion[]): boolean =>
	new Set(criteria.flatMap(readsOf)).size > 1;

const barWords = ({ threshold }: RubricCriterion) =>
	threshold
		? `${threshold.min ? `${threshold.min}+ on ` : ""}${Math.round(threshold.share * 100)} %`
		: "";

export function RubricTable(props: { criteria: RubricCriterion[] }) {
	const isSeveral = readsSeveral(props.criteria);
	return (
		<table className="xw-tbl xw-rtab" data-component="RubricTable">
			<thead>
				<tr>
					<th>Question</th>
					<th>Answered by</th>
					{isSeveral && <th>Reads</th>}
					<th>Bar</th>
					<th>Guardrail</th>
				</tr>
			</thead>
			<tbody>
				{props.criteria.map((criterion) => (
					<tr className="row" key={criterion.name}>
						<td
							title={criterion.scale
								?.map((line, at) => `${at + 1} ${line}`)
								.join("\n")}
						>
							<b>{criterion.name}</b>
							<span className="xw-asks soft">{criterion.asks}</span>
						</td>
						<td>
							<GraderChip grader={criterion.grader} />{" "}
							{criterion.check && (
								<span className="faint">{checkWordsOf(criterion.check)}</span>
							)}
						</td>
						{isSeveral && (
							<td className="faint">{nodesWords(readsOf(criterion))}</td>
						)}
						<td className="faint">
							{[barWords(criterion), criterion.scale && "1–5 anchored"]
								.filter(Boolean)
								.join(" · ")}
						</td>
						<td>
							{criterion.guardrail && (
								<Tag tone="wait" title={nodesWords(criterion.guardrail)}>
									must not worsen
								</Tag>
							)}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
