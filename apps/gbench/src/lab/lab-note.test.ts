// The page's lab list carries the lab's own note (capture-hook#D9, US6): a lab from a call the hook did not see reads
// its words, one with no note carries none.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CAPTURE_FOR_EXACT_LAB, LAB_FROM_STREAM } from "./consts";
import type { LabReadContext } from "./lab-context";
import { labList } from "./lab-reads";

function labFolderWith(index: object): string {
	const folder = mkdtempSync(join(tmpdir(), "gbench-lab-note-"));
	mkdirSync(join(folder, ".lab"));
	writeFileSync(join(folder, ".lab", "index.json"), JSON.stringify(index));
	return folder;
}

const contextOf = (folders: string[]) =>
	({
		records: {
			labs: {
				list: () =>
					folders.map((folder, at) => ({
						name: `lab${at}`,
						folder,
						source: { from: "new" },
						created: "2026-12-07T10:00:00.000Z",
						spent: 0,
					})),
			},
			variants: { ofLab: () => [] },
			tries: { ofVariant: () => [] },
		},
	}) as unknown as LabReadContext;

test("a lab opened from a call the hook did not see lists its note; another lab lists none", () => {
	const approximate = labFolderWith({ note: LAB_FROM_STREAM });
	const exact = labFolderWith({});
	const gone = join(tmpdir(), "gbench-lab-note-missing");
	const { labs } = labList(contextOf([approximate, exact, gone]));
	expect(labs[0]?.note).toBe(LAB_FROM_STREAM);
	expect(labs[1]?.note).toBeUndefined();
	expect(labs[2]?.note).toBeUndefined();
});

test("a lab lists the capture kind of its source call, none when its folder says none (field-019#D4)", () => {
	const fromStream = labFolderWith({
		note: LAB_FROM_STREAM,
		capture: "stream",
	});
	const plain = labFolderWith({});
	const { labs } = labList(contextOf([fromStream, plain]));
	expect(labs[0]?.capture).toBe("stream");
	expect(labs[1]?.capture).toBeUndefined();
});

test("a rebuilt lab whose server has capture off now ends its note with the way to an exact lab (field-019#D4)", () => {
	const folder = labFolderWith({ note: LAB_FROM_STREAM, capture: "stream" });
	const project = mkdtempSync(join(tmpdir(), "gbench-lab-note-project-"));
	const context = {
		records: {
			project: { folder: project, captureFolder: join(project, "capture") },
			labs: {
				list: () => [
					{
						name: "lab0",
						folder,
						source: {
							from: "call",
							address: "agent/r1/0001",
							graphId: "agent",
							node: "think",
							n: 1,
						},
						created: "2026-12-07T10:00:00.000Z",
						spent: 0,
					},
				],
			},
			variants: { ofLab: () => [] },
			tries: { ofVariant: () => [] },
		},
	} as unknown as LabReadContext;
	expect(labList(context).labs[0]?.note).toBe(
		`${LAB_FROM_STREAM} · ${CAPTURE_FOR_EXACT_LAB}`,
	);
});
