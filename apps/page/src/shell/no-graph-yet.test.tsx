import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NoGraphYet } from "./no-graph-yet";

test("the empty state shows the project's start command, or, with none found, the app project's wait (app-project#1261)", () => {
	const found = renderToStaticMarkup(
		<NoGraphYet
			langgraphConfig={{
				configFile: "/work/demo/langgraph.json",
				language: "python",
				graphs: ["agent_py"],
				startCommand: "langgraph dev --no-browser --port 2024",
			}}
		/>,
	);
	expect(found).toContain("langgraph dev --no-browser --port 2024");
	expect(found).toContain("agent_py");

	const none = renderToStaticMarkup(<NoGraphYet langgraphConfig={null} />);
	expect(none).toContain("App project: runs appear here");
	expect(none).not.toContain("localhost:2024");
});
