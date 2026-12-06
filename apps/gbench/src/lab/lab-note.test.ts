// The page's lab list carries the lab's own note (capture-hook#D9, US6): a lab from a call the hook did not see reads
// `approximate`, one with no note carries none.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APPROXIMATE_LAB } from "./consts";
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

test("a lab opened from a call the hook did not see lists its approximate note; another lab lists none", () => {
	const approximate = labFolderWith({ note: APPROXIMATE_LAB });
	const exact = labFolderWith({});
	const gone = join(tmpdir(), "gbench-lab-note-missing");
	const { labs } = labList(contextOf([approximate, exact, gone]));
	expect(labs[0]?.note).toBe(APPROXIMATE_LAB);
	expect(labs[1]?.note).toBeUndefined();
	expect(labs[2]?.note).toBeUndefined();
});
