// The dataVersion a version's cases are matched against (store-capture §5, T69): gbench.json is the person's bench setup
// now, read from the working copy, never from the commit under test alone; a commit whose own gbench.json declares
// another keeps its own, said.
import { PROJECT_CONFIG_FILE, projectPlaceOf } from "./project-config";
import { jsonAt } from "./version-git";

interface DataVersionAsked {
	dataVersion?: string;
	/** The commit's own, winning over the working copy's: recording again cannot reach it. */
	isCommitsOwn: boolean;
	/** Why the commit's own wins, when it does. */
	said?: string;
}

const quoted = (dataVersion: string | undefined) =>
	dataVersion === undefined ? "none" : `"${dataVersion}"`;

export function dataVersionAt(
	folder: string,
	commit: string,
	versionName: string,
): DataVersionAsked {
	const place = projectPlaceOf(folder);
	const held = jsonAt(place.folder, commit, PROJECT_CONFIG_FILE);
	const committed = (held as { dataVersion?: unknown } | undefined)
		?.dataVersion;
	const working = place.config.dataVersion;
	if (typeof committed !== "string" || committed === working)
		return {
			...(working === undefined ? {} : { dataVersion: working }),
			isCommitsOwn: false,
		};
	return {
		dataVersion: committed,
		isCommitsOwn: true,
		said: `dataVersion "${committed}", ${versionName}'s committed gbench.json, not this checkout's ${quoted(working)}`,
	};
}
