// A verb through the control API answers and leaves its Activity row, which the live feed announces (see-graph#D11, #D25).
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import { Records } from "../records";
import { isAct } from "./control-api";
import { servePage } from "./page-server";

const port = 4182;
const secret = "test-secret";
const home = mkdtempSync(join(tmpdir(), "gbench-control-"));
const folder = join(home, "project");
mkdirSync(folder);
const records = Records.open(folder, { home, clock: () => new Date() });
const server = servePage({
	folder,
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
		headers: { authorization: `Bearer ${secret}` },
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
const resend = (flags: Record<string, string | boolean>) =>
	({ args: ["s"], flags }) as unknown as VerbRequest;
const exited = (exit: number) => ({ exit }) as unknown as VerbAnswer;

test("a resend that sent is an act whatever its tries answered; a refusal and a --dry are not", () => {
	expect(
		[0, 1, 3].map((exit) => isAct("resend", resend({}), exited(exit))),
	).toEqual([true, true, true]);
	expect(isAct("resend", resend({}), exited(2))).toBe(false);
	expect(isAct("resend", resend({ dry: true }), exited(0))).toBe(false);
});
