import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// Runs recorded, and no server attached now (stopped for good, or another checkout's): their graphs are listed and
// marked, a run opens on Calls, and the Graph tool says when it draws, asking the server nothing.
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
			const listed = page.getByTestId("sidebar-not-attached");
			await expect(listed).toContainText("not attached");
			// doc 1374: the row says when it last ran, its runs counted in its tooltip
			await expect(listed.getByTestId("sidebar-graph-shop")).toHaveAttribute(
				"title",
				/\b2 runs\b/,
			);
			await expect(page.getByTestId("sidebar-no-graph")).toHaveCount(0);

			for (const graph of ["returns", "shop"]) {
				await page.getByTestId(`sidebar-graph-${graph}`).click();
				await expect(page.getByTestId("graph-name")).toHaveText(graph);
				await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
					"aria-selected",
					"true",
				);
				await expect(page.getByTestId("call-row")).toHaveCount(1);
			}

			await page.getByTestId("tool-tab-graph").click();
			await expect(page.getByTestId("graph-unavailable")).toHaveText(
				"The graph is drawn once its server is attached. The run is read from the records.",
			);
			await expect(page.getByText("drawing the graph…")).toHaveCount(0);
			expect(asked).toEqual([]);
		} finally {
			bun(entry, "--stop");
		}
	});
