// A command ended with its whole process tree (Git Bash's `timeout`, `taskkill /T`) leaves the instance it started up.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

test.skipIf(process.platform !== "win32")(
	"Windows: the instance outlives the command that started it, ended with its tree while it still waits",
	async () => {
		const home = mkdtempSync(join(tmpdir(), "gbench-tree-"));
		const folder = join(home, "project");
		mkdirSync(folder);
		const env = { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" };
		const main = resolve(import.meta.dir, "../main.ts");
		const run = (...args: string[]) =>
			Bun.spawn([process.execPath, main, ...args], {
				cwd: folder,
				env,
				stdout: "ignore",
				stderr: "ignore",
				windowsHide: true,
			});
		const pidOf = () => {
			try {
				const instances = join(home, "instances");
				const [file] = readdirSync(instances).filter((name) =>
					name.endsWith(".json"),
				);
				return JSON.parse(readFileSync(join(instances, file ?? ""), "utf8"))
					.pid as number | null;
			} catch {
				return null;
			}
		};
		// the bare command looks for a server for some seconds after the start: it is still running when it is ended
		const command = run();
		let pid: number | null = null;
		for (let wait = 0; !pid && wait < 200; wait++) {
			await Bun.sleep(50);
			pid = pidOf();
		}
		expect(pid).not.toBeNull();
		expect(command.exitCode).toBeNull();
		Bun.spawnSync(["taskkill", "/PID", String(command.pid), "/T", "/F"], {
			windowsHide: true,
		});
		await command.exited;
		await Bun.sleep(500);
		expect(isAlive(pid as number)).toBe(true);
		await run("--stop").exited;
		expect(isAlive(pid as number)).toBe(false);
	},
	30_000,
);
