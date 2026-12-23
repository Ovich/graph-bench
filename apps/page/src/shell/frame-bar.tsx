// The bar over the panes, the frame's top-right corner: the project's budget, there and nowhere else
// (sequential-testing#D16).
import type { ProjectSpending } from "@graph-bench/contracts";
import { BudgetLine } from "../cost";

export function FrameBar(props: {
	/** False until the bench's first answer: the corner stays empty while it reads. */
	benchAnswered: boolean;
	spending: ProjectSpending | undefined;
	project: string;
}) {
	return (
		<div className="frame-bar" data-component="FrameBar">
			{props.benchAnswered && (
				<BudgetLine spending={props.spending} project={props.project} />
			)}
		</div>
	);
}
