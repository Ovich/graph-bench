import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// Opening a stopped project from the index (prototype index-opening): the page at once, naming the project, while its
// bench starts; then on to the bench's page with the link's place; Back returns to the index. The index served alone,
// over a scratch home; the bench it starts is stopped by this test.
const source = (path: string) =>
	resolve(import.meta.dirname, "../../gbench/src", path);

const freePort = () =>
	new Promise<number>((done) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => done(port));
		});
	});

// a project whose bench is stopped: its records and an instance record with no pid
const seed = `const { mkdirSync, writeFileSync } = await import("node:fs");
const { basename, join } = await import("node:path");
const { Records } = await import(${JSON.stringify(source("records"))});
const { scratchRepository } = await import(${JSON.stringify(source("lib/git-fixture"))});
const instances = join(process.env.GBENCH_HOME, "instances");
mkdirSync(instances, { recursive: true });
const { main } = scratchRepository();
const records = Records.open(main, { clock: () => new Date() });
const key = basename(records.project.recordsFolder);
records.close();
writeFileSync(join(instances, key + ".json"), JSON.stringify({ folder: main, repository: main, port: 1, secret: "s", pid: null }));
process.stdout.write(JSON.stringify({ key, main }));`;

// one bench start at a time: two at once would race for the same first free port
test.describe.configure({ mode: "serial" });

for (const [viewport, colorScheme, place] of [
	[{ width: 1920, height: 950 }, "light", "#exp:2"],
	[{ width: 1536, height: 730 }, "dark", ""],
] as const)
	test(`a stopped project opens at once, then on to its bench with its place; Back is the index (${viewport.width}, ${colorScheme}, ${place || "no place"})`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.emulateMedia({ colorScheme });
		const scratch = mkdtempSync(join(tmpdir(), "gbench-opening-"));
		const env = {
			...process.env,
			GBENCH_HOME: join(scratch, "bench"),
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
		};
		const seeded = spawnSync("bun", ["-e", seed], {
			cwd: scratch,
			env,
			windowsHide: true,
			encoding: "utf8",
		});
		expect(seeded.status, seeded.stderr).toBe(0);
		const { key, main } = JSON.parse(seeded.stdout) as {
			key: string;
			main: string;
		};
		const port = await freePort();
		let index: ChildProcess | undefined;
		try {
			index = spawn("bun", [source("main.ts"), "__serve-hub", String(port)], {
				cwd: scratch,
				env,
				windowsHide: true,
				stdio: "ignore",
			});
			// as a person opens it, a browser taking it to ::1 first (OP-1)
			const hub = `http://localhost:${port}`;
			await expect
				.poll(
					() =>
						fetch(hub).then(
							({ ok }) => ok,
							() => false,
						),
					{
						timeout: 20_000,
					},
				)
				.toBe(true);
			await page.goto(`${hub}/`);
			const askedAt = Date.now();
			const opened = page.goto(`${hub}/open/${key}${place}`);
			const state = page.locator('[data-component="OpeningState"]');
			// the first paint names the project, its bench starting
			await expect(state).toContainText("starting its bench", {
				timeout: 3_000,
			});
			expect(Date.now() - askedAt).toBeLessThan(3_000);
			await expect(state).toContainText(main);
			// the head says where the index really is
			await expect(page.locator('[data-component="hub-header"]')).toContainText(
				`localhost:${port}`,
			);
			await opened;
			const sideways = await page.evaluate(
				() => document.documentElement.scrollWidth > innerWidth,
			);
			expect(sideways).toBe(false);
			// on to the bench's own page, the link's place kept (the bench writes it back encoded); with none, where it
			// lands on its own replaces the entry, never adds one
			await expect(page).toHaveURL(
				place
					? /^http:\/\/localhost:\d+\/#exp(:|%3A)2$/
					: /^http:\/\/localhost:\d+\//,
				{ timeout: 20_000 },
			);
			await page.waitForTimeout(1_500);
			await page.goBack();
			await expect(page).toHaveURL(`${hub}/`);
		} finally {
			index?.kill();
			spawnSync("bun", [source("main.ts"), "--stop"], {
				cwd: main,
				env,
				windowsHide: true,
				timeout: 30_000,
			});
		}
	});
