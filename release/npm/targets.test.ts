import { expect, test } from "bun:test";
import { targetFor } from "./targets";

test("targetFor finds each of the five rows by Node's platform and arch", () => {
	expect(targetFor("win32", "x64")?.bin).toBe("gbench.exe");
	expect(targetFor("darwin", "x64")?.bun).toBe("bun-darwin-x64");
	expect(targetFor("darwin", "arm64")?.pkg).toBe("@graph-bench/darwin-arm64");
	expect(targetFor("linux", "x64")?.bun).toBe("bun-linux-x64");
	expect(targetFor("linux", "arm64")?.pkg).toBe("@graph-bench/linux-arm64");
});

test("targetFor has no row for a pair graph-bench does not ship", () => {
	expect(targetFor("win32", "arm64")).toBeUndefined();
});
