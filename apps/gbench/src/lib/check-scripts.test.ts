// V1-55: a reader or a check declaring `export const nodes = ["*"]` is given every node, as `"*"` is.
import { expect, test } from "bun:test";
import { nodesIn, type ScriptInput } from "./check-scripts";

const nodes = [
	{ node: "intake", output: 1 },
	{ node: "reply", output: 2 },
] as unknown as ScriptInput["nodes"];

test('["*"] gives every node, as "*" does; named nodes only those', () => {
	expect(nodesIn(nodes, ["*"])).toEqual(nodes);
	expect(nodesIn(nodes, "*")).toEqual(nodes);
	expect(nodesIn(nodes, ["reply"])).toEqual([nodes[1]] as ScriptInput["nodes"]);
});
