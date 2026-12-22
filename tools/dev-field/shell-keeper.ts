// `bun tools/dev-field/shell-keeper.ts <command…>` (dev tooling, never shipped): runs a command of the JS stack that must
// outlive the script that started it (verifier/env/up). Started detached, this process has no console; the command it
// runs (a PowerShell, which needs one) gets its own. Ends with the command; stopped by its PID's tree.
const [command, ...args] = process.argv.slice(2);
if (!command) {
	console.error("shell-keeper: <command…>");
	process.exit(2);
}
const ran = Bun.spawn([command, ...args], {
	stdio: ["ignore", "inherit", "inherit"],
	windowsHide: true,
});
process.exit(await ran.exited);
