// What a channel's change is called: the few words its row heads with, and those beside its diff, from its shape.
import type { DiffShape } from "@graph-bench/contracts";
import { countOf } from "../../lib/amount-words";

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
			return `+${countOf(shape.items.length, shape.items.every(isMessage) ? "message" : "item")}`;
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
				return `text, ${countOf(
					changed.reduce((sum, each) => sum + each.text.length, 0),
					"character",
				)}`;
			return `text · ${countOf(changed.length, "passage")} changed`;
		}
		case "keys":
			return countOf(shape.keys.length, "key");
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
