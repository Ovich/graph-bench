// The examples' Agent Server, started apart (`npx @langchain/langgraph-cli dev`), may take minutes to come up: a test that
// needs it waits for it, and if it never answers is skipped with the reason, never failed. The run's last lines list it.
import { type Page, test } from "@playwright/test";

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

/** Shows a graph from its rail row; a row folded under "<n> graphs with no run" (a server with many graphs) is unfolded first. */
export async function showGraph(page: Page, graphId: string) {
	const row = page.getByTestId(`sidebar-graph-${graphId}`);
	// the rail is drawn once the graphs are read: folded or not is told only then
	await row.waitFor({ state: "attached" });
	const folded = page.locator("details.never:not([open])", { has: row });
	if (await folded.count()) await folded.locator("> summary").click();
	await row.scrollIntoViewIfNeeded();
	await row.click();
}
