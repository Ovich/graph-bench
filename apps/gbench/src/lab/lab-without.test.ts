// `resend --without` and `show v:<variant> --answers` (exp-reading#1249): a block left out of the sent body, the
// lab's files untouched; each try's answer read whole, identical ones grouped, two variants try by try.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { dropsOf } from "./lab-sending";
import { labShownFor } from "./lab-show";
import { spansOfBody } from "./reading/captured-body-spans";
import { filesOfBody } from "./reading/lab-files";
import { splicedBody } from "./reading/request-body";

function written(json: object) {
	const body = Buffer.from(JSON.stringify(json));
	const spanned = { body, spans: spansOfBody(body) };
	return { ...spanned, files: filesOfBody(spanned) };
}

const user = (text: string) => ({
	role: "user",
	content: [{ type: "text", text }],
});

test("--without drops a block's bytes only; a string or emptied system drops the key, never system: []", () => {
	const two = written({
		model: "m",
		system: [
			{ type: "text", text: "a" },
			{ type: "text", text: "b" },
		],
		messages: [user("hi")],
	});
	const one = dropsOf(two, two.files, ["system[1]"]);
	if (typeof one === "string") throw new Error(one);
	const sent = JSON.parse(splicedBody(two, one).body.toString("utf8"));
	expect(sent.system).toEqual([{ type: "text", text: "a" }]);
	const all = dropsOf(two, two.files, ["system[0]", "system[1]"]);
	expect(all).toEqual([{ kind: "drop-key", key: "system" }]);
	const plain = written({
		model: "m",
		system: "be brief",
		messages: [user("hi")],
	});
	const key = dropsOf(plain, plain.files, ["system[0]"]);
	if (typeof key === "string") throw new Error(key);
	expect(
		JSON.parse(splicedBody(plain, key).body.toString("utf8")).system,
	).toBeUndefined();
});

test("--without drops a whole turn: by its address, or when its last block goes; a tool turn is refused", () => {
	const body = written({
		model: "m",
		messages: [user("ROLE"), user("OFFER"), user("DRAFT")],
	});
	const roles = (changes: ReturnType<typeof dropsOf>) => {
		if (typeof changes === "string") throw new Error(changes);
		const sent = JSON.parse(splicedBody(body, changes).body.toString("utf8"));
		return sent.messages.map(
			(m: { content: { text: string }[] }) => m.content[0]?.text,
		);
	};
	expect(roles(dropsOf(body, body.files, ["messages[1]"]))).toEqual([
		"ROLE",
		"DRAFT",
	]);
	expect(roles(dropsOf(body, body.files, ["messages[0].content[0]"]))).toEqual([
		"OFFER",
		"DRAFT",
	]);
	const tool = written({
		model: "m",
		messages: [
			user("hi"),
			{
				role: "assistant",
				content: [{ type: "tool_use", id: "t", name: "f", input: {} }],
			},
		],
	});
	expect(dropsOf(tool, tool.files, ["messages[1]"])).toContain("tool_use");
});

test("--without refuses an unknown block, a tool block, and a block also edited", () => {
	const body = written({
		model: "m",
		messages: [
			user("hi"),
			{
				role: "assistant",
				content: [{ type: "tool_use", id: "t", name: "f", input: {} }],
			},
		],
	});
	expect(dropsOf(body, body.files, ["system[9]"])).toContain("no such block");
	expect(dropsOf(body, body.files, ["messages[1].content[0]"])).toContain(
		"tool_use",
	);
	const edited = { ...body.files, "messages[0].content[0].user.md": "changed" };
	expect(dropsOf(body, edited, ["messages[0].content[0]"])).toContain("edited");
});

test("--answers groups identical tries, interleaves two variants, and records the read", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-answers-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	for (const name of ["w", "w-2"])
		records.variants.add({ name, lab: "w", snapshot: "s", changes: [] });
	const answer = (variant: string, n: number, text: string) =>
		records.tries.add({
			variant,
			round: 1,
			n,
			kind: "try",
			status: "answered",
			cost: 0,
			sentMs: n,
			response: { content: [{ type: "text", text }] },
		});
	for (const n of [1, 2, 3]) answer("w", n, '{"groups":["a"]}');
	answer("w-2", 1, "one");
	answer("w-2", 2, "two");
	const alone = labShownFor(context, "v:w", { answers: true }).text;
	expect(alone).toContain("v:w 3/3 identical");
	expect(alone).toContain('"groups": [');
	const both = labShownFor(context, "v:w", {
		answers: true,
		with: "v:w-2",
	}).text;
	expect(both).toContain("v:w 3/3 identical · v:w-2 2 distinct of 2 samples");
	expect(both.indexOf("v:w-2/t:1")).toBeLessThan(both.indexOf("v:w/t:2"));
	const data = labShownFor(context, "v:w", { answers: true }).data as {
		sides: {
			tries: { id: string; n: number; text: string; parsed: unknown }[];
		}[];
	};
	expect(data.sides[0]?.tries[0]).toMatchObject({
		id: "v:w/t:1",
		n: 1,
		parsed: { groups: ["a"] },
	});
	expect(both).toContain("v:w-2: (no t:3)");
	expect(records.reads.ofVariant("w-2").length).toBeGreaterThan(0);
});
