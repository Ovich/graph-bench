// The budget panel's months, answered by the page's thread from the records; the poll carries none of them.
import { expect, test } from "bun:test";
import type { SpendMonth } from "@graph-bench/contracts";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { threadServed } from "./thread.fixture";

useScratchBenchHome();

test("the month under way, another one asked, and what is no month", async () => {
	const { at, asked } = await threadServed();
	const now = new Date();
	const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
	const read = async (path: string) =>
		(await (await fetch(`${at}${path}`)).json()) as SpendMonth;
	expect(await read("/api/spending")).toMatchObject({ month, days: [] });
	const asked26 = await read("/api/spending/2026-02");
	expect(asked26.month).toBe("2026-02");
	expect(asked26.months.slice(0, 2)).toEqual(["2026-02", "2026-03"]);
	expect(asked26.months.at(-1)).toBe(month);
	expect((await fetch(`${at}/api/spending/2026-13`)).status).toBe(404);
	expect(asked).toEqual([]);
}, 30_000);
