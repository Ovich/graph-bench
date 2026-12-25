import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The index served alone, over a scratch home: it says it is reading until its first answer, then names each repository
// once, as the project's own page does, its folders as lines under it (T26).
const source = (path: string) =>
	resolve(import.meta.dirname, "../../gbench/src", path);

const freePort = () =>
	new Promise<number>((done) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => done(port));
		});
	});

const seed = `const { mkdirSync, writeFileSync } = await import("node:fs");
const { basename, join } = await import("node:path");
const { Records } = await import(${JSON.stringify(source("records"))});
const { scratchRepository } = await import(${JSON.stringify(source("lib/git-fixture"))});
const instances = join(process.env.GBENCH_HOME, "instances");
mkdirSync(instances, { recursive: true });
const { main } = scratchRepository();
for (const folder of [main, join(main, "packages", "graph")]) {
	const records = Records.open(folder, { clock: () => new Date() });
	const key = basename(records.project.recordsFolder);
	records.close();
	writeFileSync(join(instances, key + ".json"), JSON.stringify({ folder, repository: main, port: 1, secret: "s", pid: null }));
}`;

for (const viewport of [
	{ width: 1920, height: 1080 },
	{ width: 1536, height: 864 },
])
	test(`the index says it is reading, then names the projects, at ${viewport.width} wide`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const scratch = mkdtempSync(join(tmpdir(), "gbench-index-"));
		const options = {
			cwd: scratch,
			env: { ...process.env, GBENCH_HOME: join(scratch, "bench") },
		};
		const seeded = spawnSync("bun", ["-e", seed], {
			...options,
			windowsHide: true,
			encoding: "utf8",
		});
		expect(seeded.status, seeded.stderr).toBe(0);
		const port = await freePort();
		let index: ChildProcess | undefined;
		try {
			index = spawn("bun", [source("main.ts"), "__serve-hub", String(port)], {
				...options,
				windowsHide: true,
				stdio: "ignore",
			});
			const address = `http://127.0.0.1:${port}/`;
			await expect
				.poll(
					() =>
						fetch(address).then(
							({ ok }) => ok,
							() => false,
						),
					{
						timeout: 20_000,
					},
				)
				.toBe(true);
			let answer = () => {};
			const isAsked = new Promise<void>((done) => {
				answer = done;
			});
			await page.route("**/api/projects", async (route) => {
				await isAsked;
				await route.continue();
			});
			await page.goto(address);
			// the one loader (loading-states): after 150 ms the graph mark and its words, the place busy; the head above stays put
			const loading = page.getByTestId("index-loading");
			await expect(loading).toHaveText("reading the projects…");
			await expect(loading).toHaveAttribute("aria-busy", "true");
			await expect(
				loading.locator('[data-component="LoadingMark"]'),
			).toBeVisible();
			const head = page.locator('[data-component="hub-index"] > :first-child');
			const headAt = await head.boundingBox();
			const list = page.locator('[data-component="ProjectList"]');
			await expect(list).toHaveCount(0);
			answer();
			await expect(list).toBeVisible();
			await expect(page.getByTestId("index-loading")).toHaveCount(0);
			expect(await head.boundingBox()).toEqual(headAt);
			// T26: one row per repository, its own columns, its folders as lines under it
			await expect(page.locator(".hubhead")).toHaveText(
				"ProjectBudgetLast runExperimentsOn disk",
			);
			await expect(page.getByTestId("repository-row")).toHaveCount(1);
			await expect(page.getByTestId("checkout-line").locator("a")).toHaveText([
				"main",
				/packages[\\/]graph/,
			]);
			await expect(page.locator(".hubfacts")).toContainText("1 project");
		} finally {
			index?.kill();
		}
	});
