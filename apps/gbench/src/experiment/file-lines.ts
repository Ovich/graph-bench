// Where each line of an experiment's file stands, so that a fault names it: Bun's YAML gives the values, not their places.
// Reads the block mappings the file is made of; what is written in braces stands on the line of its key.

const KEY = /^(\s*)(?:"([^"]+)"|'([^']+)'|([^\s#"'[{][^:#]*?))\s*:(?=\s|$)/;

/** A key's path, as one word. */
const pathOf = (keys: readonly string[]) => keys.join("\n");

export interface FileLines {
	/** The line of a key, or of the nearest key above it. */
	of(keys: readonly string[]): number;
	/** Keys written twice under one other: YAML keeps the last and says nothing. */
	twice: { keys: string[]; line: number }[];
}

export function linesOf(text: string): FileLines {
	const lines = new Map<string, number>();
	const twice: FileLines["twice"] = [];
	const above: { indent: number; key: string }[] = [];
	text.split(/\r?\n/).forEach((line, at) => {
		const found = KEY.exec(line);
		if (!found) return;
		const indent = (found[1] ?? "").length;
		while ((above.at(-1)?.indent ?? -1) >= indent) above.pop();
		above.push({
			indent,
			key: (found[2] ?? found[3] ?? found[4] ?? "").trim(),
		});
		const keys = above.map((each) => each.key);
		if (lines.has(pathOf(keys))) twice.push({ keys, line: at + 1 });
		else lines.set(pathOf(keys), at + 1);
	});
	return {
		of: (keys) => {
			for (let depth = keys.length; depth > 0; depth--) {
				const line = lines.get(pathOf(keys.slice(0, depth)));
				if (line) return line;
			}
			return 1;
		},
		twice,
	};
}

/** The line a text stops being YAML on: the first that no longer parses with those before it. */
export function brokenLineOf(text: string): number {
	const lines = text.split(/\r?\n/);
	let [good, bad] = [0, lines.length];
	while (bad - good > 1) {
		const middle = Math.floor((good + bad) / 2);
		try {
			Bun.YAML.parse(lines.slice(0, middle).join("\n"));
			good = middle;
		} catch {
			bad = middle;
		}
	}
	return bad;
}
