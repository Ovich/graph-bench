// A lab's column carries the lab's own note (capture-hook#D9, US6): a lab from a call the hook did not see reads
// its words, one with no note carries none.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LabRecord } from "../records";
import { CAPTURE_FOR_EXACT_LAB, LAB_FROM_STREAM } from "./reading/consts";
import type { LabReadContext } from "./reading/lab-context";
import { noteOf } from "./reading/lab-reads";

function labFolderWith(index: object): string {
	const folder = mkdtempSync(join(tmpdir(), "gbench-lab-note-"));
	mkdirSync(join(folder, ".lab"));
	writeFileSync(join(folder, ".lab", "index.json"), JSON.stringify(index));
	return folder;
}

const noteIn = (folder: string, context = { records: {} }) =>
	noteOf(
		context as unknown as LabReadContext,
		{ folder, source: { from: "new" } } as LabRecord,
	);

test("a lab opened from a call the hook did not see has its note; another lab has none", () => {
	expect(noteIn(labFolderWith({ note: LAB_FROM_STREAM }))).toBe(
		LAB_FROM_STREAM,
	);
	expect(noteIn(labFolderWith({}))).toBeUndefined();
	expect(noteIn(join(tmpdir(), "gbench-lab-note-missing"))).toBeUndefined();
});

test("a rebuilt lab whose server has capture off now ends its note with the way to an exact lab (field-019#D4)", () => {
	const folder = labFolderWith({ note: LAB_FROM_STREAM, capture: "stream" });
	const project = mkdtempSync(join(tmpdir(), "gbench-lab-note-project-"));
	const context = {
		records: {
			project: { folder: project, captureFolder: join(project, "capture") },
		},
	} as unknown as LabReadContext;
	const source = { from: "call", graphId: "agent" };
	expect(noteOf(context, { folder, source } as LabRecord)).toBe(
		`${LAB_FROM_STREAM} · ${CAPTURE_FOR_EXACT_LAB}`,
	);
});
