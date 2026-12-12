// The Experiments screen's left panel (ideas-and-judge#1265): where to go, nothing to read. The Overview, then one line
// per idea, newest first: its mark, the name of its first case, its time.
import type { ExperimentIdea } from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { IdeaMark } from "./idea-parts";

export function ExperimentNav(props: {
	ideas: ExperimentIdea[];
	opened?: ExperimentIdea;
	onOverview: () => void;
	onOpen: (idea: ExperimentIdea) => void;
}) {
	return (
		<nav className="xnav" aria-label="ideas" data-component="experiment-steps">
			<button
				type="button"
				className={props.opened ? "xrow xall" : "xrow xall on"}
				aria-current={!props.opened}
				data-testid="overview-link"
				data-component="experiment-overview-link"
				onClick={props.onOverview}
			>
				<span>Overview</span>
				<time>{props.ideas.length}</time>
			</button>
			{props.ideas.map((idea) => {
				const on = idea === props.opened;
				const name = idea.cases[0]?.variant;
				return (
					<button
						type="button"
						key={name}
						className={on ? "xrow on" : "xrow"}
						aria-current={on}
						data-testid="idea-row"
						data-idea={name}
						data-component="experiment-idea-row"
						onClick={() => props.onOpen(idea)}
					>
						<span className="xmark">
							<IdeaMark idea={idea} />
						</span>
						<span className="xname" title={name}>
							{name}
						</span>
						<time>{localTimeOf(idea.at, "minutes")}</time>
					</button>
				);
			})}
		</nav>
	);
}
