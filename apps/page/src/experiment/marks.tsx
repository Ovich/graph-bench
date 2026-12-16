// The marks of the Experiments page: how many of a version's samples passed a check, and one sample's own mark.
import type { Count } from "./idea-rows";

/** `11/12`; with several graders, whose marks these are. */
export function CheckFigure({ count }: { count: Count | undefined }) {
	// a mark nobody gave is an empty cell: "not graded" beside a check's name reads as a mark
	if (!count?.[1]) return null;
	const [pass, graded, by] = count;
	return (
		<span
			className={by ? "chk-fig named" : "chk-fig"}
			title={by && `the marks of ${by.by}; ${by.others}`}
		>
			<b>{pass}</b>/{graded}
			{by && <small className="chk-by">by {by.by}</small>}
		</span>
	);
}

/** A reply's mark: `✓ short` for a check named, `✓ passed` or `✕ not passed` for the overall one. */
export const markWords = (grade: { check?: string; pass: boolean }): string =>
	grade.check
		? `${grade.pass ? "✓" : "✕"} ${grade.check}`
		: grade.pass
			? "✓ passed"
			: "✕ not passed";
