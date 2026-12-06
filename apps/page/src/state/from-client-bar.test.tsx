// State opened from a Client `change` row says where it came from and offers the way back (one-design#D13).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FromClientBar } from "./from-client-bar";

test("the bar names the row, the channel and the step, and goes back to Client", () => {
	const html = renderToStaticMarkup(
		<FromClientBar
			from={{ channel: "notes", step: 3, row: 7 }}
			onBack={() => {}}
		/>,
	);
	expect(html).toContain('data-component="from-client"');
	expect(html).toContain("row 7");
	expect(html).toContain("notes");
	expect(html).toContain("@3");
	expect(html).toContain("back to Client");
});
