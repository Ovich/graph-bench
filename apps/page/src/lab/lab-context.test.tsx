import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TextDiff } from "./lab-context";
import { asRead } from "./reply-reading";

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
	const tries = [{ reply: "hello" }, { reply: "[tool_use book]" }];
	const words = tries.map((each) => asRead(each as never, ["response.text"]));
	expect(words).toEqual(["hello", "[tool_use book]"]);
});
