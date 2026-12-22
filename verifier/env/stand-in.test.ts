import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { killTree } from "../../tools/dev-field/supervisor";
import { isAlive } from "./prepared";
import { projectOnStandIn, STAND_IN_KEY } from "./stand-in";

const started: number[] = [];
const folders: string[] = [];
afterEach(() => {
	for (const pid of started.splice(0)) killTree(pid);
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});

function tempFolder(): string {
	const folder = mkdtempSync(join(tmpdir(), "stand-in-"));
	folders.push(folder);
	return folder;
}

/** The project's .env as a person reads it: its variables by name. */
function dotEnvOf(project: string): Record<string, string> {
	return Object.fromEntries(
		readFileSync(join(project, ".env"), "utf8")
			.split("\n")
			.filter((line) => line.includes("="))
			.map((line) => [
				line.slice(0, line.indexOf("=")),
				line.slice(line.indexOf("=") + 1),
			]),
	);
}

const keyless = (): NodeJS.ProcessEnv => {
	const {
		ANTHROPIC_API_KEY: _key,
		GBENCH_ANTHROPIC_API_KEY: _benchKey,
		...kept
	} = process.env;
	return kept;
};

test("a fresh env's project .env points at a live stand-in, and a call through it needs no real key", async () => {
	const project = tempFolder();
	const standIn = await projectOnStandIn(project, keyless());
	started.push(standIn.pid);

	const dotEnv = dotEnvOf(project);
	expect(dotEnv.ANTHROPIC_BASE_URL).toBe(`http://127.0.0.1:${standIn.port}`);
	expect(dotEnv.ANTHROPIC_API_KEY).toBe(STAND_IN_KEY);
	expect(dotEnv.LANGSMITH_TRACING).toBe("false");
	expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();

	const answer = await fetch(`${dotEnv.ANTHROPIC_BASE_URL}/v1/messages`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-api-key": dotEnv.ANTHROPIC_API_KEY ?? "",
			"anthropic-version": "2023-06-01",
		},
		body: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 16,
			messages: [{ role: "user", content: "Count the words of: a b c" }],
		}),
	});
	expect(answer.status).toBe(200);
	const message = (await answer.json()) as { content: { text?: string }[] };
	expect(message.content[0]?.text).toContain("stand-in");
});

test("down stops a fresh env's stand-in by its PID and says nothing is left", async () => {
	const out = tempFolder();
	const standIn = await projectOnStandIn(out, keyless());
	started.push(standIn.pid);
	const envFile = join(out, "env.json");
	writeFileSync(
		envFile,
		JSON.stringify({
			kind: "fresh",
			sha: "",
			home: out,
			gbench: "",
			page: "",
			ports: { page: 0, js: 0, py: 0, app: 0, stub: standIn.port },
			pids: [standIn.pid],
			fixtures: { runs: {}, experiments: {}, labs: {} },
			never_touch: [],
		}),
	);
	const down = Bun.spawnSync(
		[process.execPath, join(import.meta.dir, "down.ts"), "--env", envFile],
		{ env: keyless(), windowsHide: true },
	);
	const said = `${down.stdout.toString()}${down.stderr.toString()}`;
	expect(said).toContain("down: nothing left");
	expect(down.exitCode).toBe(0);
	expect(isAlive(standIn.pid)).toBe(false);
}, 30_000);
