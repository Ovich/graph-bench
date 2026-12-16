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
	expect(shown).toContain("v:w 3 distinct of 5 samples");
	expect(shown).toContain("v:w t:1,t:2,t:4: the most common");
	expect(shown).toContain("v:w t:3: departs at line 41: end B");
	expect(shown).toContain("v:w t:5: departs at line 41: end C");
});

// exp-reading-3#1253: --group groups tries by the regex's first capture over the whole answer
function groupedLab(texts: (string | null)[], other?: string[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-group-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "g",
		source: { from: "new" },
		folder: join(folder, "g"),
	});
	const add = (variant: string, list: (string | null)[]) => {
		records.variants.add({
			name: variant,
			lab: "g",
			snapshot: "s",
			changes: [],
		});
		list.forEach((text, i) => {
			records.tries.add({
				variant,
				round: 1,
				n: i + 1,
				kind: "try",
				status: text === null ? "failed" : "answered",
				cost: 0,
				sentMs: i,
				...(text === null
					? { error: "boom" }
					: { response: { content: [{ type: "text", text }] } }),
			});
		});
	};
	add("g", texts);
	if (other) add("h", other);
	return context;
}

test("--group: by first capture, count desc, (none) and (failed) last", () => {
	const context = groupedLab([
		"about 19 years",
		"about 15 years",
		"about 19 years",
		"no figure",
		null,
		"about 19 years",
		"about 15 years",
		"about 14 years",
	]);
	const shown = labShownFor(context, "v:g", {
		answers: true,
		group: "about (\\d+) years",
	});
	expect(shown.text).toContain("19 ×3  t:1 t:3 t:6");
	const lines = shown.text.split("\n").filter((line) => line.includes(" ×"));
	expect(lines.map((line) => line.trim().split(" ")[0])).toEqual([
		"19",
		"15",
		"14",
		"(none)",
		"(failed)",
	]);
	const side = (
		shown.data as {
			sides: { grouped: { value: string }[]; tries: { failed: boolean }[] }[];
		}
	).sides[0];
	expect(side?.grouped.map((each) => each.value)).toEqual([
		"19",
		"15",
		"14",
		"(none)",
		"(failed)",
	]);
	expect(side?.tries[4]?.failed).toBe(true);
	// the grouped block replaces the per-try listing
	expect(shown.text).not.toContain("v:g/t:1:\n");
});

test("--group: no capture is the whole match; a group that did not take part is (none); none only when present", () => {
	const whole = labShownFor(groupedLab(["x=1", "x=2", "x=1"]), "v:g", {
		answers: true,
		group: "x=\\d",
	});
	expect(whole.text).toContain("x=1 ×2");
	expect(whole.text).not.toContain("(none)");
	const optional = labShownFor(groupedLab(["a", "ab"]), "v:g", {
		answers: true,
		group: "a(b)?",
	});
	expect(optional.text).toContain("b ×1");
	expect(optional.text).toContain("(none) ×1");
});

test("--group reads the whole answer even when --max cuts the listing; per side with --with", () => {
	const long = `${"pad line\n".repeat(400)}about 7 years`;
	const cut = labShownFor(groupedLab([long, long]), "v:g", {
		answers: true,
		group: "about (\\d+) years",
		maxTokens: 10,
	});
	expect(cut.text).toContain("7 ×2");
	const two = labShownFor(groupedLab(["k1", "k2"], ["k2", "k2"]), "v:g", {
		answers: true,
		with: "v:h",
		group: "k(\\d)",
	});
	expect(two.text).toContain("v:g group");
	expect(two.text).toContain("v:h group");
	expect(two.text).toContain("2 ×2  t:1 t:2");
});

test("--group: a bad regex is refused with exit 2", () => {
	const bad = labShownFor(groupedLab(["a"]), "v:g", {
		answers: true,
		group: "(",
	});
	expect(bad.exit).toBe(2);
	expect(bad.text).toContain("bad --group regex");
});

test("--group with a numeric-looking regex and no capture groups by the whole match, in place of the departs lines (fix-group-config-show)", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-group6-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "g",
		source: { from: "new" },
		folder: join(folder, "g"),
	});
	records.variants.add({ name: "g", lab: "g", snapshot: "s", changes: [] });
	["about 6 years", "about 9 years", "about 6 years", "no figure"].forEach(
		(text, i) => {
			records.tries.add({
				variant: "g",
				round: 1,
				n: i + 1,
				kind: "try",
				status: "answered",
				cost: 0,
				sentMs: i,
				response: { content: [{ type: "text", text }] },
			});
		},
	);
	const shown = labShownFor(context, "v:g", { answers: true, group: "6" }).text;
	expect(shown).toContain("group '6'");
	expect(shown).toContain("6 ×2  t:1 t:3");
	expect(shown).toContain("(none) ×2  t:2 t:4");
	expect(shown).not.toContain("departs at line");
	expect(shown).not.toContain("most tries didn't match");
	const loose = labShownFor(context, "v:g", { answers: true, group: "9" }).text;
	expect(loose).toContain("most samples didn't match: try a looser regex");
	const onLab = labShownFor(context, "lab:g", { answers: true });
	expect(onLab.exit).toBe(2);
	expect(onLab.text).toContain("--answers reads a variant's samples");
	expect(onLab.next).toEqual(["gbench show v:g --answers"]);
});
