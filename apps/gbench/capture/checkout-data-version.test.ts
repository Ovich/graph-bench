// T97b: the hook stamps each invoke line with its own checkout's dataVersion, found as the bench finds gbench.json.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutDataVersionOf } from "./node/store-capture.mjs";

/** A checkout: `.git`, gbench.json at its root when given, and its served graph in `app/` beside langgraph.json. */
function checkoutWith(name: string, dataVersion?: string) {
	const root = join(mkdtempSync(join(tmpdir(), "gbench-dv-")), name);
	mkdirSync(join(root, ".git"), { recursive: true });
	mkdirSync(join(root, "app", "src"), { recursive: true });
	writeFileSync(join(root, "app", "langgraph.json"), "{}");
	if (dataVersion)
		writeFileSync(join(root, "gbench.json"), JSON.stringify({ dataVersion }));
	return root;
}

test("T97b: two checkouts, each one's own dataVersion, from any folder in it; none where it has no gbench.json", () => {
	const one = checkoutWith("one", "5");
	const two = checkoutWith("two", "6");
	expect(checkoutDataVersionOf(join(one, "app", "src"))).toBe("5");
	expect(checkoutDataVersionOf(two)).toBe("6");
	expect(checkoutDataVersionOf(join(checkoutWith("bare"), "app"))).toBe(
		undefined,
	);
});
