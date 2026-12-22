// `bun run dev:field`: the dev loop, from the repo root (dev tooling, never shipped).
//   bun run dev:field [--records <folder>] [--no-open]   a read-only viewer of one records folder, page hot reload
//   bun run dev:field --examples                         a dev instance over the example servers and the stand-in
//   bun run dev:field feed [<scenario>|all]                scripted runs against the examples (feed.ts lists them)
//   --home <folder> (with --examples or feed)            a dev home of that folder in place of .dev-field/
// The one URL is http://127.0.0.1:2190, no token: it is bound to 127.0.0.1 only. Ctrl+C stops what this started.
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { removeRealKeyFromThisProcess } from "../real-key.mjs";
import { DEV_PORT, parseCommand } from "./config";
import { examplesServices } from "./examples-mode";
import { runFeed } from "./feed";
import { createSupervisor, openInBrowser, waitForUrl } from "./supervisor";

// nothing the dev field starts reads a real key (T142); its stand-in keys are set on each child
removeRealKeyFromThisProcess();
const repo = resolve(import.meta.dir, "..", "..");
const command = parseCommand(process.argv.slice(2), repo);
const devHome =
	(command.kind !== "viewer" && command.devHome) || join(repo, ".dev-field");

if (command.kind === "feed") {
	process.exit(await runFeed(command.scenario, repo, devHome));
}

const supervisor = createSupervisor();
/** What a mode undoes when it stops (the examples' capture). */
let cleanup: () => void = () => undefined;
const watched = [
	join(repo, "apps", "gbench", "src"),
	join(repo, "tools", "dev-field"),
];

if (command.kind === "viewer") {
	rmSync(join(devHome, "viewer"), { recursive: true, force: true });
	supervisor.add({
		name: "viewer",
		cmd: [
			process.execPath,
			"tools/dev-field/viewer.ts",
			command.records,
			String(DEV_PORT),
			join(devHome, "viewer"),
		],
		cwd: repo,
		restartOn: watched,
		keepAlive: true,
	});
	console.log(`dev viewer · read-only · ${command.records}`);
} else {
	const examples = await examplesServices(repo, devHome, [
		watched[0] as string,
	]);
	cleanup = examples.cleanup;
	for (const service of examples.services) supervisor.add(service);
	console.log("dev instance · read-write · example servers and stand-in");
}

let stopped = false;
const stop = async () => {
	if (stopped) return;
	stopped = true;
	await supervisor.stopAll();
	cleanup();
	process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

const url = `http://127.0.0.1:${DEV_PORT}/`;
try {
	await waitForUrl(url, 60_000);
} catch (error) {
	console.error(String(error));
	await stop();
}
console.log(
	`\n  ${url}\n  fixed URL, no token: bound to 127.0.0.1 only. Ctrl+C stops everything this started.\n`,
);
if (command.open) openInBrowser(url);
