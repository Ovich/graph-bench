// Where a run's code was, as a line says it: a branch and a commit, no product concept.

/**
 * Where a run's code was, `fixes@1a2b3c4`, `+` after a commit with changes of its own; the part that is known, empty
 * for none. Said only when the project's runs come from several checkouts.
 */
export function codeWords(run: { branch?: string; commit: string }): string {
	const [, sha, changed] =
		/^([0-9a-f]{7})[0-9a-f]*(\+)?/.exec(run.commit) ?? [];
	return [run.branch, sha && `${sha}${changed ?? ""}`]
		.filter(Boolean)
		.join("@");
}
