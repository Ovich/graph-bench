// A version's targets (criterion-verdicts#D3): the criteria it was made to improve, named by the agent with `--targets`,
// never guessed. They lead its evidence line, and a keep is confirmed when they held up and the guardrails held.
import type { VersionKey } from "@graph-bench/contracts";
import type { ExperimentContext } from "./experiment-rounds";

/** What a `targets` event holds. */
export interface TargetsSaid {
	version: VersionKey;
	targets: string[];
}

const targetsSaidOf = (text: string | undefined): TargetsSaid | undefined => {
	try {
		const said = JSON.parse(text ?? "") as Partial<TargetsSaid>;
		return typeof said.version === "string" && Array.isArray(said.targets)
			? { version: said.version, targets: said.targets.map(String) }
			: undefined;
	} catch {
		return undefined;
	}
};

/** The criteria a version targets, as last named; none when never named. */
export function targetsOf(
	context: ExperimentContext,
	experiment: number,
	version: VersionKey,
): string[] {
	const said = context.records.experimentEvents
		.of(experiment)
		.filter((event) => event.kind === "targets")
		.map((event) => targetsSaidOf(event.text))
		.findLast((each) => each?.version === version);
	return said?.targets ?? [];
}
