// What breaks while an experiment's line replays, in a real bench of its own process: its page's thread, which comes back
// by itself as the replays go on; the machinery, busy, which the page does not wait for; the whole bench, killed, after
// which nothing is said to run (page-apart#D2, #D4).
import { afterEach, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import type { InstanceState, OverviewExperiment } from "@graph-bench/contracts";
import { freeLoopbackPort } from "../lib/free-port";
import { Instance } from ".";

const ends: (() => unknown)[] = [];
afterEach(async () => {
	for (const end of ends.splice(0).reverse()) await end();
});

const PAGE_ANSWERS_WITHIN_MS = 500;
const TEST_LIMIT_MS = 60_000;

/** The bench of `replaying-bench.fixture.ts`, its line's replays out and its state worked out once. */
async function replayingBench() {
	const port = freeLoopbackPort();
	const bench = Bun.spawn(
		["bun", join(import.meta.dir, "replaying-bench.fixture.ts"), `${port}`],
		{
			stdin: "pipe",
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
		},
	);
	ends.push(async () => {
		bench.kill();
		await bench.exited;
	});
	const lines = bench.stdout.getReader();
	const said = async () =>
		new TextDecoder().decode((await lines.read()).value).trim();
	const { folder } = JSON.parse(await said()) as { folder: string };
	const its = pageAt(port);
	await its.state();
	return {
		...its,
		folder,
		errors: bench.stderr,
		kill: async () => {
			bench.kill("SIGKILL");
			await bench.exited;
		},
		tell: async (line: string) => {
			bench.stdin.write(`${line}\n`);
			bench.stdin.flush();
			return said();
		},
	};
}

/** What the page reads of the bench at `port`. */
function pageAt(port: number) {
	const read = async <Answer>(path: string) =>
		(await (await fetch(`http://127.0.0.1:${port}${path}`)).json()) as Answer;
	return {
		state: () => read<InstanceState>("/api/state"),
		experiment: () => read<OverviewExperiment>("/api/experiments/1"),
		answers: () =>
			fetch(`http://127.0.0.1:${port}/api/state`, {
				signal: AbortSignal.timeout(1_000),
			}).then(
				({ ok }) => ok,
				() => false,
			),
	};
}

async function until(isSo: () => Promise<boolean>) {
	const giveUpAt = performance.now() + 20_000;
	while (!(await isSo())) {
		if (performance.now() > giveUpAt) throw new Error("not so within 20 s");
		await Bun.sleep(50);
	}
}

test.each(["end", "exit"])(
	"the page's thread gone (%s) while a line replays: another answers at the same address, and the replays go on to their end",
	async (how) => {
		const bench = await replayingBench();
		expect((await bench.experiment()).now).toMatchObject({
			what: "replaying",
			done: 0,
		});
		expect(await bench.tell(how)).toBe("told");
		await until(async () => !(await bench.answers()));
		await until(bench.answers);
		// the same line still at work, none of its replays lost
		expect((await bench.experiment()).now).toMatchObject({
			what: "replaying",
			done: 0,
		});
		expect(await bench.tell("let in")).toBe("exit 0");
		const over = await bench.experiment();
		expect(over.now).toBeUndefined();
		expect(over.versions.map(({ name }) => name)).toEqual(["original", "v1"]);
	},
	TEST_LIMIT_MS,
);

test(
	"what the page's thread throws and nothing catches is said, and the same thread goes on answering",
	async () => {
		const bench = await replayingBench();
		expect(await bench.tell("throw")).toBe("told");
		const { value } = await bench.errors.getReader().read();
		expect(new TextDecoder().decode(value)).toContain("a fault of the page's");
		expect(await bench.answers()).toBe(true);
		expect((await bench.experiment()).now?.what).toBe("replaying");
	},
	TEST_LIMIT_MS,
);

test(
	"the machinery busy for seconds: the page answers meanwhile, the line at work as it last said",
	async () => {
		const bench = await replayingBench();
		expect(await bench.tell("busy 4000")).toBe("told");
		await Bun.sleep(200);
		const began = performance.now();
		const took: number[] = [];
		while (performance.now() - began < 2_500) {
			const asked = performance.now();
			expect((await bench.state()).experiments?.count).toBe(1);
			expect((await bench.experiment()).now?.what).toBe("replaying");
			took.push(performance.now() - asked);
			await Bun.sleep(50);
		}
		expect(Math.max(...took)).toBeLessThan(PAGE_ANSWERS_WITHIN_MS);
		// and it was busy: the next line told waits for it
		expect(await bench.tell("busy 0")).toBe("told");
		expect(performance.now() - began).toBeGreaterThan(3_000);
	},
	TEST_LIMIT_MS,
);

test(
	"a bench killed while a line replays, then started: nothing is said to run, on the page nor by the command",
	async () => {
		const killed = await replayingBench();
		expect((await killed.experiment()).now?.what).toBe("replaying");
		await killed.kill();
		const saved = {
			GBENCH_HOME: process.env.GBENCH_HOME,
			GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
		};
		ends.push(() => {
			for (const [name, value] of Object.entries(saved))
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
		});
		const { folder } = killed;
		process.env.GBENCH_HOME = join(dirname(folder), ".graph-bench");
		process.env.GBENCH_NO_HUB = "1";
		const { port } = await Instance.startOrJoin(folder);
		ends.push(() => Instance.stop(folder));
		const again = pageAt(port);
		await until(again.answers);
		const { now, versions } = await again.experiment();
		expect(now).toBeUndefined();
		expect(versions.every((version) => !version.replaysIn)).toBe(true);
		const shown = await Instance.call(folder, "show", {
			verb: "show",
			args: ["exp:1"],
			flags: {},
			folder,
		});
		expect(shown.exit).toBe(0);
		expect(shown.text).toContain("stopped");
		expect(shown.text).not.toMatch(/replaying|running/);
	},
	TEST_LIMIT_MS,
);
