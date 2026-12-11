// A call's bar (prototype `cache-phase-bar`): one 1 px line per marker of its own, prompt read then answering on the run's clock.
import { expect, test } from "bun:test";
import type { CacheCall } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { clockOf, PhaseBar } from "./phase-bar";

const call = {
	call: "0001",
	path: ["draft"],
	outcome: "read",
	cause: null,
	read: 900,
	written: 0,
	plain: 100,
	blocks: [
		{ address: "system[0]", chars: 400 },
		{ address: "messages[0].content[0]", chars: 300 },
		{ address: "messages[1].content[0]", chars: 300 },
	],
	markers: [{ block: 0 }, { block: 1 }],
	timing: { sentMs: 0, firstContentMs: 400, endedMs: 1000 },
	cost: { cost: 0.01 },
} as unknown as CacheCall;

test("a call's bar carries its own markers, each saying where it sits, and its phases", () => {
	const clock = clockOf([call]);
	if (!clock) throw new Error("no clock");
	const html = renderToStaticMarkup(
		<PhaseBar call={call} clock={clock} notes={[]} />,
	);
	expect(html.match(/data-testid="cache-marker"/g)).toHaveLength(2);
	expect(html).toContain("cache marker · system");
	expect(html).toContain("cache marker · message 1");
	expect(html).toContain('class="an"');
	expect(html).toContain('data-component="cache-phase-bar"');
});
