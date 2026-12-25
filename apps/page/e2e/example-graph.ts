// The examples' Agent Server, started apart (`npx @langchain/langgraph-cli dev`), may take minutes to come up: a test that
// needs it waits for it, and if it never answers is skipped with the reason, never failed. The run's last lines list it.
import { expect, type Page, test } from "@playwright/test";

/** How long a slow `npx` is waited for. */
const WAIT_MS = 180_000;

/** Skips the test, with why, when the example graph at `url` is not set or does not answer in time. */
export async function needsExampleGraph(url: string | undefined, name: string) {
	test.skip(!url, `${name} is not served: set its GBENCH_EXAMPLE_ variable`);
	test.setTimeout(test.info().timeout + WAIT_MS);
	const until = Date.now() + WAIT_MS;
	while (Date.now() < until) {
		const ok = await fetch(`${url}/ok`).then(
			(answer) => answer.ok,
			() => false,
		);
		if (ok) return;
		await new Promise((done) => setTimeout(done, 2_000));
	}
	test.skip(
		true,
		`the example graph at ${url} did not answer in ${WAIT_MS / 1000} s (npx slow or offline)`,
	);
}

/** Shows a graph, one that never ran too: `g`, its name, Enter. Its picture is shown; a press on a view goes on from there. */
export async function showGraph(page: Page, graphId: string) {
	// the graphs are listed once the bench's state is read: asked again until the graph is reached
	await expect(async () => {
		await page.keyboard.press("Escape");
		await page.locator("body").click({ position: { x: 5, y: 5 } });
		// the graphs are gone through in Graph; in another view `g` opens the filter
		await page.keyboard.press("4");
		await page.keyboard.press("g");
		await page
			.getByTestId("graph-switcher-filter")
			.fill(graphId, { timeout: 2_000 });
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("address-bar")).toContainText(graphId, {
			timeout: 2_000,
		});
	}).toPass({ timeout: 20_000 });
}
