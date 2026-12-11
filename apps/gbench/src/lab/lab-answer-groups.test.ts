// `show v:<variant> --answers` says where distinct answers depart from the most common one, past any shared opening
// (fix-brief-counts): the difference shows even when every try opens alike.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { labShownFor } from "./lab-show";

test("--answers names each distinct group's tries and the line where it departs", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-groups-"));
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
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	const opening = "same opening\n".repeat(40);
	const texts = ["end A", "end A", "end B", "end A", "end C"];
	texts.forEach((end, i) => {
		records.tries.add({
			variant: "w",
			round: 1,
			n: i + 1,
			kind: "try",
			status: "answered",
			cost: 0,
			sentMs: i,
			response: { content: [{ type: "text", text: `${opening}${end}` }] },
		});
	});
	const shown = labShownFor(context, "v:w", { answers: true }).text;
	expect(shown).toContain("v:w 3 distinct of 5 tries");
	expect(shown).toContain("v:w t:1,t:2,t:4: the most common");
	expect(shown).toContain("v:w t:3: departs at line 41: end B");
	expect(shown).toContain("v:w t:5: departs at line 41: end C");
});
