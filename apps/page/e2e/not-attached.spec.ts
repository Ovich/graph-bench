import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// Runs recorded, and no server attached now (stopped for good, or another checkout's): their runs are listed, their graphs
// in the filter, a run opens on Calls, and the Graph tool says when it draws, asking the server nothing.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const shopEntry = resolve(
	import.meta.dirname,
	"../../gbench/src/experiment/shop.fixture",
);

for (const viewport of [
	{ width: 1920, height: 1080 },
	{ width: 1536, height: 864 },
])
	test(`with runs recorded and no server, at ${viewport.width} wide: the graphs are there, a run is read`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const home = mkdtempSync(join(tmpdir(), "gbench-not-attached-"));
		writeFileSync(
			join(home, "langgraph.json"),
			JSON.stringify({
				node_version: "20",
				graphs: { shop: "./shop.ts:graph" },
			}),
		);
		const environment = {
			...process.env,
			HOME: home,
			USERPROFILE: home,
			GBENCH_HOME: join(home, "bench"),
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
		};
		const bun = (...args: string[]) =>
			spawnSync("bun", args, {
				cwd: home,
				windowsHide: true,
				env: environment,
				encoding: "utf8",
				timeout: 45_000,
			});
		const seeded = bun(
			"-e",
			`const { Records } = await import(${JSON.stringify(recordsEntry)});
const { recordConversations } = await import(${JSON.stringify(shopEntry)});
const records = Records.open(process.cwd(), { clock: () => new Date() });
recordConversations(records, 2);
recordConversations(records, 1, { graph: "returns", first: 2 });
records.close();`,
		);
		expect(seeded.status, seeded.stderr).toBe(0);
		const asked: string[] = [];
		page.on("request", (request) => {
			if (request.url().includes("/structure")) asked.push(request.url());
		});
		try {
			const { url } = (
				JSON.parse(bun(entry, "--json").stdout) as { data: { url: string } }
			).data;
			await page.goto(url);
			await expect(page.getByTestId("sources")).toHaveText(
				"no server attached",
			);
			await expect(page.getByTestId("sidebar-no-graph")).toHaveCount(0);

			await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
				"aria-selected",
				"true",
			);
			await expect(page.getByTestId("call-row")).toHaveCount(3);
			await page.getByTestId("graphs-filter").click();
			for (const [graph, runs] of [
				["returns", 1],
				["shop", 2],
			] as const) {
				const line = page.getByTestId(`filter-graph-${graph}`);
				await expect(line).toContainText(`${runs} run`);
				await expect(line).toHaveAttribute(
					"title",
					new RegExp(`^${graph}: ${runs} run`),
				);
				await page.getByTestId(`only-${graph}`).click();
				await expect(page.getByTestId("run-divider")).toHaveCount(runs);
				await expect(page.getByTestId("call-row")).toHaveCount(runs);
			}
			await page.keyboard.press("Escape");

			await page.getByTestId("tool-tab-graph").click();
			await expect(page.getByTestId("graph-unavailable")).toHaveText(
				"The graph is drawn once its server is attached.",
			);
			await expect(page.getByText("drawing the graph…")).toHaveCount(0);
			// a definition kept is asked for, once; no server is, again and again
			expect(asked.length).toBeLessThan(3);
		} finally {
			bun(entry, "--stop");
		}
	});
