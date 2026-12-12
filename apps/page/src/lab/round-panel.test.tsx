import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RoundPanel, TextDiff } from "./round-panel";

test("a changed block's unchanged lines fold in changes, and all read in whole, its marks kept", () => {
	const lines = Array.from({ length: 20 }, (_, index) => `line ${index}`);
	const text = [...lines, "new"].join("\n");
	const htmlOf = (whole?: boolean) =>
		renderToStaticMarkup(
			<TextDiff
				whole={whole}
				block={{
					address: "system[0]",
					role: "system",
					type: "text",
					chars: text.length,
					cacheControl: false,
					text,
					change: "text",
					parentText: [...lines, "old"].join("\n"),
				}}
			/>,
		);
	expect(htmlOf()).toContain("18 unchanged lines");
	expect(htmlOf()).not.toContain("line 3");
	for (const html of [htmlOf(), htmlOf(true)]) {
		expect(html).toContain("+ new");
		expect(html).toContain("- old");
	}
	expect(htmlOf(true)).toContain("line 3");
	expect(htmlOf(true)).not.toContain("unchanged");
});

test("replies the agent read whole (`response.text`) show their answer, a tool call's too", () => {
	const tries = [
		[{ type: "text", text: "hello" }],
		[{ type: "tool_use", name: "book" }],
	].map((content, index) => ({
		address: `v:a/t:${index + 1}`,
		n: index + 1,
		kind: "try",
		status: "answered",
		cost: 0,
		reply: index ? "[tool_use book]" : "hello",
		response: { content },
	}));
	const html = renderToStaticMarkup(
		<RoundPanel
			lab={
				{
					name: "a",
					source: { from: "new" },
					variants: [],
					reads: [{ variant: "a", paths: ["response.text"] }],
				} as never
			}
			round={{ variant: "a", round: 1, kind: "try", tries } as never}
			liveSeq={0}
			onOpenCall={() => {}}
		/>,
	);
	expect(html).toContain("response.text: hello");
	expect(html).toContain("response.text: [tool_use book]");
	expect(html).not.toContain("undefined");
});
