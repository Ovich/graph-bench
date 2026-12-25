// V5-2: `#exp:<n>/<version>` the experiment doesn't hold opens its not-found state in `show`'s words, never an empty
// version panel ("No replay of v1.") read from the bench.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment } from "./experiment.fixture";
import { ExperimentPage } from "./experiment-page";

const pageAt = (version: string) =>
	renderToStaticMarkup(
		<ExperimentPage
			experiment={experiment}
			place={{ experiment: experiment.n, version }}
			liveSeq={0}
			onAddress={() => {}}
		/>,
	);

test("V5-2: a version the experiment doesn't hold is said so, with its versions, never an empty panel", () => {
	const html = pageAt("v7");
	expect(html).toContain('data-testid="version-missing"');
	expect(html).toContain("exp:1 has no v7: its versions: original, v2, v3");
	expect(html).not.toContain("No replay of");
});

test("V5-2: a version it holds is read, no not-found state", () => {
	expect(pageAt("v2")).not.toContain('data-testid="version-missing"');
});
