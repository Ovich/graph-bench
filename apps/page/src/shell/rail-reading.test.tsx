// D1-8: before the state answers, the rail's footer says it is reading; folded to 48 px it hides those words, as it hides
// every footer line's, never a word per line.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

test("the reading words are a part of their own, which the folded rail hides", async () => {
	const html = renderToStaticMarkup(
		<Rail
			state={null}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded
			onFold={() => {}}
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
	expect(html).toContain(
		'<span class="srvsum" data-testid="rail-reading" title="Reading the bench…"><span>Reading the bench…</span></span>',
	);
	const sheet = await Bun.file(
		new URL("./app-shell.css", import.meta.url),
	).text();
	const folded = sheet.slice(sheet.indexOf(".app.folded {"));
	expect(folded).toMatch(/\.srvsum > span \{\s*display: none/);
});
