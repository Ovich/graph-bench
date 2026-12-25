// tools/real-key.mjs: the person's key in this machine's environment never reaches what our tooling starts (T142).
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	REAL_KEY_REMOVED_LINE,
	removeRealKeyFromThisProcess,
	withoutRealKey,
} from "./real-key.mjs";

const FAKE_KEYS = {
	GBENCH_ANTHROPIC_API_KEY: "sk-ant-t142-bench-fake",
	ANTHROPIC_API_KEY: "sk-ant-t142-app-fake",
};

function collectLines() {
	const said: string[] = [];
	return { said, say: (line: string) => said.push(line) };
}

test("both keys are removed and the run says so once", () => {
	const { said, say } = collectLines();
	const given = { ...FAKE_KEYS, PATH: "/bin" };
	const kept = withoutRealKey(given, say);
	expect(kept).toEqual({ PATH: "/bin" });
	expect(said).toEqual([REAL_KEY_REMOVED_LINE]);
	expect(given.GBENCH_ANTHROPIC_API_KEY).toBe(
		FAKE_KEYS.GBENCH_ANTHROPIC_API_KEY,
	);
});

test("with no key there is nothing to say", () => {
	const { said, say } = collectLines();
	expect(withoutRealKey({ PATH: "/bin" }, say)).toEqual({ PATH: "/bin" });
	expect(said).toEqual([]);
});

test("GBENCH_ALLOW_REAL_KEY=1 keeps the keys, silently", () => {
	const { said, say } = collectLines();
	const given = { ...FAKE_KEYS, GBENCH_ALLOW_REAL_KEY: "1" };
	expect(withoutRealKey(given, say)).toEqual(given);
	expect(said).toEqual([]);
});

test("any other GBENCH_ALLOW_REAL_KEY value still removes them", () => {
	const { say } = collectLines();
	const kept = withoutRealKey(
		{ ...FAKE_KEYS, GBENCH_ALLOW_REAL_KEY: "yes" },
		say,
	);
	expect(kept).toEqual({ GBENCH_ALLOW_REAL_KEY: "yes" });
});

test("removed from this process's own environment, so every child inherits none", () => {
	const { said, say } = collectLines();
	const environment: Record<string, string | undefined> = { ...FAKE_KEYS };
	removeRealKeyFromThisProcess(environment, say);
	expect(environment).toEqual({});
	expect(said).toEqual([REAL_KEY_REMOVED_LINE]);
});

/** A child's view of the keys it inherited, started by `command` with the fake keys set. */
function keysSeenUnder(command: string[], extra: Record<string, string> = {}) {
	const {
		GBENCH_ANTHROPIC_API_KEY: _bench,
		ANTHROPIC_API_KEY: _app,
		GBENCH_ALLOW_REAL_KEY: _allow,
		...shell
	} = process.env;
	const ran = spawnSync(command[0] as string, command.slice(1), {
		cwd: resolve(import.meta.dir, ".."),
		env: { ...shell, ...FAKE_KEYS, ...extra },
		encoding: "utf8",
		timeout: 60_000,
		windowsHide: true,
	});
	return { out: ran.stdout, said: ran.stderr, status: ran.status };
}

const printKeys = `console.log([process.env.GBENCH_ANTHROPIC_API_KEY ?? "none", process.env.ANTHROPIC_API_KEY ?? "none"].join(","))`;

test(
	"capped-run hands its command no key and says so",
	() => {
		const seen = keysSeenUnder([
			"node",
			"tools/capped-run.mjs",
			"--memory-mb",
			"0",
			"node",
			"-e",
			printKeys,
		]);
		expect(seen.out.trim()).toBe("none,none");
		expect(seen.said).toContain(REAL_KEY_REMOVED_LINE);
		expect(seen.status).toBe(0);
	},
	{ timeout: 60_000 },
);

test(
	"the bun test preload removes the keys from the test process",
	() => {
		const seen = keysSeenUnder([
			process.execPath,
			"--preload",
			"./tools/real-key-preload.ts",
			"-e",
			printKeys,
		]);
		expect(seen.out.trim()).toBe("none,none");
		expect(seen.said).toContain(REAL_KEY_REMOVED_LINE);
	},
	{ timeout: 60_000 },
);

test("both bunfig.toml load the preload for bun test", () => {
	for (const [bunfig, preload] of [
		["../bunfig.toml", "./tools/real-key-preload.ts"],
		["../apps/page/bunfig.toml", "../../tools/real-key-preload.ts"],
	] as const) {
		const text = readFileSync(resolve(import.meta.dir, bunfig), "utf8");
		expect(text).toContain(`preload = ["${preload}"]`);
	}
});

test.skipIf(process.platform !== "win32")(
	"capped-run.ps1, started alone, hands its command no key and says so",
	() => {
		const seen = keysSeenUnder(
			[
				"powershell.exe",
				"-NoProfile",
				"-ExecutionPolicy",
				"Bypass",
				"-File",
				"tools/capped-run.ps1",
				"-MemoryMB",
				"0",
			],
			{ CAPPED_RUN_ARGV: JSON.stringify(["node", "-e", printKeys]) },
		);
		expect(seen.out.trim()).toBe("none,none");
		expect(seen.said).toContain(REAL_KEY_REMOVED_LINE);
	},
	{ timeout: 60_000 },
);
