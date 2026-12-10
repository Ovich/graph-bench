// field-019#D8: the newer-version hint, with the registry's answer injected.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newerVersionOf } from "./newer-version";

const home = () => mkdtempSync(join(tmpdir(), "gbench-latest-"));
const registry = (version: unknown, calls: string[] = []): typeof fetch =>
	(async (url: string, init?: RequestInit) => {
		calls.push(url);
		expect(init?.headers).toBeUndefined();
		return Response.json({ version });
	}) as unknown as typeof fetch;

test("a newer version is offered, the same or an older one is not, a pre-release never", async () => {
	const check = (latest: unknown) =>
		newerVersionOf({
			benchHome: home(),
			current: "0.1.8",
			fetchLatest: registry(latest),
			env: {},
		});
	expect(await check("0.1.9")).toBe("0.1.9");
	expect(await check("0.1.8")).toBeUndefined();
	expect(await check("0.1.7")).toBeUndefined();
	expect(await check("0.2.0-rc.1")).toBeUndefined();
	expect(await check(7)).toBeUndefined();
});

test("a failing registry is silent; CI and GBENCH_NO_UPDATE_CHECK skip the fetch", async () => {
	const failing = (async () => {
		throw new Error("offline");
	}) as unknown as typeof fetch;
	expect(
		await newerVersionOf({
			benchHome: home(),
			current: "0.1.8",
			fetchLatest: failing,
			env: {},
		}),
	).toBeUndefined();
	for (const env of [{ CI: "1" }, { GBENCH_NO_UPDATE_CHECK: "1" }]) {
		const calls: string[] = [];
		expect(
			await newerVersionOf({
				benchHome: home(),
				current: "0.1.8",
				fetchLatest: registry("9.9.9", calls),
				env,
			}),
		).toBeUndefined();
		expect(calls).toEqual([]);
	}
});

test("the answer is kept a day: asked once, then read from latest-version.json", async () => {
	const benchHome = home();
	const calls: string[] = [];
	const options = {
		benchHome,
		current: "0.1.8",
		fetchLatest: registry("0.1.9", calls),
		env: {},
	};
	await newerVersionOf({
		...options,
		now: () => new Date("2026-12-10T10:00:00Z"),
	});
	expect(existsSync(join(benchHome, "latest-version.json"))).toBe(true);
	expect(
		JSON.parse(readFileSync(join(benchHome, "latest-version.json"), "utf8")),
	).toEqual({
		checkedAt: "2026-12-10T10:00:00.000Z",
		latest: "0.1.9",
	});
	await newerVersionOf({
		...options,
		now: () => new Date("2026-12-10T20:00:00Z"),
	});
	expect(calls).toHaveLength(1);
	await newerVersionOf({
		...options,
		now: () => new Date("2026-12-11T11:00:00Z"),
	});
	expect(calls).toHaveLength(2);
});
