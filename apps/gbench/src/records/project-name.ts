// The project's display name (see-graph#D10): the git common dir's parent folder, `@<worktree folder>` in a linked worktree, else the folder's name.
import { basename, dirname, resolve } from "node:path";

export function projectDisplayName(folder: string): string {
	const asked = Bun.spawnSync(
		[
			"git",
			"rev-parse",
			"--path-format=absolute",
			"--git-common-dir",
			"--show-toplevel",
		],
		{ cwd: folder, stdout: "pipe", stderr: "ignore", windowsHide: true },
	);
	const [commonDir, topLevel] = asked.stdout.toString().trim().split(/\r?\n/);
	if (asked.exitCode !== 0 || !commonDir || !topLevel) return basename(folder);
	const repositoryFolder = dirname(resolve(commonDir));
	const repositoryName = basename(repositoryFolder);
	return resolve(topLevel) === repositoryFolder
		? repositoryName
		: `${repositoryName}@${basename(topLevel)}`;
}
