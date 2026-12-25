// The Runs page with nothing to list says what was asked for as the rest of the page does.
import { expect, test } from "bun:test";
import { idSaidOf } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { NothingToShow } from "./nothing-to-show";

test("a thread with no run is said by as many letters as tell it from the others", () => {
	const html = renderToStaticMarkup(
		<NothingToShow
			asked={{
				range: { when: "today" },
				graphs: [],
				thread: "upB-thread-1",
			}}
			answer={{}}
			threadWord={(thread) => idSaidOf(thread, ["upB-thread-0"])}
			hasRuns
			hasGraphs
			isAppRunning={false}
			onAsked={() => {}}
		/>,
	);
	expect(html).toContain("No run on thread upB-thread-1 today.");
});

test("with no run at all, an app that runs is used next, not attached", () => {
	const html = (isAppRunning: boolean) =>
		renderToStaticMarkup(
			<NothingToShow
				asked={{ range: { when: "today" }, graphs: [] }}
				answer={{}}
				threadWord={String}
				hasRuns={false}
				hasGraphs={false}
				isAppRunning={isAppRunning}
				onAsked={() => {}}
			/>,
		);
	expect(html(true)).toContain("Your app is running");
	expect(html(true)).not.toContain("attach");
	expect(html(false)).toContain("attach your graph");
});
