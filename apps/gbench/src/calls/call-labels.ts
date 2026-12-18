// A model call's labels and the `--call <label>` match (recorded-cases): read by the lab's `--from-runs` and by cases.

/** A call's node as one dotted label: `section-review › rewrite`, `section-review/rewrite` and `section-review.rewrite` read alike. */
const labelOf = (node: string) =>
	node
		.trim()
		.toLowerCase()
		.replace(/\s*[›/.]\s*/g, ".");

/** A call's own labels (run name, tags), kept in its params when the stream or the hook saw them. */
export const labelsOfCall = (params: unknown): string[] => {
	const labels = (params as { labels?: unknown } | null | undefined)?.labels;
	return Array.isArray(labels)
		? labels.filter((each): each is string => typeof each === "string")
		: [];
};

/** `*.settle` as a whole-label pattern: `*` any run of characters. */
const patternOf = (wanted: string) =>
	new RegExp(
		`^${wanted
			.split("*")
			.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
			.join(".*")}$`,
	);

/**
 * `--call` names a node or a call label, exact or as a prefix (`section-review` takes `section-review.rewrite`), or a
 * pattern with `*` (`*.settle`).
 */
export const callMatches = (
	call: string,
	node: string | undefined,
	labels: string[] = [],
) => {
	const wanted = labelOf(call);
	const pattern = wanted.includes("*") ? patternOf(wanted) : undefined;
	return [node, ...labels].some((each) => {
		if (!each) return false;
		const have = labelOf(each);
		if (pattern) return pattern.test(have);
		return have === wanted || have.startsWith(`${wanted}.`);
	});
};
