// V5-m7: a lab written new (`lab --new`) has no stream: its files and hint say what it needs, never a stream's absence.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { labVerb } from ".";
import { labShownFor } from "./lab-show";
import { NEW_LAB_USER_FILE } from "./reading/consts";

async function handLab() {
	const home = mkdtempSync(join(tmpdir(), "gbench-new-lab-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-22T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const made = await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { new: "hand" },
		folder,
	});
	return { context, made };
}

test("V5-m7: lab --new says what a hand lab needs, never `not in the stream`", async () => {
	const { made } = await handLab();
	expect(made.exit).toBe(0);
	expect(made.text).not.toContain("not in the stream");
	expect(made.text).not.toContain("fill from the project's code");
	expect(made.text).toContain(
		"tools.json  missing: none yet, write it if the call needs it",
	);
	expect(made.text).toContain(
		`hint: a lab written new needs its user turn: write ${NEW_LAB_USER_FILE}; tools.json, format.json, params.json (tool_choice, thinking, effort) only if the call needs them`,
	);
});

test("V5-m7: show lab: of a hand lab says the same, its user turn dropped from the hint once written", async () => {
	const { context, made } = await handLab();
	const folder = (made.data as { folder: string }).folder;
	const before = labShownFor(context, "lab:hand", {}).text;
	expect(before).not.toContain("not in the stream");
	expect(before).toContain("needs its user turn");
	writeFileSync(join(folder, NEW_LAB_USER_FILE), "Hello");
	const after = labShownFor(context, "lab:hand", {}).text;
	expect(after).not.toContain("needs its user turn");
	expect(after).toContain(
		"hint: a lab written new: tools.json, format.json, params.json (tool_choice, thinking, effort) only if the call needs them",
	);
});
