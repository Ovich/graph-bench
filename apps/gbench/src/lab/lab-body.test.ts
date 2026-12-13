// A lab's body on disk and back (call-labs#D3, #D12, #D14, D29): the round trip byte for byte, an edit's splice
// (a string content, an escaped text), and the snapshot that makes a variant.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Span } from "@graph-bench/langgraph";
import {
	acceptedLabNameNear,
	labNameRefusal,
	nextVariantName,
} from "./lab-addresses";
import {
	bodyChangesOf,
	fileChangesOf,
	filesOfBody,
	onlyFills,
	snapshotOf,
	type WrittenBody,
} from "./lab-files";
import {
	readBody,
	readFiles,
	readIndex,
	writeFiles,
	writeLab,
} from "./lab-folder";
import { fileBlocksOf } from "./lab-reads";
import { splicedBody } from "./request-body";

const SYSTEM = 'You write "reports".\nKeep it short: naïve readers.';
const USER = "Count the words of: the quick brown fox";

/** A compact body as the rebuild serializes it, Python's ensure_ascii in its system text, and its spans. */
function recordedBody(): WrittenBody {
	const systemLiteral = JSON.stringify(SYSTEM).replace("ï", "\\u00ef");
	const userLiteral = JSON.stringify(USER);
	const head =
		'{"model":"claude-haiku-5-5","max_tokens":256,"system":[{"type":"text","text":';
	const middle =
		',"cache_control":{"type":"ephemeral"}}],"messages":[{"role":"user","content":';
	const text = `${head}${systemLiteral}${middle}${userLiteral}}]}`;
	const body = Buffer.from(text, "utf8");
	const systemStart = Buffer.byteLength(head);
	const userStart =
		systemStart + Buffer.byteLength(systemLiteral) + Buffer.byteLength(middle);
	const spans: Span[] = [
		{
			address: "system[0]",
			role: "system",
			type: "text",
			start: systemStart,
			end: systemStart + Buffer.byteLength(systemLiteral),
			wasString: false,
		},
		{
			address: "messages[0].content[0]",
			role: "user",
			type: "text",
			start: userStart,
			end: userStart + Buffer.byteLength(userLiteral),
			wasString: true,
		},
	];
	const spanned = { body, spans };
	return { ...spanned, files: filesOfBody(spanned) };
}

test("a lab written and read back unchanged sends its recorded body byte for byte", () => {
	const recorded = recordedBody();
	const folder = join(mkdtempSync(join(tmpdir(), "gb-lab-")), "warm");
	writeLab(folder, recorded, { language: "python" });
	const { files, ignored } = readFiles(folder, readIndex(folder));
	expect(files["system[0].system.md"]).toBe(SYSTEM);
	expect(ignored).toEqual([]);
	const stored = readBody(folder, null) as WrittenBody;
	const sent = splicedBody(stored, bodyChangesOf(stored, files));
	expect(sent.body.equals(recorded.body)).toBe(true);
	expect(snapshotOf(files)).toBe(snapshotOf(recorded.files));
});

test("an edit splices only its span: a string content stays a string, an escaped text keeps its escapes", () => {
	const recorded = recordedBody();
	const files = {
		...recorded.files,
		"messages[0].content[0].user.md": `${USER} jumps\n"twice"`,
		"system[0].system.md": SYSTEM.replace("short", "très short"),
	};
	const sent = splicedBody(recorded, bodyChangesOf(recorded, files));
	const parsed = JSON.parse(sent.body.toString("utf8"));
	expect(parsed.messages[0].content).toBe(`${USER} jumps\n"twice"`);
	expect(parsed.system[0].text).toBe(SYSTEM.replace("short", "très short"));
	expect(parsed.system[0].cache_control).toEqual({ type: "ephemeral" });
	// the parent escaped non-ASCII: the splice does too
	expect(sent.body.toString("utf8")).toContain("tr\\u00e8s short");
	const before = recorded.body.toString("utf8");
	const after = sent.body.toString("utf8");
	const systemSpan = recorded.spans[0] as Span;
	expect(after.slice(0, systemSpan.start)).toBe(
		before.slice(0, systemSpan.start),
	);
	expect(after.endsWith("}]}")).toBe(true);
	// the moved spans still frame their blocks
	for (const span of sent.spans)
		expect(() =>
			JSON.parse(sent.body.subarray(span.start, span.end).toString("utf8")),
		).not.toThrow();
});

test("a filled tools.json is a key inserted, a fill only; files changed make the next variant", () => {
	const recorded = recordedBody();
	const tools = [{ name: "word_count", input_schema: { type: "object" } }];
	const files = {
		...recorded.files,
		"tools.json": JSON.stringify(tools),
	};
	const changes = fileChangesOf(recorded.files, files);
	expect(changes).toEqual([
		{ file: "tools.json", change: "fill", edit: expect.any(String) },
	]);
	expect(onlyFills(recorded.files, files, changes)).toBe(true);
	expect(snapshotOf(files)).not.toBe(snapshotOf(recorded.files));
	const sent = splicedBody(recorded, bodyChangesOf(recorded, files));
	expect(JSON.parse(sent.body.toString("utf8")).tools).toEqual(tools);
	expect(
		sent.body
			.subarray(0, recorded.body.length - 1)
			.equals(recorded.body.subarray(0, recorded.body.length - 1)),
	).toBe(true);
	expect(nextVariantName("warm", ["warm", "warm-2"])).toBe("warm-3");
});

test("line endings and whitespace are named apart from a text change", () => {
	const recorded = recordedBody();
	const crlf = SYSTEM.replace("\n", "\r\n");
	const changes = fileChangesOf(recorded.files, {
		...recorded.files,
		"system[0].system.md": crlf,
		"messages[0].content[0].user.md": `${USER}  `,
	});
	expect(changes.map((change) => change.change).sort()).toEqual([
		"line endings only",
		"whitespace only",
	]);
});

test("a file the bench did not write is ignored, named", () => {
	const recorded = recordedBody();
	const folder = join(mkdtempSync(join(tmpdir(), "gb-lab-")), "warm");
	writeLab(folder, recorded, { language: "js" });
	writeFileSync(join(folder, "notes.txt"), "mine");
	expect(readFiles(folder, readIndex(folder)).ignored).toEqual(["notes.txt"]);
});

test("thinking and effort are each marked missing, left out of the body until filled; a fill of effort is a fill only", () => {
	const recorded = recordedBody();
	const params = JSON.parse(recorded.files["params.json"] ?? "{}");
	expect(params.thinking).toBe("missing: not in the stream");
	expect(params.output_config.effort).toBe("missing: not in the stream");
	expect(bodyChangesOf(recorded, recorded.files)).toEqual([]);
	params.output_config.effort = "low";
	const files = {
		...recorded.files,
		"params.json": JSON.stringify(params, null, 2),
	};
	const changes = fileChangesOf(recorded.files, files);
	expect(onlyFills(recorded.files, files, changes)).toBe(true);
	const sent = splicedBody(recorded, bodyChangesOf(recorded, files));
	const body = JSON.parse(sent.body.toString("utf8"));
	expect(body.output_config).toEqual({ effort: "low" });
	expect(body.thinking).toBeUndefined();
});

test("a variant's context draws a block for a changed tools.json, never for params.json (v2-F10)", () => {
	const recorded = recordedBody();
	const params = JSON.parse(recorded.files["params.json"] ?? "{}");
	params.max_tokens = 300;
	const files = {
		...recorded.files,
		"tools.json": JSON.stringify([{ name: "word_count" }]),
		"params.json": JSON.stringify(params, null, 2),
	};
	const child = {
		...splicedBody(recorded, bodyChangesOf(recorded, files)),
		files,
	};
	const listed = fileBlocksOf(child, recorded)
		.filter((block) => block.change)
		.map((block) => ({ file: block.address, change: block.change }));
	const byFile = (left: { file: string }, right: { file: string }) =>
		left.file.localeCompare(right.file);
	expect(listed.sort(byFile)).toEqual(
		fileChangesOf(recorded.files, files)
			.filter((change) => change.file !== "params.json")
			.map(({ file, change }) => ({ file, change }))
			.sort(byFile),
	);
});

test("a refused lab name's suggestion is one the same rules accept (v1-F4)", () => {
	const near = (name: string) => acceptedLabNameNear(name, ["agent_js"], ["x"]);
	expect(
		["7", "cap-9", "@x", "agent_js", "a b", "..", "a\\b", "-x"].map(near),
	).toEqual([
		"lab_7",
		"cap_9",
		"x_lab",
		"agent_js_lab",
		"a_b",
		"_",
		"a_b",
		"x_lab",
	]);
});

test("a lab name is a folder's plain name: no `.`, `..`, `\\` or other character (SECURITY.md)", () => {
	for (const name of [".", "..", "a\\b", ".hidden", "-x", "café", "a\nb"])
		expect(labNameRefusal(name, [], []), name).toBeDefined();
	for (const name of ["warm", "warm.v2", "a_b-c", "_x"])
		expect(labNameRefusal(name, [], []), name).toBeUndefined();
});

test("a dropped key takes its blocks' spans with it, so what is stored is what is sent (D32, D38)", () => {
	const recorded = recordedBody();
	const sent = splicedBody(recorded, [{ kind: "drop-key", key: "system" }]);
	expect(sent.body.toString("utf8")).not.toContain('"system"');
	expect(sent.spans.map((span) => span.address)).toEqual([
		"messages[0].content[0]",
	]);
});

test("a block type the server sent never leaves the lab's folder: a plain word or `block` (SECURITY.md)", () => {
	const block = JSON.stringify({ type: "/../../x", hooks: {} });
	const head =
		'{"model":"m","max_tokens":1,"messages":[{"role":"user","content":[';
	const body = Buffer.from(`${head}${block}]}]}`, "utf8");
	const start = Buffer.byteLength(head);
	const spans: Span[] = [
		{
			address: "messages[0].content[0]",
			role: "user",
			type: "/../../x",
			start,
			end: start + Buffer.byteLength(block),
			wasString: false,
		},
	];
	const files = filesOfBody({ body, spans });
	expect(Object.keys(files)).toContain("messages[0].content[0].block.json");
	expect(Object.keys(files).some((file) => file.includes("/"))).toBe(false);
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-lab-type-")), "lab");
	writeLab(folder, { body, spans, files }, { language: "python" });
	expect(readFiles(folder, readIndex(folder)).ignored).toEqual([]);
	// a name that would leave the folder is refused, written or read
	expect(() => writeFiles(folder, { "../../x.json": "{}" })).toThrow();
	expect(() =>
		readFiles(folder, { ...readIndex(folder), files: ["../x.json"] }),
	).toThrow();
});

test("an added file is a change too, and two different additions are two edits", () => {
	const parent = { "a.md": "one" };
	const first = fileChangesOf(parent, { ...parent, "b.md": "two" });
	const other = fileChangesOf(parent, { ...parent, "b.md": "three" });
	expect(first).toEqual([
		{ file: "b.md", change: "text", edit: expect.any(String) },
	]);
	expect(first[0]?.edit).not.toBe(other[0]?.edit);
	expect(first[0]?.edit).toBe(
		fileChangesOf(parent, { ...parent, "b.md": "two" })[0]?.edit,
	);
});
