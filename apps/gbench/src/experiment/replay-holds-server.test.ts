// A replay sent holds its version's server until it is back: no other line or run stops it meanwhile.
import { expect, test } from "bun:test";
import { Versions } from "../versions";
import { replaySender } from "./replays";
import { shopWith } from "./shop.fixture";

test("a replay counts as out on its version's server from when it is sent until it is back", async () => {
	const { records, context } = shopWith();
	const at = Versions.at(context);
	const version = Versions.named(at, "original");
	const target = {
		version,
		served: {},
		connection: { url: "http://127.0.0.1:1", headers: {} },
		assistantId: "a1",
		steps: ["write"],
	} as never;
	const found = {
		name: "r1",
		graph: "shop",
		node: "write",
		state: {},
		enclosing: [],
		configurable: {},
		startedAt: new Date().toISOString(),
	} as never;
	const sent = replaySender(records, at, { safe: [] }).replay(
		target,
		found,
		"exp:1/r1/original/1",
	);
	expect(Versions.isRunOnServers(records)).toBe(true);
	await sent.catch(() => {});
	expect(Versions.isRunOnServers(records)).toBe(false);
	records.close();
}, 30_000);
