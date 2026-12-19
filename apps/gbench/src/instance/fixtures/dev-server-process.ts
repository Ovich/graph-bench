// A LangGraph JS dev server's process in miniature: started with the command line its CLI gives the real one, whose last
// words are its parent's pid and its settings. `devServer` starts one; run as a program, this file is one.
import { serveAgent } from "./agent-server";

const ENTRYPOINT =
	"node_modules/@langchain/langgraph-api/dist/cli/entrypoint.mjs";

if (import.meta.main) {
	const { port, graph } = JSON.parse(process.argv.at(-1) ?? "{}");
	console.log(serveAgent(graph, { port }).url);
}

/** Serving `folder` at a free port, up once this settles. */
export async function devServer(folder: string, graph = "agent", port = 0) {
	const settings = {
		port,
		nWorkers: 10,
		host: "localhost",
		graph,
		cwd: folder,
	};
	const child = Bun.spawn(
		[
			process.execPath,
			"--no-env-file",
			import.meta.path,
			ENTRYPOINT,
			"1",
			JSON.stringify(settings),
		],
		{ stdout: "pipe", stderr: "inherit", windowsHide: true },
	);
	const { value } = await child.stdout.getReader().read();
	return {
		// as the bench names it: nothing else holds the port
		url: new TextDecoder()
			.decode(value)
			.trim()
			.replace("127.0.0.1", "localhost"),
		async stop() {
			child.kill();
			await child.exited;
		},
	};
}
