// The compiled binary loads nothing from the project's folder (SECURITY.md): a planted `bunfig.toml` preload never
// runs, a planted `.env` never reaches the CLI or the instance. Runs the built binary named by GBENCH_BIN (CI's
// `compile` job: `GBENCH_BIN=./gbench bun test tests/compiled-binary`); skipped, saying so, when it is unset.
// No key: the `.env` holds placeholders, and its base URL is a local sink that must stay silent.
import { expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isBuilt, scratchProject, TEST_LIMIT_MS } from "./built-binary";

const PRELOAD_MARKER = "PLANTED PRELOAD RAN";

test.skipIf(!isBuilt)(
	"the built binary takes no planted bunfig.toml or .env from the project's folder (runs with GBENCH_BIN)",
	async () => {
		const { folder, gbench, remove } = scratchProject("gb-autoload-");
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
			remove();
		}
	},
	TEST_LIMIT_MS,
);
