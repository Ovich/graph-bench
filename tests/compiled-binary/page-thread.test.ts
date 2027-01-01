// The built binary serves the page from its thread, a file of its own in the binary the build has to name: the page, its
// script and an answer handed on, at the address the bench prints; the machinery, on its own port, has no page.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isBuilt, scratchProject, TEST_LIMIT_MS } from "./built-binary";

test.skipIf(!isBuilt)(
	"the built binary's page, its script and its state are answered by the page's thread (runs with GBENCH_BIN)",
	async () => {
		const { home, gbench, remove } = scratchProject("gb-page-thread-");
		let started = false;
		try {
			const brief = await gbench();
			started = true;
			expect(brief.code, brief.out).toBe(0);
			const address = /^page (http:\/\/localhost:\d+\/)/m.exec(brief.out)?.[1];
			expect(address, brief.out).toBeDefined();
			const page = await fetch(address as string);
			expect(page.headers.get("content-type")).toContain("text/html");
			const script = /<script[^>]* src="([^"]+)"/.exec(await page.text())?.[1];
			const asset = await fetch(new URL(script as string, address));
			expect(asset.headers.get("content-type")).toContain("javascript");
			expect((await asset.text()).length).toBeGreaterThan(100_000);
			const state = await fetch(new URL("/api/state", address));
			expect(await state.json()).toHaveProperty("project");

			const instances = join(home, ".graph-bench", "instances");
			const [file] = readdirSync(instances).filter((name) =>
				/^[^.]+\.json$/.test(name),
			);
			const { port, commandsPort } = JSON.parse(
				readFileSync(join(instances, file as string), "utf8"),
			);
			expect(commandsPort).not.toBe(port);
			const machinery = `http://127.0.0.1:${commandsPort}`;
			// every read is the page thread's (page-apart#D1): this port keeps the commands and the acts
			expect((await fetch(`${machinery}/api/state`)).status).toBe(404);
			expect((await fetch(machinery)).status).toBe(404);
		} finally {
			if (started) await gbench("--stop");
			remove();
		}
	},
	TEST_LIMIT_MS,
);
