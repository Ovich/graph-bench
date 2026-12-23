// A drafted experiment opened from the list, in the frame an experiment opens in: its goal, then its setup steps with the
// mix of cases it chose and the line that starts it; the crumbs and Escape lead back to the list.
import type { ExperimentSetup } from "@graph-bench/contracts";
import { type CSSProperties, useEffect, useRef } from "react";
import { isTextField } from "../lib/text-field";
import { Crumbs } from "./experiment-page";
import { AfterEnded, SetupGoal, SetupSteps } from "./setup-steps";

export function DraftPage(props: {
	setup: ExperimentSetup;
	onList: () => void;
	now?: number;
}) {
	const { setup } = props;
	const onList = useRef(props.onList);
	onList.current = props.onList;
	useEffect(() => {
		const listen = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
			if (event.key === "Escape" && !isTextField(event.target))
				onList.current();
		};
		addEventListener("keydown", listen);
		return () => removeEventListener("keydown", listen);
	}, []);
	return (
		<div className="xp" data-component="DraftPage" data-testid="draft-page">
			<Crumbs
				steps={[
					{ name: "Experiments", onGo: props.onList },
					{ name: setup.goal ?? setup.file },
				]}
			/>
			<div
				className="xp-panels"
				style={{ "--xp-tracks": "minmax(0, 1fr)" } as CSSProperties}
			>
				<section className="xp-panel">
					<header className="xp-top">
						<h1>
							<SetupGoal setup={setup} />
						</h1>
					</header>
					<div className="xp-sub">
						<code>{setup.graph}</code>
						<span>draft</span>
						<AfterEnded setup={setup} />
					</div>
					<SetupSteps setup={setup} now={props.now ?? Date.now()} />
				</section>
			</div>
		</div>
	);
}
