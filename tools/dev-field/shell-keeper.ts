// `bun tools/dev-field/shell-keeper.ts <command…>` (dev tooling, never shipped): the parent a detached `gbench record`
// keeps. The record wrapper stops its app when the shell that started it is gone; started by a script that exits
// (verifier/env/up), it is given this process as that shell, alive as long as the app is. Stopped by its PID's tree.
const [command, ...args] = process.argv.slice(2);
if (!command) {
	console.error("shell-keeper: <command…>");
	process.exit(2);
}
const app = Bun.spawn([command, ...args], {
	stdio: ["ignore", "inherit", "inherit"],
	windowsHide: true,
});
process.exit(await app.exited);
