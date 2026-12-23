// A case kept simply appears: its graph's count grows, no "+n" flashing beside it (0.3.0, two motions only).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CasePool } from "./case-pool";

test("the count alone, no slot for what was just added", () => {
	const html = renderToStaticMarkup(
		<CasePool
			pool={[
				{
					graph: "intake",
					kept: 3,
					from: { app: 3, server: 0 },
					tags: {},
					stale: 0,
				},
			]}
			recording={{ on: true } as never}
			now={Date.parse("2026-12-22T10:00:00Z")}
		/>,
	);
	expect(html).toContain(">3</b>");
	expect(html).not.toContain("pool-grew");
});
