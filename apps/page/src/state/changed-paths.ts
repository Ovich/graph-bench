// Where a write changed a value, as the value viewer names its paths: so the item that changed is marked in its list.
import type { DiffShape } from "@graph-bench/contracts";

export type Marks = Map<string, "added" | "changed">;

const same = (left: unknown, right: unknown) =>
	JSON.stringify(left) === JSON.stringify(right);

const fieldsThatDiffer = (old: unknown, now: unknown): string[] =>
	old && now && typeof old === "object" && typeof now === "object"
		? Object.keys(now).filter(
				(key) =>
					!same(
						(old as Record<string, unknown>)[key],
						(now as Record<string, unknown>)[key],
					),
			)
		: [];

const sizeOf = (value: unknown): number =>
	Array.isArray(value)
		? value.length
		: value && typeof value === "object"
			? Object.keys(value).length
			: 0;

export function changedPathsOf(
	shape: DiffShape,
	value: unknown,
	channel: string,
): Marks {
	const marks: Marks = new Map();
	const items = Array.isArray(value) ? value : [];
	// items may be alike: each stands for one place, the last ones first
	const taken = new Set<number>();
	const placeOf = (item: unknown) => {
		const at = items.findLastIndex(
			(each, index) => !taken.has(index) && same(each, item),
		);
		taken.add(at);
		return at < 0 ? undefined : `${channel}[${at}]`;
	};
	switch (shape.shape) {
		case "appended":
			for (const item of shape.items) {
				const path = placeOf(item);
				if (path) marks.set(path, "added");
			}
			break;
		case "keyed":
			for (const row of shape.rows) {
				if (row.how === "removed") continue;
				const path = placeOf(row.new);
				if (!path) continue;
				marks.set(path, row.how === "added" ? "added" : "changed");
				if (row.how === "changed" && !Array.isArray(row.new))
					for (const field of fieldsThatDiffer(row.old, row.new))
						marks.set(`${path}.${field}`, "changed");
			}
			break;
		case "keys":
			for (const each of shape.keys)
				if (each.how !== "removed")
					marks.set(
						`${channel}.${each.key}`,
						each.how === "added" ? "added" : "changed",
					);
			break;
		case "text":
		case "scalar":
			break;
	}
	// where everything is new there is nothing to find
	const added = [...marks.values()].filter((how) => how === "added").length;
	return added > 0 && added >= sizeOf(value) ? new Map() : marks;
}
