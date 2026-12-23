// An experiment the address names that the records no longer hold (T26): said in place, with why, as far as the bench
// knows it: an upgrade of its records dropped the older ones (when, how many, the copy), or the bench started again and
// serves a checkout whose records hold others. Never a bare "No experiment 3."
import type { ExperimentsDropped, InstanceState } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";

/** Why it is not there, in words; the upgrade's when it dropped experiments up to this one. */
export function goneWhyOf(
	n: number,
	held: readonly number[],
	instance: Partial<
		Pick<InstanceState, "experiments" | "instance" | "project">
	> | null,
): string {
	const dropped: ExperimentsDropped | undefined =
		instance?.experiments?.dropped;
	const holds = held.length
		? `its records hold ${held.length === 1 ? "experiment" : "experiments"} ${held.join(", ")}`
		: "its records hold no experiment now (a purge removes them, their spend kept)";
	if (dropped && (!held.length || n < Math.min(...held)))
		return `The bench's records were upgraded at ${localTimeOf(dropped.at, "minutes")} (format ${dropped.fromSchema} → ${dropped.toSchema}): the ${countOf(dropped.count, "experiment")} made before it ${dropped.count === 1 ? "was dropped, its" : "were dropped, their"} spend still counted.${dropped.copy ? ` A copy of the records as they were: ${dropped.copy}` : ""}`;
	const started = instance?.instance
		? `The bench started at ${localTimeOf(instance.instance.startedAt, "minutes")}. `
		: "";
	// T121: what to do next, never a bare "yet"
	const next = held.length
		? ""
		: " To begin one: gbench start <graph> drafts its file from the recorded cases.";
	return `${started}This bench serves ${instance?.project?.folder ?? "this checkout"}, and ${holds}; an experiment made in another checkout shows on that checkout's bench, its line on the index.${next}`;
}

export function GoneNotice(props: {
	n: number;
	held: readonly number[];
	instance: Pick<InstanceState, "experiments" | "instance" | "project"> | null;
	onBack: () => void;
}) {
	return (
		<div
			className="xp xp-gone"
			role="status"
			data-testid="experiment-missing"
			data-component="GoneNotice"
		>
			<b>Experiment {props.n} is no longer in the records</b>
			<p>{goneWhyOf(props.n, props.held, props.instance)}</p>
			<p>
				<button type="button" className="xp-link" onClick={props.onBack}>
					Back to the experiments
				</button>
			</p>
		</div>
	);
}
