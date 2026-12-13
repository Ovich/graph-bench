// What Changes shows of a run, decided before any drawing (graph-bench-large-state#D1–#D3, D11; prototype #1108
// "proposed: state modes" `apView`, `apBadge`, `apSteps`): the channels ranked as the CLI ranks them, "other" folded,
// each change's badge from its shape, and the run's steps with their subgraph namespaces nested under their parent.
import type {
	DiffShape,
	RankedChange,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";

/** The hover of the folded tier (large-state US2). */
export const OTHER_TIER_WORDS = "not read by a model call, not an output";

/** The run's ranked changes: shown first in the server's order, "other" folded behind one line (D1). */
export function rankedRowsOf(run: StateViewRun): {
	shown: RankedChange[];
	other: RankedChange[];
} {
	return {
		shown: run.ranked.filter((change) => change.tier !== "other"),
		other: run.ranked.filter((change) => change.tier === "other"),
	};
}

const plural = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

const isMessage = (item: unknown) =>
	item !== null &&
	typeof item === "object" &&
	"type" in item &&
	"content" in item;

const brief = (value: unknown) => {
	const json = JSON.stringify(value) ?? "undefined";
	return json.length > 40 ? `${json.slice(0, 40)}…` : json;
};

/** The few words a changed channel's row heads with, from its shape (US2's badges). */
export function badgeOf(shape: DiffShape): string {
	switch (shape.shape) {
		case "appended":
			if (shape.items.length === 0) return "an empty list";
			return `+${plural(shape.items.length, shape.items.every(isMessage) ? "message" : "item")}`;
		case "keyed":
			return (["changed", "added", "removed"] as const)
				.map(
					(how) =>
						[how, shape.rows.filter((row) => row.how === how).length] as const,
				)
				.filter(([, count]) => count)
				.map(([how, count]) => `${count} ${how}`)
				.join(" · ");
		case "text": {
			const changed = shape.segments.filter((each) => each.how !== "same");
			if (shape.segments.every((each) => each.how === "added"))
				return `text, ${plural(
					changed.reduce((sum, each) => sum + each.text.length, 0),
					"character",
				)}`;
			return `text · ${plural(changed.length, "passage")} changed`;
		}
		case "keys":
			return plural(shape.keys.length, "key");
		case "scalar":
			return shape.old === undefined
				? `set to ${brief(shape.new)}`
				: `${brief(shape.old)} → ${brief(shape.new)}`;
	}
}

/** What the diff below the row is, said once beside its switch. */
export function shapeWordsOf(shape: DiffShape): string {
	switch (shape.shape) {
		case "appended":
			return "appended items";
		case "keyed":
			return shape.keyedBy ? `items by ${shape.keyedBy}` : "items by value";
		case "text":
			return "text, by sentence";
		case "keys":
			return "changed keys";
		case "scalar":
			return "value";
	}
}

/** A namespace's id cut short for its row; the whole one in its title. */
export const shortNamespaceOf = (namespace: string) => {
	const last = namespace.split("|").at(-1) ?? namespace;
	const [node = last, id = ""] = last.split(":");
	return id ? `${node}:${id.slice(0, 8)}` : node;
};

/** large-state US2: a step's subgraph namespaces past this start collapsed. */
export const NAMESPACES_OPEN = 3;

export interface StepRow {
	step: StateViewStep;
	/** the subgraphs run under this root step, each its steps, in the order they ran */
	namespaces: { namespace: string; steps: StateViewStep[] }[];
}

/** The run's root steps, each subgraph step nested under the root step it ran in (the last root step before it). */
export function stepRowsOf(steps: StateViewStep[]): StepRow[] {
	const rows: StepRow[] = [];
	for (const step of steps) {
		const parent = rows.at(-1);
		if (!step.namespace || !parent) {
			rows.push({ step, namespaces: [] });
			continue;
		}
		const group = parent.namespaces.find(
			(each) => each.namespace === step.namespace,
		);
		if (group) group.steps.push(step);
		else parent.namespaces.push({ namespace: step.namespace, steps: [step] });
	}
	return rows;
}
