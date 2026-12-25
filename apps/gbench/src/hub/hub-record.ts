// The hub's record, `<bench home>/hub.json` (index slice #1242 §4.4): where the index listens, which process, which
// version. The only file the hub writes besides deleting a dead home.
import { projectFolderOf } from "../instance";
import { openUrlAt } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";

export { hubPort, hubUrlOf } from "../lib/bench-home";
export {
	readHubRecord,
	removeHubRecord,
	writeHubRecord,
} from "../lib/home-hub";

/** A project's page by way of the index: it answers when the project's bench has ended too, starting it first. */
export const openUrlOf = (hubUrl: string, folder: string): string =>
	openUrlAt(hubUrl, folderHash(projectFolderOf(folder)));

/** A home in a few letters, for a link to say which one it was made in. */
export const homeMarkOf = (benchHome: string): string =>
	folderHash(benchHome).slice(0, 6);

/**
 * One place of a project's page by way of the index. Another home's index may answer on the same port by the time it is
 * opened, and know the project too: the link says its home, and that index refuses it.
 */
export const placeUrlOf = (
	hubUrl: string,
	folder: string,
	benchHome: string,
	place: string,
): string =>
	`${openUrlOf(hubUrl, folder)}?home=${homeMarkOf(benchHome)}#${place}`;
