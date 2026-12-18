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

/** `--call` names a node or a call label, exact or as a prefix (`section-review` takes `section-review.rewrite`). */
export const callMatches = (
	call: string,
	node: string | undefined,
	labels: string[] = [],
) => {
	const wanted = labelOf(call);
	return [node, ...labels].some((each) => {
		if (!each) return false;
		const have = labelOf(each);
		return have === wanted || have.startsWith(`${wanted}.`);
	});
};
