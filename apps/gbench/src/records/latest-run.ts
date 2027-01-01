// `@last` (D14): the newest run of the caller's checkout, which is what its session means by it.
import type { RecordsReader, RunRow } from "./reader";

const SCAN_MOST = 1_000;

/**
 * The newest run of the caller's checkout that `fits`; with none there, the project's newest, its checkout said in the
 * answer (`notes`): another session's run is never taken for one's own.
 */
export function latestRunOf(
	context: { records: RecordsReader; notes?: string[] },
	graphId: string,
	fits?: (run: RunRow) => boolean,
): RunRow | undefined {
	const { runs, project } = context.records;
	const newest = (checkout?: string) =>
		runs
			.list({
				graphId,
				limit: fits ? SCAN_MOST : 1,
				...(checkout ? { checkout } : {}),
			})
			.find(fits ?? (() => true));
	const own = newest(project.folder);
	if (own) return own;
	const other = newest();
	if (other?.worktree)
		context.notes?.push(
			`@last is ${graphId}/${other.name}, run from ${other.worktree}: this checkout has none`,
		);
	return other;
}
