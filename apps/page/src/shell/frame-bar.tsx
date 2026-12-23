// The bar over the panes, the frame's top-right corner: the project's budget, there and nowhere else
// (sequential-testing#D16), its words in the page's one tip.
import type { ProjectSpending } from "@graph-bench/contracts";
import { BudgetWords, budgetCornerWordsOf, budgetLineClassOf } from "../cost";

export function FrameBar(props: {
	/** Absent until the bench's first answer: the corner stays empty while it reads. */
	benchAnswered: boolean;
	spending: ProjectSpending | undefined;
}) {
	const { spending } = props;
	return (
		<div className="frame-bar" data-component="FrameBar">
			{props.benchAnswered && (
				<button
					type="button"
					className={budgetLineClassOf(spending)}
					data-component="BudgetLine"
					aria-label={`Budget: ${budgetCornerWordsOf(spending).words}`}
				>
					<BudgetWords spending={spending} />
				</button>
			)}
		</div>
	);
}
