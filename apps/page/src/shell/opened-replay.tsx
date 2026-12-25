// A replay of an experiment, at its own address (`exp:12/late/v3/1`): what it did is a run's, so the Runs page shows it,
// alone. Its graph is read first: a run is named by it.
import {
	type RangeAnswerOf,
	type RangeRun,
	replayNameOf,
} from "@graph-bench/contracts";
import { useEffect } from "react";
import { Loading } from "../lib/loading";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";

export function OpenedReplay(props: {
	id: string;
	onRun: (run: Pick<RangeRun, "graphId" | "name">) => void;
}) {
	const { id, onRun } = props;
	const { reading, retry } = useRetriedRead<RangeAnswerOf<"runs">>(
		`/api/range/runs?replay=${encodeURIComponent(replayNameOf(id))}`,
		id,
	);
	const run = reading && "value" in reading ? reading.value.runs[0] : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for the replay found.
	useEffect(() => {
		if (run) onRun(run);
	}, [run]);
	if (!reading || run)
		return <Loading testId="replay-reading" what={`reading ${id}…`} />;
	if ("problem" in reading && !isNotThere(reading.problem))
		return (
			<ReadProblem
				testId="replay-problem"
				what={id}
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	return (
		<div className="empty" data-testid="replay-gone">
			<b>No replay {id}.</b> A replay is made when your agent tries a version on
			a case.
		</div>
	);
}
