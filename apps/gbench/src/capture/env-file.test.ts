// The env file edits of capture-hook#D20, D22, D32: our flag merged into NODE_OPTIONS and taken out again exactly.
import { expect, test } from "bun:test";
import {
	CAPTURE_DIR_KEY,
	hasNodeImport,
	variableValue,
	withNodeImport,
	withoutNodeImport,
	withoutVariable,
	withVariable,
} from "./env-file";

const HOOK_URL =
	"file:///C:/Users/me/.graph-bench/capture/0.1.6/node/capture.mjs";
const OUR_LINE = `NODE_OPTIONS=--import "${HOOK_URL}"`;

test("no NODE_OPTIONS yet: the line is added and off removes it", () => {
	const original = "FOO=1\nBAR=2\n";
	const on = withNodeImport(original, HOOK_URL);
	expect(on).toBe(`FOO=1\nBAR=2\n${OUR_LINE}\n`);
	expect(withoutNodeImport(on)).toBe(original);
});

test("an empty or missing file gets the line alone, told apart by its newline", () => {
	expect(withNodeImport("", HOOK_URL)).toBe(`${OUR_LINE}\n`);
	expect(withNodeImport(undefined, HOOK_URL)).toBe(OUR_LINE);
	expect(withoutNodeImport(`${OUR_LINE}\n`)).toBe("\n".slice(1));
});

test("the field project's line: ours is appended to its value, never a second line, and off restores it exactly", () => {
	const original =
		"A=1\nNODE_OPTIONS=--import=../../apps/api/dev/text-import.mjs\nB=2\n";
	const on = withNodeImport(original, HOOK_URL);
	expect(on).toBe(
		`A=1\nNODE_OPTIONS=--import=../../apps/api/dev/text-import.mjs --import "${HOOK_URL}"\nB=2\n`,
	);
	expect(on.match(/NODE_OPTIONS=/g)).toHaveLength(1);
	expect(withoutNodeImport(on)).toBe(original);
});

test("the two forms of --import in the existing value are both kept", () => {
	for (const existing of [
		"--import=./a.mjs",
		"--import ./a.mjs",
		'--import "./my dir/a.mjs"',
		"--max-old-space-size=4096 --import ./a.mjs --no-warnings",
	]) {
		const original = `NODE_OPTIONS=${existing}\n`;
		const on = withNodeImport(original, HOOK_URL);
		expect(variableValue(on, "NODE_OPTIONS")).toBe(
			`${existing} --import "${HOOK_URL}"`,
		);
		expect(withoutNodeImport(on)).toBe(original);
	}
});

test("a value in quotes keeps its quotes; ours goes in without inner quotes", () => {
	const original = 'NODE_OPTIONS="--import=./a.mjs"\n';
	const on = withNodeImport(
		original,
		"file:///C:/Users/a b/.graph-bench/capture/0.1.6/node/capture.mjs",
	);
	expect(on).toBe(
		'NODE_OPTIONS="--import=./a.mjs --import file:///C:/Users/a%20b/.graph-bench/capture/0.1.6/node/capture.mjs"\n',
	);
	expect(withoutNodeImport(on)).toBe(original);
	const single = "NODE_OPTIONS='--no-warnings'\n";
	expect(withoutNodeImport(withNodeImport(single, HOOK_URL))).toBe(single);
});

test("ours already present: nothing changes twice, and an older version's flag is replaced in place", () => {
	const on = withNodeImport("NODE_OPTIONS=--no-warnings\n", HOOK_URL);
	expect(withNodeImport(on, HOOK_URL)).toBe(on);
	const older =
		'NODE_OPTIONS=--import "file:///C:/h/capture/0.1.5/node/capture.mjs" --no-warnings\n';
	expect(withNodeImport(older, HOOK_URL)).toBe(
		`NODE_OPTIONS=--import "${HOOK_URL}" --no-warnings\n`,
	);
	expect(hasNodeImport(older)).toBe(true);
	expect(withoutNodeImport(older)).toBe("NODE_OPTIONS=--no-warnings\n");
});

test("a path with spaces stays one quoted word (D22)", () => {
	const spaced =
		"file:///C:/Users/a b/.graph-bench/capture/0.1.6/node/capture.mjs";
	const on = withNodeImport("X=1\n", spaced);
	expect(on).toContain(`NODE_OPTIONS=--import "${spaced}"`);
	expect(withoutNodeImport(on)).toBe("X=1\n");
});

test("a value that is not ours is left alone by off", () => {
	const original = "NODE_OPTIONS=--import=./capture.mjs\n";
	expect(withoutNodeImport(original)).toBe(original);
	expect(hasNodeImport(original)).toBe(false);
});

test("export prefix and CRLF line ends survive the round trip", () => {
	const original = "export NODE_OPTIONS=--no-warnings\r\nA=1\r\n";
	const on = withNodeImport(original, HOOK_URL);
	expect(on.startsWith("export NODE_OPTIONS=--no-warnings --import")).toBe(
		true,
	);
	expect(on).toContain("\r\n");
	expect(withoutNodeImport(on)).toBe(original);
});

test("the capture folder line is set once and taken out by key", () => {
	const once = withVariable("A=1\n", CAPTURE_DIR_KEY, "C:Usersa bcapture");
	expect(once).toBe("A=1\nGBENCH_CAPTURE_DIR=C:Usersa bcapture\n");
	expect(withVariable(once, CAPTURE_DIR_KEY, "/other")).toBe(
		"A=1\nGBENCH_CAPTURE_DIR=/other\n",
	);
	expect(withoutVariable(once, CAPTURE_DIR_KEY)).toBe("A=1\n");
});
