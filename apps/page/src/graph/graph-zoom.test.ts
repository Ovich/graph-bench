import { describe, expect, test } from "bun:test";
import { highlightedNodeOf } from "./graph-drawing";
import {
	clampZoom,
	fitZoom,
	overflows,
	scrollAround,
	zoomIn,
	zoomOut,
	zoomWords,
} from "./graph-zoom";

describe("the graph's zoom", () => {
	test("steps by 25% and holds within 25%–400%", () => {
		expect(zoomIn(1)).toBe(1.25);
		expect(zoomOut(1)).toBe(0.75);
		expect(zoomIn(4)).toBe(4);
		expect(zoomOut(0.25)).toBe(0.25);
		expect(clampZoom(9)).toBe(4);
		expect(clampZoom(0.1)).toBe(0.25);
	});
	test("a zoom between steps goes to the neighbouring step", () => {
		expect(zoomIn(0.6)).toBe(0.75);
		expect(zoomOut(0.6)).toBe(0.5);
	});
	test("fit is the largest whole percent that shows the whole graph, within 25% and 100%", () => {
		expect(
			fitZoom({ width: 2000, height: 400 }, { width: 800, height: 600 }),
		).toBe(0.4);
		expect(
			fitZoom({ width: 1000, height: 400 }, { width: 800, height: 600 }),
		).toBe(0.8);
		expect(
			fitZoom({ width: 100, height: 100 }, { width: 800, height: 600 }),
		).toBe(1);
		expect(
			fitZoom({ width: 9000, height: 100 }, { width: 800, height: 600 }),
		).toBe(0.25);
	});
	test("says its level and keeps the point under the cursor", () => {
		expect(zoomWords(0.75)).toBe("75%");
		expect(scrollAround(100, 50, 1, 2)).toBe(250);
		expect(scrollAround(0, 0, 2, 1)).toBe(0);
	});
	test("the minimap shows only while the drawing overflows the pane", () => {
		expect(
			overflows({ width: 900, height: 100 }, { width: 800, height: 600 }),
		).toBe(true);
		expect(
			overflows({ width: 800, height: 600 }, { width: 800, height: 600 }),
		).toBe(false);
	});
});

test("a task inside a subgraph lights the node holding it", () => {
	expect(highlightedNodeOf({ namespace: "", node: "plan" })).toBe("plan");
	expect(highlightedNodeOf({ namespace: "publish:abc", node: "post" })).toBe(
		"publish",
	);
});
