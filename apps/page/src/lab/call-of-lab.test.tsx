// from-request#1255: a lab with no call says what it came from; an imported request by its file's name.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CallOfLab } from "./call-of-lab";

test("an imported request reads 'imported request <file>' in the round's call slot", () => {
	const html = renderToStaticMarkup(
		<CallOfLab
			source={{ from: "request", file: "app-turn.json" }}
			onOpenCall={() => {}}
			className="c"
		/>,
	);
	expect(html).toContain('data-component="lab-round-call"');
	expect(html).toContain("imported request app-turn.json");
});
