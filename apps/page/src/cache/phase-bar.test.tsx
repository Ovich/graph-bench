// A call's bar (prototype `cache-phase-bar`): one 1 px line per marker of its own, prompt read then answering on the run's clock.
import { expect, test } from "bun:test";
import type { CacheCall } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { clockOf, PhaseBar, PromptBar } from "./phase-bar";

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

test("a call's bar carries its phases on the run's clock", () => {
	const clock = clockOf([call]);
	if (!clock) throw new Error("no clock");
	const html = renderToStaticMarkup(<PhaseBar call={call} clock={clock} />);
	expect(html).toContain('class="an"');
	expect(html).toContain('data-component="cache-phase-bar"');
});

test("the calls view's bar starts at the left edge, as wide as its input against the widest, with the same markers", () => {
	const html = renderToStaticMarkup(
		<PromptBar call={call} widest={2000} notes={["double write with 0002"]} />,
	);
	expect(html).toContain("left:0;width:50%");
	expect(html.match(/data-testid="cache-marker"/g)).toHaveLength(2);
	expect(html).toContain("double write with 0002");
});

test("the usage pins the markers at the read's and the write's ends; the others fall inside their segment, marked ≈", () => {
	const three = {
		...call,
		read: 600,
		written: 300,
		plain: 100,
		blocks: [
			{ address: "system[0]", chars: 100 },
			{ address: "messages[0].content[0]", chars: 100 },
			{ address: "messages[1].content[0]", chars: 300 },
			{ address: "messages[2].content[0]", chars: 500 },
		],
		markers: [{ block: 0 }, { block: 2 }, { block: 3 }],
	} as unknown as CacheCall;
	const html = renderToStaticMarkup(
		<PromptBar call={three} widest={1000} notes={[]} />,
	);
	// read ends at 600 of 1000 → 60%; the write at 900 → 90%; system falls in the read, by its blocks' size
	expect(html).toContain('left:60%" title="cache marker · message 2"');
	expect(html).toContain('left:90%" title="cache marker · message 3"');
	expect(html).toContain("cache marker · system (≈)");
});

test("a bar's title says the block that changed, as the CLI does", () => {
	const html = renderToStaticMarkup(
		<PromptBar
			call={{
				...call,
				cause: "an earlier block changed",
				changedBlock: "system[1]",
			}}
			widest={2000}
			notes={[]}
		/>,
	);
	expect(html).toContain("an earlier block changed: system[1]");
});
