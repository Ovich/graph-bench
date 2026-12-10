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
	recording: { on: false },
};

test("a bench that stops answering keeps what the page showed, and says it is disconnected", () => {
	const shown = connectionAfter(initialConnection, { kind: "answered", state });
	const once = connectionAfter(shown, { kind: "unreachable" });
	expect(once.disconnected).toBe(false);
	const twice = connectionAfter(once, { kind: "unreachable" });
	const stopped = connectionAfter(twice, { kind: "unreachable" });
	expect(stopped).toEqual({ lastState: state, disconnected: true, missed: 3 });
	expect(
		connectionAfter(stopped, { kind: "answered", state }).disconnected,
	).toBe(false);
});

test("aborted polls between answers never toggle the page: a miss, an answer, a miss, an answer stay connected", () => {
	let connection = connectionAfter(initialConnection, {
		kind: "answered",
		state,
	});
	for (let i = 0; i < 10; i++) {
		connection = connectionAfter(connection, { kind: "unreachable" });
		expect(connection.disconnected).toBe(false);
		connection = connectionAfter(connection, { kind: "answered", state });
		expect(connection.disconnected).toBe(false);
	}
});
