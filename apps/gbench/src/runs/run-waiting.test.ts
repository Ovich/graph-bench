// D20: at the bound, 3 when stream parts arrived during the wait, 4 when none did.
import { expect, test } from "bun:test";
import { exitOfWait, waitForRun } from "./run-waiting";

test("a wait that reaches its bound exits 3 when parts arrived, 4 when none did", async () => {
	let parts = 0;
	const running = {
		status: () => "running" as const,
		parts: () => parts,
		unreachable: () => false,
	};
	const silent = waitForRun(running, 150, 20);
	expect(exitOfWait[await silent]).toBe(4);
	const moving = waitForRun(running, 150, 20);
	parts++;
	expect(exitOfWait[await moving]).toBe(3);
});
