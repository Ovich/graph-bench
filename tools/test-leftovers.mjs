// node tools/test-leftovers.mjs <command…>   e.g. node tools/test-leftovers.mjs bun test
// Runs the command, then lists the processes it left behind: started since it began, their command line naming this
// checkout (a server, stand-in or instance the tests spawned from it). Each is printed, then stopped by its PID; exits 1
// when any was left, else with the command's own exit. tools/e2e.mjs runs the same check after its stacks.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const flat = (text) => text.replaceAll(/\\+/g, "/").toLowerCase();

/** The processes started at or after `sinceMs` whose command line names `checkout`, never this one. */
function leftoversSince(sinceMs, checkout = root) {
	const said =
		process.platform === "win32"
			? spawnSync(
					"powershell.exe",
					[
						"-NoProfile",
						"-NonInteractive",
						"-Command",
						"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s+',' ')\" }",
					],
					{ encoding: "utf8", windowsHide: true, maxBuffer: 1e8 },
				).stdout
			: spawnSync("ps", ["-A", "-ww", "-o", "pid=,etimes=,args="], {
					encoding: "utf8",
				}).stdout.replace(
					/^\s*(\d+)\s+(\d+)/gm,
					(_, pid, seconds) => `${pid} ${Date.now() - Number(seconds) * 1000}`,
				);
	const named = flat(checkout);
	return (said ?? "").split("\n").flatMap((line) => {
		const [, pid, startMs, command = ""] =
			/^\s*(\d+) (\d+) (.*?)\s*$/.exec(line) ?? [];
		return Number(pid) !== process.pid &&
			Number(startMs) >= sinceMs - 1000 &&
			flat(command).includes(named)
			? [{ pid: Number(pid), command }]
			: [];
	});
}

/** Prints and stops each leftover by its PID (its tree on Windows); how many there were. */
export function stopLeftovers(sinceMs, checkout = root) {
	const left = leftoversSince(sinceMs, checkout);
	for (const { pid, command } of left) {
		console.error(
			`left running after the tests: pid ${pid}  ${command.slice(0, 200)}`,
		);
		if (process.platform === "win32")
			spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]);
		else
			try {
				process.kill(pid);
			} catch {
				// already gone
			}
	}
	return left.length;
}

if (resolve(process.argv[1] ?? "") === resolve(import.meta.filename)) {
	const [command, ...args] = process.argv.slice(2);
	if (!command) throw new Error("node tools/test-leftovers.mjs <command…>");
	const sinceMs = Date.now();
	const ran = spawnSync(command, args, {
		cwd: root,
		stdio: "inherit",
		shell: process.platform === "win32",
	});
	const left = stopLeftovers(sinceMs);
	console.log(
		`leftovers: ${left} process(es) left by ${command} ${args.join(" ")}`,
	);
	process.exit(left ? 1 : (ran.status ?? 1));
}
