// The left menu drawn over a made-up state of the bench.
import type { InstanceState } from "@graph-bench/contracts";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

export const railDrawn = (
	state: Partial<InstanceState> | null,
	over: Partial<ComponentProps<typeof Rail>> = {},
) =>
	renderToStaticMarkup(
		<Rail
			state={
				state &&
				({
					servers: [],
					notAttached: [],
					instance: {},
					project: { folder: "demo", name: "demo" },
					...state,
				} as unknown as InstanceState)
			}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onRunsShown={false}
			onRuns={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			onFeedbackShown={false}
			onFeedback={() => {}}
			marks={{}}
			beat={0}
			{...over}
		/>,
	);
