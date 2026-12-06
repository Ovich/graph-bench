// "steps of rN" (large-state US2; prototype #1108 `apSteps`): folded under Changes, one row per root checkpoint, the
// channels it wrote, a subgraph's namespaces nested under the step they ran in (more than 3: collapsed, short ids).
// A step opens its checkpoint panel.
import type { StateViewRun, StateViewStep } from "@graph-bench/contracts";
import {
	NAMESPACES_OPEN,
	shortNamespaceOf,
	stepRowsOf,
} from "./changes-ranking";

function StepLine(props: {
	step: StateViewStep;
	label: string;
	title?: string;
	inner?: boolean;
	onOpen: () => void;
}) {
	const { step } = props;
	return (
		<button
			type="button"
			className={props.inner ? "ch-step in" : "ch-step"}
			data-row=""
			data-address={step.address}
			tabIndex={-1}
			title={props.title ?? "checkpoint: source, next, tasks, id"}
			onClick={props.onOpen}
		>
			<code className="ch-at">{props.label}</code>
			<code className="ch-src">{step.source ?? "?"}</code>
			<span className="ch-nodes">{step.nodes.join(", ") || "-"}</span>
			<span className="ch-wrote">
				{step.changes.length
					? step.changes.map((change) => change.channel).join(" · ")
					: "wrote nothing"}
			</span>
			<code className="ch-addr">{step.address}</code>
		</button>
	);
}

export function RunSteps(props: {
	run: StateViewRun;
	runLabel: string;
	onOpenStep: (step: StateViewStep) => void;
}) {
	const rows = stepRowsOf(props.run.steps);
	return (
		<details
			className="ch-steps"
			data-testid="changes-steps"
			data-component="run-steps"
		>
			<summary>
				steps of {props.runLabel}{" "}
				<span className="ch-faint">
					{rows.length} checkpoints · Enter on a step opens its checkpoint
				</span>
			</summary>
			{rows.map(({ step, namespaces }) => (
				<div key={step.checkpointId}>
					<StepLine
						step={step}
						label={`@${step.step}`}
						onOpen={() => props.onOpenStep(step)}
					/>
					{namespaces.length > 0 && (
						<details
							className="ch-ns"
							open={namespaces.length <= NAMESPACES_OPEN}
						>
							<summary>
								<code>
									{namespaces.length} namespace
									{namespaces.length === 1 ? "" : "s"}
								</code>{" "}
								<span className="ch-faint">
									subgraph under @{step.step}
									{namespaces.length > NAMESPACES_OPEN
										? " · more than 3, collapsed"
										: ""}
								</span>
							</summary>
							{namespaces.flatMap(({ namespace, steps }) =>
								steps.map((inner) => (
									<StepLine
										key={inner.checkpointId}
										step={inner}
										label={`ns:${shortNamespaceOf(namespace)}@${inner.step}`}
										title={namespace}
										inner
										onOpen={() => props.onOpenStep(inner)}
									/>
								)),
							)}
						</details>
					)}
				</div>
			))}
		</details>
	);
}
