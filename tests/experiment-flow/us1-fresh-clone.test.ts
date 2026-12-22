// A version served with nobody's gbench.json: each example as a fresh clone has it, with no node_modules or .venv, its
// packages installed from its lockfile in the bench's copy, and its server answering there.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Capture } from "../../apps/gbench/src/capture";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { Records } from "../../apps/gbench/src/records";
import { Versions } from "../../apps/gbench/src/versions";
import { servedExamples, skipReasonOf } from "../calls-flow/gbench-session";

const repository = resolve(import.meta.dir, "../..");
const INSTALLED = { js: "node_modules", py: ".venv" };

for (const example of servedExamples) {
	const { lang } = example;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `${lang}: skipped, ${skipped}`
			: `${lang}: a fresh clone's original is installed and served`,
		async () => {
			const scratch = mkdtempSync(join(tmpdir(), "gb-"));
			const folder = join(scratch, "app");
			mkdirSync(folder);
			git(
				repository,
				"archive",
				"-o",
				join(scratch, "app.tar"),
				`HEAD:examples/${lang}-graph`,
			);
			// names without a drive: tar reads one as another machine's
			spawnSync("tar", ["-xf", "app.tar", "-C", "app"], {
				cwd: scratch,
				windowsHide: true,
			});
			git(folder, "init", "-q", "-b", "main");
			git(folder, "add", ".");
			git(folder, "commit", "-qm", "the example");
			expect(existsSync(join(folder, INSTALLED[lang]))).toBe(false);
			const home = process.env.GBENCH_HOME;
			// short: a Python package's files pass Windows' 260 characters under a longer one
			process.env.GBENCH_HOME = join(scratch, "h");
			const records = Records.open(folder, { clock: () => new Date() });
			const at = { records, folder };
			try {
				const { commit, worktree } = await Versions.pinOriginal(at, "HEAD");
				expect(Versions.packagesOf(folder, commit).installs).toBeDefined();
				const served = await Versions.serve(at, "original", {
					hook: Capture.versionHook(),
				});
				expect(served.installed).toBe(true);
				expect(existsSync(join(worktree, INSTALLED[lang]))).toBe(true);
				const { ok } = await fetch(`${served.url}/ok`);
				expect(ok).toBe(true);
			} finally {
				await Versions.stop(at, "all");
				records.close();
				if (home === undefined) delete process.env.GBENCH_HOME;
				else process.env.GBENCH_HOME = home;
			}
		},
		600_000,
	);
}
