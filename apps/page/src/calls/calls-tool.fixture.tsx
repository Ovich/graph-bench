// The Calls view drawn over made-up runs, as the page gives them to it.
import type { CallRow, RangeRun } from "@graph-bench/contracts";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RunsPlace } from "../runs";
import { rangeAnswer } from "../runs/range.fixture";
import { CallsTool } from "./calls-tool";

export const STANDS: RunsPlace = {
	arrival: 0,
	toNewest: 0,
	seen: { current: undefined },
	arrived: new Set(),
	seenNew: new Set(),
	showsDays: false,
	onRun: () => {},
	onGoTo: () => {},
	onOpenRun: () => {},
	onThread: () => {},
	runPane: () => null,
};

export const callsDrawn = (
	runs: RangeRun[],
	rowsOf: (run: RangeRun) => CallRow[],
	over: {
		place?: Partial<RunsPlace>;
		captureOf?: ComponentProps<typeof CallsTool>["captureOf"];
	} = {},
) =>
	renderToStaticMarkup(
		<CallsTool
			place={{ ...STANDS, ...over.place }}
			range={{ answer: rangeAnswer(runs, rowsOf) }}
			liveSeq={0}
			captureOf={over.captureOf}
			onOpen={() => {}}
		/>,
	);
