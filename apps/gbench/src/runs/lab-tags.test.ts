// lab-tags#1256: tags on labs, a request brought into a lab that exists as its next variant, the batch's refusals
// before any send, and `rates --tag` with a bar. The batch's sends are the lab flow's (tests/lab-flow/us10-lab-tags).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { labVerb, resendVerb } from "../lab";
import { readBody, readIndex } from "../lab/lab-folder";
import { Records } from "../records";
import { gradeVerb } from "./grade-verb";
import { ratesVerb } from "./rates-verb";

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-lab-tags-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	return { folder, clock, authHeader: undefined, records };
}

const body = (user: string, extra: object = {}) =>
	JSON.stringify({
		model: "claude-sonnet-5-5",
		max_tokens: 400,
		system: [{ type: "text", text: "You edit CVs." }],
		messages: [{ role: "user", content: [{ type: "text", text: user }] }],
		...extra,
	});

type Context = ReturnType<typeof bench>;
const request = (
	flags: Record<string, string | boolean>,
	inputText?: string,
	args: string[] = [],
) =>
	({
		args,
		flags,
		inputText,
		send: { apiKey: "stub-not-a-key", baseUrl: "http://127.0.0.1:9" },
	}) as never;
const lab = (context: Context, name: string, text: string, tag?: string) =>
	labVerb(
		context as never,
		request(
			{ "from-request": `${name}.json`, as: name, ...(tag ? { tag } : {}) },
			text,
		),
	);

test("tags: a union in first-added order, the tagged labs oldest first, a bad tag refused with nothing written", async () => {
	const context = bench();
	expect((await lab(context, "a", body("A"), "cv,regress")).text).toContain(
		"tags: cv, regress",
	);
	await lab(context, "b", body("B"), "cv");
	context.records.labs.addTags("a", ["cv", "extra"]);
	expect(context.records.labs.get("a")?.tags).toEqual([
		"cv",
		"regress",
		"extra",
	]);
	expect(context.records.labs.tagged("cv").map((each) => each.name)).toEqual([
		"a",
		"b",
	]);
	const bad = await lab(context, "c", body("C"), "no spaces");
	expect(bad.exit).toBe(2);
	expect(context.records.labs.get("c")).toBeUndefined();
});

test("a request into a lab that exists: unchanged, then its next variant with the files replaced; never-sent keeps its recorded body", async () => {
	const context = bench();
	await lab(context, "app", body("first", { tools: [{ name: "t" }] }));
	const folder = context.records.labs.get("app")?.folder ?? "";
	const recorded = readBody(folder, null)?.body.toString("utf8");
	const same = await lab(
		context,
		"app",
		body("first", { tools: [{ name: "t" }] }),
	);
	expect(same.text).toContain(
		"unchanged: app.json is the lab's recorded request",
	);
	expect(context.records.variants.ofLab("app")).toEqual([]);
	const next = await lab(context, "app", body("second"), "cv");
	expect(next.exit).toBe(0);
	expect(next.text).toContain(
		"v:app-2 from the lab's recorded request  imported app.json",
	);
	const variant = context.records.variants.get("app-2");
	expect(variant?.parent).toBeUndefined();
	expect(variant?.why).toBe("imported app.json");
	expect(readIndex(folder).base).toBe("app-2");
	expect(readFileSync(join(folder, "tools.json"), "utf8")).toContain("missing");
	expect(
		readFileSync(join(folder, "messages[0].content[0].user.md"), "utf8"),
	).toBe("second");
	expect(readBody(folder, null)?.body.toString("utf8")).toBe(recorded);
	const third = await lab(context, "app", body("third"));
	expect(third.text).toContain("v:app-3 from v:app-2");
	expect(context.records.variants.get("app-3")?.parent).toBe("app-2");
});

test("resend --tag: refused before any send when no lab holds it or over the experiment's budget", async () => {
	const context = bench();
	const none = await resendVerb(context as never, request({ tag: "cv" }));
	expect(none.text).toBe("no lab tagged cv; no lab has a tag");
	await lab(context, "a", body("A".repeat(4000)), "cv");
	await lab(context, "b", body("B"), "cv");
	const id = context.records.experiments.open({
		question: "q",
		mandate: {
			question: "q",
			good: "g",
			read: ["response.content[0].text"],
			budget: 0.001,
			involve: { mode: "at-end" },
			peers: [],
		},
	});
	context.records.experiments.update(id, { state: "agreed" });
	const over = await resendVerb(
		context as never,
		request({ tag: "cv", n: "3" }),
	);
	expect(over.exit).toBe(2);
	expect(over.text).toContain("on 2 labs (3 tries each)");
	expect(over.text).toContain("lower --n or agree a larger budget");
	expect(context.records.tries.ofVariant("a")).toEqual([]);
});

test("resend --tag: a failed lab's row says why and the next lab goes; a refused key stops the batch", async () => {
	const context = bench();
	for (const name of ["a", "b", "c"])
		await lab(context, name, body(name), "cv");
	const sent: string[] = [];
	const refusal = { status: 400, type: "invalid_request_error" };
	const api = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(received) {
			sent.push(await received.text());
			const { status, type } = refusal;
			return Response.json(
				{ type: "error", error: { type, message: "refused" } },
				{ status },
			);
		},
	});
	const resend = () =>
		resendVerb(
			context as never,
			{
				args: [],
				flags: { tag: "cv", n: "2" },
				send: {
					apiKey: "stub-not-a-key",
					baseUrl: `http://127.0.0.1:${api.port}`,
				},
			} as never,
		);
	try {
		const failed = await resend();
		expect(sent).toHaveLength(3);
		expect(failed.exit).toBe(1);
		expect(failed.text).toContain(
			"c  v:c  round 1  2 tries: 1 failed, 1 not sent (try 1 failed)  400 invalid_request_error: refused",
		);
		Object.assign(refusal, { status: 401, type: "authentication_error" });
		const stopped = await resend();
		expect(sent).toHaveLength(4);
		expect(stopped.exit).toBe(1);
		// a failed try uses up no free one: two failed so far, three still go without an experiment
		const free = await resendVerb(
			context as never,
			{
				args: ["a"],
				flags: { n: "3" },
				send: {
					apiKey: "stub-not-a-key",
					baseUrl: `http://127.0.0.1:${api.port}`,
				},
			} as never,
		);
		expect(free.text).toContain("v:a/t:3  failed  401");
		expect(stopped.text).toContain("401 authentication_error: refused");
		expect(stopped.text).toContain(
			"c  not sent: the API refused the key (401)",
		);
		expect((stopped.data as { labs: unknown[] }).labs).toMatchObject([
			{ lab: "a", sent: true, error: "401 authentication_error: refused" },
			{ lab: "b", sent: false },
			{ lab: "c", sent: false },
		]);
	} finally {
		api.stop(true);
	}
});

test("rates --tag: pass / graded / tries per lab; a bar marks rows under it, not graded and not sent, and exits 1", async () => {
	const context = bench();
	for (const name of ["a", "b", "c"])
		await lab(context, name, body(name), "cv");
	await lab(context, "a", body("a2"));
	for (const [variant, n] of [
		["a-2", 1],
		["a-2", 2],
		["b", 1],
	] as const)
		context.records.tries.add({
			variant,
			round: 1,
			n,
			kind: "try",
			status: "answered",
		});
	for (const [variant, n, ok] of [
		["a-2", 1, true],
		["a-2", 2, false],
	] as const)
		context.records.grades.add({
			target: { kind: "try", variant, n },
			ok,
			why: "w",
			by: "check",
		});
	const plain = await ratesVerb(context as never, request({ tag: "cv" }));
	expect(plain.exit).toBe(0);
	expect(plain.text).toContain(
		"a  v:a-2  1 pass / 2 graded / 2 tries (by check)",
	);
	expect(plain.text).toContain("c  v:c  not sent");
	const barred = await ratesVerb(
		context as never,
		request({ tag: "cv", bar: "0.8" }),
	);
	expect(barred.exit).toBe(1);
	expect(barred.text).toContain("(by check)  below bar");
	expect(barred.text).toContain("1 tries  not graded");
	expect(barred.next).toEqual(["gbench show v:a-2 --answers"]);
});

test("a failed try: its grade refused, an old grade on it not counted, held apart in rates and against the bar", async () => {
	const context = bench();
	await lab(context, "a", body("a"), "cv");
	for (const [n, status] of [
		[1, "answered"],
		[2, "failed"],
	] as const)
		context.records.tries.add({
			variant: "a",
			round: 1,
			n,
			kind: "try",
			status,
		});
	context.records.grades.add({
		target: { kind: "try", variant: "a", n: 2 },
		ok: false,
		why: "graded the error",
		by: "check",
	});
	const graded = await gradeVerb(
		context as never,
		request(
			{},
			[1, 2]
				.map((n) =>
					JSON.stringify({
						target: `v:a/t:${n}`,
						grade: "pass",
						why: "w",
						by: "check",
					}),
				)
				.join("\n"),
		),
	);
	expect(graded.text).toContain("graded 1: 1 pass");
	expect(graded.text).toContain("line 2: v:a/t:2 failed");
	const rates = await ratesVerb(
		context as never,
		request({ tag: "cv", bar: "0.8" }),
	);
	expect(rates.text).toContain(
		"a  v:a  1 pass / 1 graded / 2 tries, 1 failed (by check)  below bar",
	);
	expect(rates.exit).toBe(1);
	// sent again and answered: the earlier round's failure is still said, no longer against the bar
	context.records.tries.add({
		variant: "a",
		round: 2,
		n: 3,
		kind: "try",
		status: "answered",
	});
	const again = await ratesVerb(
		context as never,
		request({ tag: "cv", bar: "0.8" }),
	);
	expect(again.text).toContain(
		"a  v:a  1 pass / 1 graded / 3 tries, 1 failed (by check)",
	);
	expect(again.text).not.toContain("below bar");
	expect(again.exit).toBe(0);
});
