// lab-tags#1256: tags on labs, a request brought into a lab that exists as its next variant, the batch's refusals
// before any send. The batch's sends are the lab flow's (tests/lab-flow/us10-lab-tags).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { labVerb, resendVerb } from "../lab";
import { readBody, readIndex } from "../lab/reading/lab-folder";
import { Records } from "../records";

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
	expect((await lab(context, "a", body("A"), "draft,regress")).text).toContain(
		"tags: draft, regress",
	);
	await lab(context, "b", body("B"), "draft");
	context.records.labs.addTags("a", ["draft", "extra"]);
	expect(context.records.labs.get("a")?.tags).toEqual([
		"draft",
		"regress",
		"extra",
	]);
	expect(context.records.labs.tagged("draft").map((each) => each.name)).toEqual(
		["a", "b"],
	);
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
	const next = await lab(context, "app", body("second"), "draft");
	expect(next.exit).toBe(0);
	expect(next.text).toContain(
		"v:app-2 from the lab's recorded request  imported app.json",
	);
	const variant = context.records.variants.get("app-2");
	expect(variant?.parent).toBe("app");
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

test("resend --tag: a failed lab's row says why and the others go; a refused key is said on the labs that left", async () => {
	const context = bench();
	for (const name of ["a", "b", "c"])
		await lab(context, name, body(name), "draft");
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
				flags: { tag: "draft", n: "2" },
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
			"c  v:c  round 1  2 samples: 1 failed, 1 not sent (sample 1 failed)  400 invalid_request_error: refused",
		);
		Object.assign(refusal, { status: 401, type: "authentication_error" });
		const stopped = await resend();
		// side by side: one to three were out before the first refusal was heard
		expect(sent.length).toBeGreaterThanOrEqual(4);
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
		expect((stopped.data as { labs: unknown[] }).labs).toMatchObject([
			{ lab: "a", sent: true, error: "401 authentication_error: refused" },
			{ lab: "b" },
			{ lab: "c" },
		]);
	} finally {
		api.stop(true);
	}
});
