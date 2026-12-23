// W-10: an identifier in the cases grid and in the menu at the left goes over lines after an underscore, never inside a
// word (D1-7's UnderscoreBreaks), as the rail's graph names and the labs' names do. Their `overflow-wrap: anywhere` stays
// (T135: never cut): it breaks inside a part only where that part alone is wider than its room.
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseGrid } from "../experiment/case-grid";
import { Rail } from "./rail";

test("a case's name in the cases grid breaks after its underscores only", async () => {
	const html = renderToStaticMarkup(
		<CaseGrid
			name="profile_reading-3_turn"
			rows={[]}
			a="original"
			b="v1"
			unanswered="not judged yet"
			isCompact={false}
			onPair={() => {}}
		/>,
	);
	expect(html).toContain(
		'<code>profile_<wbr/><span class="whole-word">reading-3</span>_<wbr/>turn</code>',
	);
});

test("the project's name in the menu at the left breaks after its underscores only", async () => {
	const html = renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [],
					notAttached: [],
					instance: {},
					project: { folder: "C:\\work\\field_project", name: "field_project" },
				} as unknown as InstanceState
			}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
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
	expect(html).toContain("field_<wbr/>project");
});
