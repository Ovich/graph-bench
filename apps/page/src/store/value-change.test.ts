// What a write did to a value, as a cell says it: each path it changed with its new value, those where the other side
// differs first.
import { expect, test } from "bun:test";
import {
	addedPaths,
	editedPaths,
	isSame,
	pathChangesOf,
	pathWords,
	valueAt,
} from "./value-change";

test("a value's changed paths are its leaves, named as the value viewer names them", () => {
	const old = { bio: { text: "a", lang: "en" }, tags: ["x", "y"], tier: 1 };
	const now = { bio: { text: "b", lang: "en" }, tags: ["x", "y", "z"] };
	expect(pathChangesOf(old, now)).toEqual([
		{ path: "bio.text", how: "changed", old: "a", now: "b" },
		{ path: "tags[2]", how: "added", now: "z" },
		{ path: "tier", how: "removed", old: 1 },
	]);
	expect(pathChangesOf(old, structuredClone(old))).toEqual([]);
});

test("a value replaced by one of another kind is one change, with no path", () => {
	expect(pathChangesOf("dark", { mode: "dark" })).toEqual([
		{ path: "", how: "changed", old: "dark", now: { mode: "dark" } },
	]);
	expect(pathChangesOf(undefined, 3)).toEqual([
		{ path: "", how: "added", now: 3 },
	]);
});

test("keys in another order are the same value", () => {
	expect(isSame({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(
		true,
	);
	expect(isSame({ a: 1 }, { a: 1, b: undefined })).toBe(false);
	expect(isSame([1, 2], [2, 1])).toBe(false);
});

test("a path read back from a value", () => {
	const value = { bio: { tags: ["x", { at: 3 }] } };
	expect(valueAt(value, "bio.tags[1].at")).toBe(3);
	expect(valueAt(value, "bio.none.at")).toBeUndefined();
	expect(valueAt(value, "")).toBe(value);
});

test("a cell says the path and its new value; a path gone says so", () => {
	expect(
		pathWords({ path: "bio.text", how: "changed", now: "likes sailing" }),
	).toBe('bio.text "likes sailing"');
	expect(pathWords({ path: "tier", how: "removed", old: 1 })).toBe(
		"tier removed",
	);
	expect(pathWords({ path: "", how: "changed", now: 12 })).toBe("12");
	// a text edited in part: the words it gained
	expect(
		pathWords({
			path: "bio",
			how: "changed",
			old: "She likes hiking and reads.",
			now: "She likes sailing and reads.",
		}),
	).toBe('bio "…sailing…"');
	expect(
		pathWords({
			path: "",
			how: "changed",
			old: "one two three",
			now: "one two four three",
		}),
	).toBe('"…four…"');
	// one that only lost words: the text itself
	expect(
		pathWords({ path: "", how: "changed", old: "one two", now: "one" }),
	).toBe('"one"');
});

test("an edit's paths where the other side differs come first, each otherwise in its order", () => {
	const seed = { every: "week", at: "08:00", tz: "UTC" };
	const mine = { every: "day", at: "09:00", tz: "UTC" };
	const other = { every: "day", at: "07:00", tz: "UTC" };
	expect(
		editedPaths(seed, mine, { value: other }).map((each) => each.path),
	).toEqual(["at", "every"]);
	expect(editedPaths(seed, mine).map((each) => each.path)).toEqual([
		"every",
		"at",
	]);
});

test("an add shows its values, those where the other side differs first", () => {
	const mine = { since: "2026-12-01", tier: "gold" };
	expect(
		addedPaths(mine, { value: { since: "2026-12-01", tier: "silver" } }).map(
			(each) => each.path,
		),
	).toEqual(["tier", "since"]);
	expect(addedPaths("plain")).toEqual([
		{ path: "", how: "added", now: "plain" },
	]);
});
