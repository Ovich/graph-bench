// Under a version's cases, the rest of the experiment's: a dashed line each, so that whoever
// looks sees what is there and wasn't run (runs-cases-waves#D28, #D33).
import type { UntriedCase } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { CopyForAgent } from "./agent-ask";
import { UntriedCaseRow } from "./case-grid";

/** From so many cases on, more of them is no longer the first thing to do. */
const FIRST_WAVE = 6;
/** The nearest to a result first: those the original is judged on, those it ran on, those just recorded. */
const NEAREST: UntriedCase["original"][] = ["judged", "replayed", undefined];

export function CasesUntried(props: {
	version: string;
	untried: readonly Pick<UntriedCase, "case" | "recorded" | "original">[];
	/** How many it was tried on. */
	tried: number;
	isEnded: boolean;
	/** What to say to the agent for the rest of them. */
	ask?: string | undefined;
}) {
	const not =
		props.version === "original"
			? "not replayed"
			: `not tried by ${props.version}`;
	const isNext = !props.isEnded && props.tried < FIRST_WAVE;
	const words = `${countOf(props.untried.length, "case")} ${not}`;
	return (
		<>
			<h4 className="wave-band" data-component="CasesUntried">
				{isNext ? `Next: ${words} yet` : words}
				{props.ask && <CopyForAgent sentence={props.ask} />}
			</h4>
			{NEAREST.flatMap((state) =>
				props.untried
					.filter(({ original }) => original === state)
					.map(({ case: name, recorded }) => (
						<UntriedCaseRow
							key={name}
							name={name}
							recorded={recorded}
							not={props.version === "original" ? `${not} yet` : not}
							original={state}
						/>
					)),
			)}
		</>
	);
}
