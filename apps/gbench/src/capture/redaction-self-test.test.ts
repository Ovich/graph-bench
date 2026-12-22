// capture-hook#D13, D12: the self test runs the real hooks of `apps/gbench/capture/` against a local stub.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { environmentFromUv } from "./python-environment";
import { redactionSelfTest } from "./redaction-self-test";

const hookRoot = join(import.meta.dir, "..", "..", "capture");
const hook = {
	nodeFile: join(hookRoot, "node", "capture.mjs"),
	pythonFolder: join(hookRoot, "python"),
};

test("Node hook: the call is recorded with the fake key redacted, and the verdict is held", async () => {
	const result = await redactionSelfTest("js", hook, undefined);
	if (result.kind === "not-run") throw new Error(result.why);
	expect(result.kind).toBe("held");
	expect(result.record).toContain('"x-api-key":"[redacted]"');
	expect(result.record).toContain('"authorization":"[redacted]"');
	expect(result.record).toContain('"path":"/v1/messages"');
	expect(result.record).not.toContain("sk-ant");
});

test("Python hook: the same, in the example project's environment", async () => {
	const environment = environmentFromUv(
		join(import.meta.dir, "..", "..", "..", "..", "examples", "py-graph"),
	);
	if (!environment)
		throw new Error("uv found no environment for examples/py-graph");
	const result = await redactionSelfTest("python", hook, environment);
	if (result.kind === "not-run") throw new Error(result.why);
	expect(result.kind).toBe("held");
	expect(result.record).toContain("[redacted]");
	expect(result.record).not.toContain("sk-ant");
	// a Python interpreter's start under a loaded machine takes seconds: the 5 s default flaked
}, 30_000);

test("a Python self test without an environment is not run, and says why", async () => {
	expect(await redactionSelfTest("python", hook, undefined)).toEqual({
		kind: "not-run",
		why: "no Python environment answered",
	});
});

test("a hook that does not exist is not run, never a false held", async () => {
	const result = await redactionSelfTest(
		"js",
		{ nodeFile: join(hookRoot, "node", "missing.mjs"), pythonFolder: "" },
		undefined,
	);
	expect(result.kind).toBe("not-run");
});
