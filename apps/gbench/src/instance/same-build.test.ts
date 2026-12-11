// fix-group-config-show: a CLI from newer dev source never joins an instance started from older source at the same version.
import { expect, test } from "bun:test";
import { sameBuild } from "./instance-version";

test("a dev CLI joins only its own build; a release CLI (no build) joins any", () => {
	expect(sameBuild("dd10ec4", "dd10ec4")).toBe(true);
	expect(sameBuild("dd10ec4", "b911b4f")).toBe(false);
	expect(sameBuild("dd10ec4", undefined)).toBe(false);
	expect(sameBuild(undefined, "b911b4f")).toBe(true);
	expect(sameBuild("", undefined)).toBe(true);
});
