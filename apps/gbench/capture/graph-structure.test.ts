// The Python hook's `graph_structure` line: a graph an app runs in its own process, drawn once as LangGraph draws it.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHookLoadedWithoutCaptureDir } from "./capture-harness.ts";

const drawnBy = async (runs: string) => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-structure-"));
	const answer = await runHookLoadedWithoutCaptureDir(
		"python",
		`import asyncio, glob, json, os
os.environ["GBENCH_CAPTURE_DIR"] = os.getcwd()
open("recording", "w").close()
from typing import TypedDict
from langgraph.graph import START, StateGraph
class Topic(TypedDict, total=False):
    topic: str
def graph(name, **nodes):
    made = StateGraph(Topic)
    for node, does in nodes.items():
        made.add_node(node, does)
        made.add_edge(START, node)
    return made.compile(name=name)
inner = graph("inner", think=lambda state: {"topic": "x"})
outer = graph("outer", research=inner)
${runs}
import threading
[each.join() for each in threading.enumerate() if each is not threading.main_thread()]
lines = [json.loads(line) for name in glob.glob("*.jsonl") for line in open(name)]
print(json.dumps([line for line in lines if line["type"] == "graph_structure" or line.get("phase") == "hook_error"]))`,
		folder,
	);
	return JSON.parse(answer) as {
		graph: string;
		where?: string;
		xray: { nodes: { id: string }[] };
		flat: { nodes: { id: string }[] };
	}[];
};

test("a Python app's graph is drawn once, its subgraph inside it; a server's run draws none", async () => {
	const [drawn, ...more] = await drawnBy(`
outer.invoke({"topic": "a"})
asyncio.run(outer.ainvoke({"topic": "b"}))
inner.invoke({"topic": "c"}, {"metadata": {"run_id": "r1"}})`);
	expect(more).toEqual([]);
	expect(drawn?.graph).toBe("outer");
	const idsOf = (form: "xray" | "flat") =>
		drawn?.[form].nodes.map(({ id }) => id).filter((id) => id[0] !== "_");
	expect(idsOf("flat")).toEqual(["research"]);
	expect(idsOf("xray")).toEqual(["research:think"]);
}, 120_000);

test("a graph that cannot be drawn is the hook's error, never the app's", async () => {
	const said = await drawnBy(`
outer.get_graph = lambda **_: 1 / 0
assert outer.invoke({"topic": "a"})["topic"] == "x"
inner.invoke({"topic": "b"})`);
	expect(said.map(({ where, graph }) => [where, graph])).toEqual([
		["graph structure", "outer"],
		[undefined, "inner"],
	]);
}, 120_000);
