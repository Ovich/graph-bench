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
	expect(none).toContain("App project: no run yet.");
	expect(none).not.toContain("localhost:2024");
});

test("T126 V2-14: the empty page says the CLI's store capture line, and an app project its own line", () => {
	const status = {
		recording: "recording: off",
		storeCapture:
			"store capture: off (no server here loads the hook: gbench capture on, or gbench record <your app's command>)",
		servers: {},
	};
	expect(
		renderToStaticMarkup(
			<NoGraphYet langgraphConfig={undefined} status={status} />,
		),
	).toContain("store capture: off (no server here loads the hook");
	const app = renderToStaticMarkup(
		<NoGraphYet
			langgraphConfig={null}
			status={{
				...status,
				appProject:
					"app project: no run yet; capture its calls, or bring recorded requests in from a folder",
			}}
		/>,
	);
	expect(app).toContain("app project: no run yet; capture its calls");
	expect(app).toContain("store capture: off");
});
