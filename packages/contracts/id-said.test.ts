import { expect, test } from "bun:test";
import { idSaidOf } from "./id-said";

test("an id is said as short as tells it from the others, never from itself", () => {
	expect(idSaidOf("a1b2c3d4-e5f6", ["a1b2c3d4-e5f6", "ffff"])).toBe(
		"a1b2c3d4…",
	);
	const alike = ["upB-thread-0", "upB-thread-1"];
	expect(alike.map((id) => idSaidOf(id, alike))).toEqual(alike);
	expect(idSaidOf("thread-10", ["thread-1"])).toBe("thread-10");
	expect(idSaidOf("t1")).toBe("t1");
	// one letter more is no longer than the sign that it is cut
	expect(idSaidOf("a1b2c3d4e")).toBe("a1b2c3d4e");
});
