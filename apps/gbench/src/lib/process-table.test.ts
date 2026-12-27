import { expect, test } from "bun:test";
import {
	processTableSoon,
	procListeningOf,
	wholeTableOf,
} from "./process-table";

test("T78: /proc/net/tcp{,6} listening sockets, by inode, on the loopback the bench reaches", () => {
	const tcp = [
		"  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
		"   0: 0100007F:BA90 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1001 1 0",
		"   1: 00000000:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1002 1 0",
		"   2: 0100007F:BA90 0100007F:D431 01 00000000:00000000 00:00000000 00000000     0        0 1003 1 0",
	];
	const tcp6 = [
		"   0: 00000000000000000000000001000000:BA91 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 2001 1 0",
		"   1: 00000000000000000000000000000000:BA92 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 2002 1 0",
		"   2: 0000000000000000FFFF00000100007F:BA93 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 2003 1 0",
	];
	expect(
		Object.fromEntries(procListeningOf([...tcp, ...tcp6].join("\n"))),
	).toEqual({
		"1001": { url: "http://127.0.0.1:47760", port: 47760 },
		"1002": { url: "http://127.0.0.1:8080", port: 8080 },
		"2001": { url: "http://[::1]:47761", port: 47761 },
		"2002": { url: "http://[::1]:47762", port: 47762 },
		"2003": { url: "http://127.0.0.1:47763", port: 47763 },
	});
});

test("a process list that does not hold this very process is a reading that failed, never a machine with none", async () => {
	expect(() => wholeTableOf("")).toThrow("process list");
	expect(() => wholeTableOf("4 0 1798380000000 System")).toThrow();
	const row = `${process.pid} 4 1798380000000 bun  test`;
	expect(wholeTableOf(row)).toMatchObject([{ pid: process.pid }]);
	expect(
		(await processTableSoon()).some(({ pid }) => pid === process.pid),
	).toBe(true);
});

test.skipIf(process.platform !== "win32")(
	"on Windows, a process list and a list of ports that come back empty are refused, never read as none",
	() => {
		// no powershell.exe nor netstat to be found
		const { stdout } = Bun.spawnSync(
			[
				process.execPath,
				"--no-env-file",
				"-e",
				`import { listenersSoon, processTableSoon } from "./process-table.ts";
				for (const read of [processTableSoon, listenersSoon])
					console.log(await read().then((all) => all.length, () => "refused"));`,
			],
			{ cwd: import.meta.dir, env: { PATH: "" }, windowsHide: true },
		);
		expect(stdout.toString().trim().split(/\s+/)).toEqual([
			"refused",
			"refused",
		]);
	},
);

test("on a Mac in French, `ps` is asked for its dates in English, by both readings, its letters and the rest as they were", () => {
	// a Mac's `ps`, stood in for: it words its dates in the language it is given, LC_ALL over LC_TIME over LANG
	const script = `
		Object.defineProperty(process, "platform", { value: "darwin" });
		const asked = [];
		const listing = ([program], env) => {
			const words = env.LC_ALL || env.LC_TIME || env.LANG;
			const letters = env.LC_ALL || env.LC_CTYPE || env.LANG;
			asked.push({ program, letters, kept: env.KEPT });
			const start = words === "C" ? "Sun Dec 27 10:00:00 2026" : "Dim 27 déc 10:00:00 2026";
			return process.pid + " 1 " + start + " bun /été\\n";
		};
		// node's spawnSync is Bun's underneath
		Bun.spawnSync = ({ cmd, env }) =>
			({ success: true, exitCode: 0, stdout: Buffer.from(listing(cmd, env)), stderr: Buffer.alloc(0) });
		Bun.which = (program) => program;
		Bun.spawn = (command, { env = process.env }) =>
			({ stdout: listing(command, env), kill() {} });
		const { processTable, processTableSoon } = await import("./process-table.ts");
		const soon = await processTableSoon().catch(({ message }) => message);
		console.log(JSON.stringify({ now: processTable(), soon, asked }));`;
	const saidIn = (locale: Record<string, string>) => {
		const { LC_ALL: _, LC_TIME: __, LC_CTYPE: ___, ...env } = process.env;
		const { stdout, stderr } = Bun.spawnSync(
			[process.execPath, "--no-env-file", "-e", script],
			{
				cwd: import.meta.dir,
				env: { ...env, ...locale, KEPT: "1" },
				windowsHide: true,
			},
		);
		if (!stdout.length) throw new Error(stderr.toString());
		return JSON.parse(stdout.toString());
	};
	const row = { ppid: 1, command: "bun /été" };
	const asked = { program: "ps", letters: "fr_FR.UTF-8", kept: "1" };
	for (const variable of ["LANG", "LC_ALL"])
		expect(saidIn({ LANG: "", [variable]: "fr_FR.UTF-8" })).toMatchObject({
			now: [row],
			soon: [row],
			asked: [asked, asked],
		});
});
