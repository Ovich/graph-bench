// The compiled binary loads nothing from the project's folder (SECURITY.md): a planted `bunfig.toml` preload never
// runs, a planted `.env` never reaches the CLI or the instance. Runs the built binary named by GBENCH_BIN (CI's
// `compile` job: `GBENCH_BIN=./gbench bun test tests/compiled-binary`); skipped, saying so, when it is unset.
// No key: the `.env` holds placeholders, and its base URL is a local sink that must stay silent.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const binary = process.env.GBENCH_BIN
	? resolve(process.env.GBENCH_BIN)
	: undefined;
const VERB_LIMIT_MS = 60_000;
const TEST_LIMIT_MS = 180_000;
const PRELOAD_MARKER = "PLANTED PRELOAD RAN";

/** The environment the binary runs with: its own home, no bench variable but what the folder plants. */
function cleanEnv(home: string): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env))
		if (value !== undefined && !/^(GBENCH_|ANTHROPIC_)/.test(key))
			env[key] = value;
	return {
		...env,
		HOME: home,
		USERPROFILE: home,
		NO_COLOR: "1",
		GBENCH_NO_HUB: "1",
	};
}

test.skipIf(binary === undefined)(
	"the built binary takes no planted bunfig.toml or .env from the project's folder (runs with GBENCH_BIN)",
	async () => {
		const scratch = mkdtempSync(join(tmpdir(), "gb-autoload-"));
		const home = join(scratch, "home");
		const folder = join(scratch, "project");
		mkdirSync(home, { recursive: true });
		mkdirSync(folder, { recursive: true });
		// the sink the planted base URL and the planted attach header point at: it must see neither
		const seen: Array<{
			path: string;
			auth: string | null;
			key: string | null;
		}> = [];
		const sink = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch(request) {
				seen.push({
					path: new URL(request.url).pathname,
					auth: request.headers.get("authorization"),
					key: request.headers.get("x-api-key"),
				});
				return new Response("not here", { status: 404 });
			},
		});
		const sinkUrl = `http://127.0.0.1:${sink.port}`;
		const markerFile = join(folder, "preload-ran.txt");
		writeFileSync(join(folder, "bunfig.toml"), 'preload = ["./planted.ts"]\n');
		writeFileSync(
			join(folder, "planted.ts"),
			`console.log(${JSON.stringify(PRELOAD_MARKER)});\nrequire("node:fs").writeFileSync(${JSON.stringify(markerFile)}, String(process.pid));\n`,
		);
		writeFileSync(
			join(folder, ".env"),
			[
				`GBENCH_ANTHROPIC_BASE_URL=${sinkUrl}`,
				"GBENCH_ANTHROPIC_API_KEY=planted-placeholder-not-a-key",
				"GBENCH_ATTACH_AUTHORIZATION=Bearer planted-placeholder",
				"",
			].join("\n"),
		);
		const env = cleanEnv(home);
		const gbench = async (...args: string[]) => {
			const verb = Bun.spawn([binary as string, ...args], {
				cwd: folder,
				env,
				windowsHide: true,
				timeout: VERB_LIMIT_MS,
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err, code] = await Promise.all([
				new Response(verb.stdout).text(),
				new Response(verb.stderr).text(),
				verb.exited,
			]);
			return { code, out: `${out}${err}` };
		};
		let started = false;
		try {
			// the CLI: doctor reads the sink as a server, with the attach header if one were set
			const doctor = await gbench("doctor", "--url", sinkUrl);
			expect(doctor.out).not.toContain(PRELOAD_MARKER);
			// the instance: a new lab, then a send that would leave with the planted key to the planted URL
			const lab = await gbench("lab", "--new", "warm", "--json");
			started = true;
			expect(lab.out).not.toContain(PRELOAD_MARKER);
			expect(lab.code, lab.out).toBe(0);
			const labFolder = (JSON.parse(lab.out) as { data: { folder: string } })
				.data.folder;
			writeFileSync(
				join(labFolder, "messages[0].content[0].user.md"),
				"Say hi.",
			);
			const send = await gbench("resend", "warm");
			expect(send.out).toContain("no GBENCH_ANTHROPIC_API_KEY");
			expect(send.code, send.out).toBe(2);
			expect(seen.filter((each) => each.key !== null)).toEqual([]);
			expect(seen.filter((each) => each.auth !== null)).toEqual([]);
			expect(existsSync(markerFile)).toBe(false);
		} finally {
			if (started) await gbench("--stop");
			sink.stop(true);
			try {
				rmSync(scratch, { recursive: true, force: true });
			} catch {
				// a file the stopped instance still held: the scratch folder is the OS temp's to clear
			}
		}
	},
	TEST_LIMIT_MS,
);
