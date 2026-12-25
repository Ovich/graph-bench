// tools/free-memory.mjs: a heavy run is stopped when memory stays short, never at a dip that comes back.
import { expect, test } from "bun:test";
import { whenShort } from "./free-memory.mjs";

test("short for the whole time is said once; a dip that comes back is not", async () => {
	const said: number[] = [];
	const readings = [9_000, 4_000, 9_000, 9_000];
	const stopDip = whenShort(5_500, (free) => said.push(free), {
		free: () => readings.shift() ?? 9_000,
		everyMs: 5,
		forMs: 60,
	});
	await Bun.sleep(150);
	stopDip();
	expect(said).toEqual([]);
	const stopShort = whenShort(5_500, (free) => said.push(free), {
		free: () => 4_000,
		everyMs: 5,
		forMs: 60,
	});
	await Bun.sleep(300);
	stopShort();
	expect(said).toEqual([4_000]);
});
