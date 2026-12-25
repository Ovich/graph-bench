// Stays for a minute; with `detached`, starts itself so, prints that pid and ends (tools/test-leftovers.test.ts).
import { spawn } from "node:child_process";

if (process.argv[2] === "detached") {
	const child = spawn(process.execPath, [import.meta.filename], {
		detached: true,
		stdio: "ignore",
		windowsHide: true,
	});
	child.unref();
	process.stdout.write(String(child.pid));
} else setTimeout(() => {}, 60_000);
