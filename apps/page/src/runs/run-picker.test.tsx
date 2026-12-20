// The code column of the run list: only for runs of several checkouts, its commit never cut.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CodeOf } from "./run-picker";

const shown = (at: string) =>
	renderToStaticMarkup(<CodeOf code={{ at, checkout: "C:/wt/fixes" }} />);

test("the branch may be cut, the commit apart from it; either alone when the other is not known", () => {
	expect(shown("fix-refunds@6afc915+")).toBe(
		'<span class="rrcode" title="fix-refunds@6afc915+ · C:/wt/fixes"><span>fix-refunds</span>@6afc915+</span>',
	);
	expect(shown("6afc915")).toContain("<span></span>6afc915</span>");
	expect(shown("main")).toContain("<span>main</span></span>");
	expect(renderToStaticMarkup(<CodeOf />)).toBe(
		'<span class="rrcode"><span></span></span>',
	);
});
