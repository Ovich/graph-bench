// The nodes a run's "N of M ran" counts: an outside run keeps its root nodes only, so a subgraph's box that ran with
// nothing recorded inside it is counted as the CLI counts it (findings#2.3, F10).
import { expect, test } from "bun:test";
import { countedNodesOf, ranNodesOf } from "./graph-drawing";

const leaf = (id: string, parent?: string) => ({
	id,
	parent,
	isSubgraph: false,
	isTerminal: false,
});
const box = (id: string) => ({ id, isSubgraph: true, isTerminal: false });
const start = { id: "__start__", isSubgraph: false, isTerminal: true };
const ids = (nodes: { id: string }[]) => nodes.map((node) => node.id);

test("a box with no node drawn inside counts itself: approve, publish, done ran of four", () => {
	const nodes = [
		start,
		leaf("draft"),
		leaf("approve"),
		box("publish"),
		leaf("done"),
	];
	const ran = new Set(["approve", "publish", "done"]);
	const counted = countedNodesOf(nodes, ran);
	expect(ids(counted)).toEqual(["draft", "approve", "publish", "done"]);
	expect(counted.filter((node) => ran.has(node.id))).toHaveLength(3);
});

test("a box whose root task ran and nothing inside is recorded counts itself, not its unrun node", () => {
	const nodes = [
		leaf("approve"),
		leaf("publish:post", "publish"),
		box("publish"),
		leaf("done"),
	];
	const ran = new Set(["approve", "publish", "done"]);
	expect(ids(countedNodesOf(nodes, ran))).toEqual([
		"approve",
		"publish",
		"done",
	]);
});

test("a box with nodes that ran inside counts those; one that never ran counts its nodes", () => {
	const nodes = [
		leaf("publish:post", "publish"),
		box("publish"),
		leaf("other:note", "other"),
		box("other"),
	];
	expect(
		ids(countedNodesOf(nodes, new Set(["publish", "publish:post"]))),
	).toEqual(["publish:post", "other:note"]);
	expect(ids(countedNodesOf(nodes, new Set()))).toEqual([
		"publish:post",
		"other:note",
	]);
});

test("a box that holds no node counts itself, run or not, so the total does not change from run to run", () => {
	const nodes = [leaf("approve"), box("publish")];
	expect(ids(countedNodesOf(nodes, new Set(["approve"])))).toEqual([
		"approve",
		"publish",
	]);
	expect(ids(countedNodesOf(nodes, new Set()))).toEqual(["approve", "publish"]);
});

test("T127 round 2: a node with a call ran, its task recorded or not: an app run's 1 call is 1 of 1 node ran, never 0", () => {
	const nodes = [start, leaf("profile_read")];
	const ran = ranNodesOf(new Map(), new Map([["profile_read", {}]]));
	const counted = countedNodesOf(nodes, ran);
	expect(counted.filter((node) => ran.has(node.id))).toHaveLength(1);
	expect(ranNodesOf(new Map([["a", {}]]), new Map([["b", {}]]))).toEqual(
		new Set(["a", "b"]),
	);
});
