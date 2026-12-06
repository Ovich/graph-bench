import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NoGraphYet } from "./no-graph-yet";

test("the empty state shows the project's start command, or the connect guide when none was found", () => {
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
	expect(none).toContain("No langgraph.json found");
	expect(none).toContain("graph-bench#connect-your-project");
});
