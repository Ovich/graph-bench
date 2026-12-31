// A verb through the control API answers and leaves its Activity row, which the live feed announces (see-graph#D11, #D25).
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { isAct } from "./control-api";
import { serveMachinery } from "./machinery-server";

// a port the system gives: two suites at once never share one
const port = freeLoopbackPort();
const secret = "test-secret";
const home = mkdtempSync(join(tmpdir(), "gbench-control-"));
const folder = join(home, "project");
mkdirSync(folder);
const records = Records.open(folder, { home, clock: () => new Date() });
const server = serveMachinery({
	folder,
	pagePort: port,
	port,
	secret,
	verbContext: {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	},
	onStopAsked: () => {},
});
afterAll(() => {
	server.stop(true);
	records.close();
});

test("a verb of a later sprint's form answers not yet, exit 2, and writes its Activity row", async () => {
	const request: VerbRequest = {
		verb: "show",
		args: ["lens:1"],
		flags: {},
		folder,
	};
	const response = await fetch(`http://127.0.0.1:${port}/_instance/verb/show`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${secret}`,
			"content-type": "application/json",
		},
		body: JSON.stringify(request),
	});
	const answer = (await response.json()) as VerbAnswer;
	expect(answer.exit).toBe(2);
	expect(answer.text).toContain("not yet: sprint 4");
	expect(records.activity.tail(1)[0]).toMatchObject({
		kind: "verb",
		act: false,
		text: "not yet: sprint 4",
	});
});
const answered = (exit: number, acted?: true) =>
	({ exit, ...(acted ? { acted } : {}) }) as unknown as VerbAnswer;

test("a lab verb is an act when its answer says it acted, whatever its exit; never by its exit alone", () => {
	expect(isAct("resend", answered(1, true))).toBe(true);
	expect(isAct("resend", answered(0))).toBe(false);
	expect(isAct("lab", answered(2))).toBe(false);
	expect(isAct("run", answered(0))).toBe(true);
	// V1-55: the agent's own acts on an experiment, done, under way still or failed; never a refusal nor a reading
	for (const verb of ["start", "try", "finish"] as const) {
		expect(isAct(verb, answered(0))).toBe(true);
		expect(isAct(verb, answered(3))).toBe(true);
		expect(isAct(verb, answered(1))).toBe(true);
		expect(isAct(verb, answered(2))).toBe(false);
	}
	expect(isAct("attach", answered(1))).toBe(false);
	expect(isAct("show", answered(0))).toBe(false);
	expect(isAct("judge", answered(0))).toBe(false);
});
