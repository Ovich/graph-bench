// The version check at join (graph-bench-connect#D9, #D21): three numeric parts, any pre-release tag ignored.

/** Negative when `left` is older than `right`, 0 when equal, positive when newer. */
export function compareVersions(left: string, right: string): number {
	const parts = (version: string) =>
		version
			.split("-")[0]
			?.split(".")
			.map((part) => Number.parseInt(part, 10) || 0) ?? [];
	const [l, r] = [parts(left), parts(right)];
	for (let index = 0; index < 3; index++) {
		const difference = (l[index] ?? 0) - (r[index] ?? 0);
		if (difference !== 0) return difference;
	}
	return 0;
}

/** fix-group-config-show: a dev CLI (with `GBENCH_BUILD`) joins only an instance of its own build; a release CLI ignores builds. */
export function sameBuild(
	cliBuild: string | undefined,
	instanceBuild: string | undefined,
): boolean {
	return !cliBuild || instanceBuild === cliBuild;
}

/** An older CLI met a newer instance: refused, exit 2, `next: gbench --stop` (graph-bench-connect#D9). */
export class InstanceTooNew extends Error {
	constructor(
		readonly instanceVersion: string,
		readonly cliVersion: string,
	) {
		super(
			`this folder's instance runs graph-bench ${instanceVersion}; this CLI is ${cliVersion}`,
		);
	}
}
