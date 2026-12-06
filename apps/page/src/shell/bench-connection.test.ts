import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { connectionAfter, initialConnection } from "./bench-connection";

const state: InstanceState = {
	project: { folder: "/work/demo", name: "demo" },
	langgraphConfig: null,
	servers: [],
	instance: { port: 4100, startedAt: "2026-12-03T00:00:00Z", version: "0.0.0" },
	runs: [],
	activity: [],
};

test("a bench that stops answering keeps what the page showed, and says it is disconnected", () => {
	const shown = connectionAfter(initialConnection, { kind: "answered", state });
	const stopped = connectionAfter(shown, { kind: "unreachable" });
	expect(stopped).toEqual({ lastState: state, disconnected: true });
	expect(
		connectionAfter(stopped, { kind: "answered", state }).disconnected,
	).toBe(false);
});
