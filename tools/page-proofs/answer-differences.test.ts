import { expect, test } from "bun:test";
import { differencesOf } from "./answer-differences";

const STARTED = "2026-01-02T00:00:00.000Z";
const answer = (body: unknown, head = "200 application/json") =>
	`${head}\n${JSON.stringify(body)}`;

test("a difference is named by its path in the JSON, a missing entry too", () => {
	const was = answer({ list: [{ words: "one" }, { words: "two" }] });
	const is = answer({ list: [{ words: "other" }] });
	expect(differencesOf("/api/experiments", was, is, STARTED)).toEqual([
		{ path: "list[0].words", was: "one", is: "other" },
		{ path: "list[1]", was: { words: "two" }, is: undefined },
	]);
});

test("another status differs, whatever the body", () => {
	const paths = differencesOf(
		"/api/labs",
		answer({}),
		answer({}, "404 application/json"),
		STARTED,
	).map(({ path }) => path);
	expect(paths).toEqual(["(status and type)"]);
});

test("a moment may differ where both are later than the records given, no other", () => {
	const moments = (was: string, is: string) =>
		differencesOf("/api/runs", answer({ to: was }), answer({ to: is }), STARTED)
			.length;
	expect(moments("2026-01-02T00:00:01.000Z", "2026-01-02T00:01:00.000Z")).toBe(
		0,
	);
	expect(moments("2026-01-01T00:00:01.000Z", "2026-01-02T00:01:00.000Z")).toBe(
		1,
	);
});

test("a range's stamp may differ, a run's may not", () => {
	const stamps = (route: string) =>
		differencesOf(
			route,
			answer({ stamp: "a.1" }),
			answer({ stamp: "b.1" }),
			STARTED,
		).length;
	expect(stamps("/api/range/:view")).toBe(0);
	expect(stamps("/api/runs/:graphId/:run")).toBe(1);
});
