import { expect, test } from "bun:test";
import type { Block } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ContextBlocks } from "./call-view";

const block = (address: string, text: string): Block => ({
	address,
	role: "user",
	type: "text",
	chars: text.length,
	cacheControl: false,
	text,
});

test("the context marks the block where the cached prefix ends, as the CLI words it (US10, D8)", () => {
	const html = renderToStaticMarkup(
		<ContextBlocks
			blocks={[
				block("system[0]", "rules"),
				block("messages[0].content[0]", "ask"),
			]}
			prefixEnd={{ address: "system[0]", inferred: true }}
		/>,
	);
	expect(html).toContain(
		"cached prefix ends here (inferred from token counts)",
	);
	expect(html.indexOf("cached-prefix-end")).toBeLessThan(
		html.indexOf("messages[0].content[0]"),
	);
});
