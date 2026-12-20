// A read of the bench that failed, said in words with what to do next and a retry (GP1 GUI-18): never bare text, never a
// command (the page shows none, the person's rule).
import "./read-problem.css";

/** The bench answered that the thing is not there (`404 …`): a next step, not a retry. */
export const isNotThere = (problem: string): boolean => /^404\b/.test(problem);

const NEXT_STEP =
	"The bench may have stopped or be busy: try again in a moment; if it keeps failing, ask your agent to check the bench.";

export function ReadProblem(props: {
	testId: string;
	/** What could not be read, as the screen names it: `exp:3`, `the experiments`. */
	what: string;
	problem: string;
	onRetry: () => void;
	/** The next step in words, when the screen knows a better one. */
	next?: string;
}) {
	return (
		<div className="read-problem" role="alert" data-testid={props.testId}>
			<b>{props.what} could not be read</b>
			<span className="faint">{props.problem}</span>
			<span>{props.next ?? NEXT_STEP}</span>
			<button
				type="button"
				className="read-retry"
				data-testid="read-retry"
				onClick={props.onRetry}
			>
				try again
			</button>
		</div>
	);
}
