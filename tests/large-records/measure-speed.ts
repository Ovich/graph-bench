// T19's four targets on a records-heavy project (write it first with write-large-records.ts --calls 3000): opening it
// from the index (its 302 and the page it lands on), `wait` on a finished run, `show <graph>`, the instance's idle CPU;
// beside them `/api/state`. The instance must be up (any verb starts it); run with the scratch env the records were
// written under (GBENCH_HOME, GBENCH_NO_HUB=1, GBENCH_NO_DISCOVER=1, no key).
// bun tests/large-records/measure-speed.ts --folder <project folder> --run <graph>/<run> [--gbench <binary>]
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openProject } from "../../apps/gbench/src/hub/hub-actions";
import { projectKeys } from "../../apps/gbench/src/hub/projects";
import { pingOf } from "../../apps/gbench/src/instance";
import {
	benchHomeFolder,
	canonicalFolder,
	type InstanceRecord,
} from "../../apps/gbench/src/instance/instance-record";

const { values } = parseArgs({
	options: {
		folder: { type: "string" },
		run: { type: "string" },
		gbench: { type: "string" },
		"idle-s": { type: "string", default: "20" },
	},
});
if (!values.folder || !values.run) {
	console.error("usage: --folder <project folder> --run <graph>/<run>");
	process.exit(2);
}
const folder = canonicalFolder(values.folder);
const gbench = values.gbench
	? [values.gbench]
	: ["bun", join(import.meta.dir, "../../apps/gbench/src/main.ts")];
const benchHome = benchHomeFolder();
const key = projectKeys(benchHome).find((each) =>
	readFileSync(join(benchHome, "instances", `${each}.json`), "utf8").includes(
		JSON.stringify(folder).slice(1, -1),
	),
);
if (!key)
	throw new Error(`no running instance of ${folder} under ${benchHome}`);
const record = JSON.parse(
	readFileSync(join(benchHome, "instances", `${key}.json`), "utf8"),
) as InstanceRecord;

const ms = async (what: () => unknown) => {
	const started = performance.now();
	await what();
	return Math.round(performance.now() - started);
};
const median = async (what: () => unknown, times = 3) => {
	const each: number[] = [];
	for (let n = 0; n < times; n++) each.push(await ms(what));
	return each.sort((a, b) => a - b)[Math.floor(times / 2)] as number;
};
const verb =
	(...args: string[]) =>
	() => {
		const done = spawnSync(gbench[0] as string, [...gbench.slice(1), ...args], {
			cwd: folder,
			encoding: "utf8",
			windowsHide: true,
		});
		if (done.status !== 0) throw new Error(`${args.join(" ")}: ${done.stderr}`);
	};
/** CPU seconds the process has used so far. */
const cpuSeconds = (pid: number): number =>
	process.platform === "win32"
		? Number(
				spawnSync(
					"powershell",
					[
						"-NoProfile",
						"-Command",
						`[int](Get-Process -Id ${pid}).TotalProcessorTime.TotalMilliseconds`,
					],
					{ encoding: "utf8", windowsHide: true },
				).stdout,
			) / 1000
		: Number(readFileSync(`/proc/${pid}/stat`, "utf8").split(" ")[13] ?? 0) /
			100;

const page = `http://127.0.0.1:${record.port}`;
const open = await median(async () => {
	const outcome = await openProject(benchHome, key, {
		answers: async (listed) => (await pingOf(listed)) !== null,
		start: () => Promise.reject(new Error("the instance must be up")),
		purge: () => Promise.reject(new Error("not used")),
	});
	if (!("redirect" in outcome)) throw new Error(JSON.stringify(outcome));
	// as a browser does: `localhost`, ::1 tried first (curl, as Bun's own fetch falls back at once)
	spawnSync("curl", ["-s", "-o", devNull, outcome.redirect], {
		windowsHide: true,
	});
});
const state = await median(async () => {
	await (await fetch(`${page}/api/state`)).text();
});
const wait = await median(verb("wait", values.run));
const graph = values.run.split("/")[0] as string;
const show = await median(verb("show", graph));
const idleS = Number(values["idle-s"]);
// the page held open, as the person keeps it: its live feed
const held = new AbortController();
void fetch(`${page}/api/live`, { signal: held.signal })
	.then((feed) => feed.text())
	.catch(() => undefined);
const before = cpuSeconds(record.pid);
await Bun.sleep(idleS * 1000);
const idle = ((cpuSeconds(record.pid) - before) / idleS) * 100;
held.abort();
console.log(
	JSON.stringify({
		openMs: open,
		apiStateMs: state,
		waitMs: wait,
		showMs: show,
		idleCpuPercent: Math.round(idle * 10) / 10,
	}),
);
