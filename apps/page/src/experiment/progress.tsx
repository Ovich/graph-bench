// How far what is under way is: the one way any screen says it, a bar and its words.
import type { VersionProgress } from "@graph-bench/contracts";
import type { CSSProperties } from "react";
import "./progress.css";

/** What is under way: a version's replays or judges, or an experiment's setup steps. */
type Doing = Omit<VersionProgress, "doing"> & {
	doing: VersionProgress["doing"] | "setup";
};

export const Progress = ({ doing, done, of }: Doing) => (
	<span
		className="progress"
		data-component="Progress"
		style={{ "--share": `${of ? (100 * done) / of : 0}%` } as CSSProperties}
	>
		<i aria-hidden="true" />
		{doing} {done} of {of}
	</span>
);
