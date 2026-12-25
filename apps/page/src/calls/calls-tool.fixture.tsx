// The Calls view drawn over made-up runs, as the page gives them to it.
import type { CallRow, RangeRun } from "@graph-bench/contracts";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RunsPlace } from "../runs";
import { rangeAnswer } from "../runs/range.fixture";
import { CallsTool } from "./calls-tool";
import { callsTotals } from "./calls-totals.fixture";

export const STANDS: RunsPlace = {
	arrival: 0,
	toNewest: 0,
	seen: { current: undefined },
	arrived: new Set(),
	seenNew: new Set(),
	showsDays: false,
	filter: "",
	onFilter: () => undefined,
	onOrder: () => {},
	onRun: () => {},
	onGoTo: () => {},
	onOpenRun: () => {},
	onThread: () => {},
	runPane: () => null,
	threadWord: (threadId) => threadId,
};

export const callsDrawn = (
	runs: RangeRun[],
	rowsOf: (run: RangeRun) => CallRow[],
	over: {
		place?: Partial<RunsPlace>;
		captureOf?: ComponentProps<typeof CallsTool>["captureOf"];
	} = {},
) => {
	const answer = rangeAnswer(runs, rowsOf);
	const totals = { ...answer.totals, ...callsTotals(runs, answer.rows) };
	return renderToStaticMarkup(
		<CallsTool
			place={{ ...STANDS, ...over.place }}
			range={{ answer: { ...answer, totals } }}
			liveSeq={0}
			captureOf={over.captureOf}
			onOpen={() => {}}
		/>,
	);
};
