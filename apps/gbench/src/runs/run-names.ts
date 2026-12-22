// Run names and addresses (D14): `--label` or `r<n>` per graph; `<graph_id>/<run>`, `@last`, `thread:<id>`.

/** A label is refused when it could be read as something else: a number, `r<digits>`, a graph_id, `@…`. */
export function labelRefusal(
	label: string,
	graphIds: string[],
	takenNames: string[],
): string | undefined {
	if (label.trim() === "") return "a label can't be empty";
	if (/^\d+$/.test(label)) return `label ${label} is a number; give it a word`;
	if (/^r\d+$/.test(label))
		return `label ${label} looks like a run number (r<n>); give it another name`;
	if (label.startsWith("@"))
		return `label ${label} starts with @, kept for @last and @interrupted`;
	if (label.includes("/"))
		return `label ${label} holds a /, which separates an address`;
	if (graphIds.includes(label)) return `label ${label} is a graph_id`;
	if (takenNames.includes(label))
		return `label ${label} is taken on this graph`;
	return undefined;
}

/** The next `r<n>` of a graph, numbered from 1. */
export function nextRunName(takenNames: string[]): string {
	const numbers = takenNames
		.map((name) => /^r(\d+)$/.exec(name)?.[1])
		.filter((digits): digits is string => digits !== undefined)
		.map(Number);
	return `r${Math.max(0, ...numbers) + 1}`;
}

type RunAddress =
	| { kind: "run"; graphId: string; run: string }
	| { kind: "last"; graphId?: string }
	| { kind: "thread"; graphId: string; threadId: string }
	| { kind: "interrupted" }
	| { kind: "graph"; graphId: string }
	/** `<graph_id>/<run>/<more>`: a call, block or lens inside a run (sprint 3, v1-F4). */
	| { kind: "inside-run"; graphId: string; run: string; part: string };

/** A label close to a refused one that is itself valid (v3-F3): its `@` and `/` dropped, then `-2`, `-3`… until free. */
export function validLabelLike(
	refused: string,
	graphIds: string[],
	takenNames: string[],
): string {
	const cleaned = refused.replace(/^@+/, "").replaceAll("/", "-").trim();
	const base =
		/^\d+$|^r\d+$/.test(cleaned) || cleaned === ""
			? `run-${cleaned || "1"}`
			: cleaned;
	const fits = (label: string) =>
		labelRefusal(label, graphIds, takenNames) === undefined;
	if (fits(base)) return base;
	for (let suffix = 2; ; suffix++) {
		const candidate = `${base}-${suffix}`;
		if (fits(candidate)) return candidate;
	}
}

/** T106b: why `thread:` with an empty or blank id is refused: it would name every run with no thread. */
export const BLANK_THREAD_WHY = "thread: needs an id, e.g. thread:<uuid>";

/** `thread:`, `<graph_id>/thread:` or one with a blank id, with or without its `gbench://<project>/`. */
export const isBlankThread = (typed: string | undefined): boolean =>
	typed !== undefined && /(?:^|\/)thread:\s*(?:\/|$)/.test(typed);

/** Reads `gbench://<project>/<graph_id>/<run>`, `<graph_id>/<run>`, `<graph_id>/@last`, `@last`, `<graph_id>/thread:<id>`, `@interrupted`, `<graph_id>`. */
export function runAddressOf(typed: string): RunAddress {
	const bare = typed.replace(/^gbench:\/\/[^/]+\//, "");
	if (bare === "@interrupted") return { kind: "interrupted" };
	if (bare === "@last") return { kind: "last" };
	const [graphId = "", run, ...rest] = bare.split("/");
	if (run === undefined) return { kind: "graph", graphId };
	if (rest.length > 0)
		return { kind: "inside-run", graphId, run, part: rest.join("/") };
	if (run === "@last") return { kind: "last", graphId };
	if (run.startsWith("thread:"))
		return { kind: "thread", graphId, threadId: run.slice("thread:".length) };
	return { kind: "run", graphId, run };
}
