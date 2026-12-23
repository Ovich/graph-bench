// D1-8, reworked (0.3.0, two motions only): the rail is a menu, and a menu still reading shows nothing new: no words, no
// placeholder bars; its rows appear as they come. The footer keeps its theme switch.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

test("before the state answers, the rail says nothing of reading and draws no placeholder", () => {
	const html = renderToStaticMarkup(
		<Rail
			state={null}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded
			onFold={() => {}}
			onNowShown={false}
			onNow={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).not.toContain("rail-reading");
	expect(html).not.toContain("Reading the bench");
	expect(html).not.toContain("rail-sk");
	expect(html).toContain('data-testid="theme-toggle"');
});
