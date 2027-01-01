// The names of a version's logs (V7-2): as every experiment reads it, the original `original`, any other its short commit;
// never its kept name, which an experiment shows as its own v<n> or, only looked at, as that commit.
import type { VersionRecord } from "../../records";

const SHORT_COMMIT = 7;

export const logNameOf = ({
	name,
	commit,
	original,
}: Pick<VersionRecord, "name" | "commit" | "original">): string =>
	original ? name : commit.slice(0, SHORT_COMMIT);
