import { expect, test } from "bun:test";
import { slowerBy } from "./commands-compared";

test("a command is slower only when each of its times is over each of the other's", () => {
	expect(slowerBy([520, 500, 560], [400, 480, 450])).toBe(20);
	expect(slowerBy([520, 470, 560], [400, 480, 450])).toBeUndefined();
	expect(slowerBy([300, 310], [400, 480])).toBeUndefined();
});
