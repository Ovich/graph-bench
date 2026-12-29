// `gbench lab --from-request <file> --as <name>` (from-request#1255): a Messages body captured elsewhere becomes an
// exact lab, the file's text kept but its `stream` (the bench sets it); a non-body is refused; the source shown.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { labVerb } from ".";
import { openedLab } from "./lab-opening";
import { requestBodyOf } from "./lab-reimport";
import { matchOf } from "./lab-sending";
import { labShownFor } from "./lab-show";

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-from-request-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	return { folder, clock, authHeader: undefined, records };
}

const body = {
	model: "claude-sonnet-4-5",
	max_tokens: 400,
	system: [{ type: "text", text: "You edit CVs." }],
	messages: [
		{ role: "user", content: [{ type: "text", text: "ROLE" }] },
		{ role: "user", content: [{ type: "text", text: "THE DRAFT" }] },
		{ role: "user", content: "post remark" },
	],
	tools: [{ name: "t", input_schema: { type: "object" } }],
	output_config: { effort: "low" },
};

const open = (
	context: ReturnType<typeof bench>,
	text: string,
	extra: Record<string, string> = {},
	typed?: string,
) =>
	openedLab(
		context,
		typed,
		{ "from-request": "dumps/app-turn.json", as: "app", ...extra },
		text,
	);

test("a body becomes an exact lab: one file per block, its source and head, no note, no fill hint", () => {
	const context = bench();
	const answer = open(context, JSON.stringify(body, null, 2));
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		"lab app  from imported request app-turn.json  claude-sonnet-4-5",
	);
	expect(answer.text).toContain("stream set by the bench");
	expect(answer.text).toContain("headers such as anthropic-beta");
	expect(answer.text).not.toContain("approximate");
	expect(answer.text).not.toContain("fill ");
	const lab = context.records.labs.get("app");
	expect(lab?.source).toEqual({ from: "request", file: "app-turn.json" });
	expect(existsSync(join(lab?.folder ?? "", "params.json"))).toBe(true);
	expect(answer.text).toContain("messages[2].content[0]");
	const shown = labShownFor(context, "lab:app", {});
	expect(shown.text).toContain("imported request app-turn.json");
	const match = matchOf(
		context,
		lab as NonNullable<typeof lab>,
		{ tries: [] } as never,
	);
	expect(match && "why" in match ? match.why : undefined).toBe(
		"an imported request",
	);
});

test("a body's own stream is dropped, true or false; a body without one is kept as given", () => {
	const filesText = (folder: string): string =>
		readdirSync(folder, { recursive: true })
			.map(String)
			.filter((name) => statSync(join(folder, name)).isFile())
			.map((name) => readFileSync(join(folder, name), "utf8"))
			.join("\n");
	for (const stream of [true, false]) {
		const context = bench();
		expect(open(context, JSON.stringify({ ...body, stream })).exit).toBe(0);
		const folder = context.records.labs.get("app")?.folder ?? "";
		expect(filesText(folder)).not.toContain('"stream"');
	}
	const kept = bench();
	expect(open(kept, JSON.stringify(body)).exit).toBe(0);
	expect(filesText(kept.records.labs.get("app")?.folder ?? "")).toContain(
		"You edit CVs.",
	);
});

test("space before a body is no part of it: the sender's own stream goes right after its {", () => {
	const text = JSON.stringify(body);
	const read = requestBodyOf(`\n  ${text}`, "app-turn.json");
	expect(typeof read === "string" ? read : read.body.toString("utf8")).toBe(
		text,
	);
});

test("a non-object, no messages, empty messages or invalid JSON is refused with one line, exit 2", () => {
	for (const text of [
		"[]",
		'"x"',
		"{}",
		JSON.stringify({ ...body, messages: [] }),
		"{not json",
	]) {
		const answer = open(bench(), text);
		expect(answer.exit).toBe(2);
		expect(answer.text).toContain("app-turn.json: not a Messages request body");
	}
});

test("--from-request with a call address, --new or --from is refused; a lab's own name brings it in again (lab-tags#1256)", () => {
	const context = bench();
	const text = JSON.stringify(body);
	expect(open(context, text, {}, "g/r1/0001").exit).toBe(2);
	expect(open(context, text, { new: "x" }).exit).toBe(2);
	expect(open(context, text, { from: "g/r1/0001" }).exit).toBe(2);
	expect(open(context, text).exit).toBe(0);
	expect(open(context, text).text).toContain("unchanged");
});

test("stdin is named stdin", () => {
	const context = bench();
	openedLab(
		context,
		undefined,
		{ "from-request": "-", as: "app" },
		JSON.stringify(body),
	);
	expect(context.records.labs.get("app")?.source).toEqual({
		from: "request",
		file: "stdin",
	});
});

test("purge --all removes an imported lab", () => {
	const context = bench();
	open(context, JSON.stringify(body));
	context.records.purgeEverything();
	expect(context.records.labs.get("app")).toBeUndefined();
});

test("T122: lab --new says each next line once", async () => {
	const context = bench();
	const answer = await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { new: "mylab" },
		folder: context.folder,
	});
	expect(answer.exit).toBe(0);
	expect(answer.next).toEqual([...new Set(answer.next)]);
	expect(answer.next).toContain("gbench show lab:mylab");
});
