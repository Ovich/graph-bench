// A failed call's lab (call-labs#D14, v1-F2): its first variant comes from the failed call, never a baseline.
import { expect, test } from "bun:test";
import type { LabRecord, VariantRecord } from "../records";
import { originWordsOf } from "./lab-show";

const variant = { name: "refused", lab: "refused" } as VariantRecord;

test("a failed call's first variant is from the failed call; a call's is the baseline; a later one names its parent", () => {
	expect(originWordsOf(variant, { error: "400" } as LabRecord)).toBe(
		"  from the failed call",
	);
	expect(originWordsOf(variant, {} as LabRecord)).toBe("  original context");
	expect(
		originWordsOf({ ...variant, parent: "refused" }, {
			error: "400",
		} as LabRecord),
	).toBe("  from refused");
});
