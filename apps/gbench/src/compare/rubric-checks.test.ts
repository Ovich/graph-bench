// A check is checked with the file that names it, not first on a sample: a built-in's argument, a file of checks/ there,
// loading, answering, declaring the nodes it reads.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Compare } from ".";

const folder = mkdtempSync(join(tmpdir(), "gbench-rubric-checks-"));
mkdirSync(join(folder, "checks"));
const file = (name: string, text: string) =>
	writeFileSync(join(folder, "checks", `${name}.mjs`), text);
file(
	"short",
	'export const nodes = ["draft"];\nexport default ({ nodes }) => ({ pass: nodes.length > 0 });',
);
file("broken", "export const nodes = [;\n");
file("undeclared", "export default () => ({ pass: true });");
file("inert", 'export const nodes = "*";\nexport const other = 1;');

const faultOf = (check: string) =>
	Compare.checkFault({ recordsFolder: folder }, check);

test("a check's faults before anything is spent: built-in argument, file missing, not loading, not answering, no steps", () => {
	expect(faultOf("words 45-65")).toBeUndefined();
	expect(faultOf("words lots")).toContain("words takes a range");
	expect(faultOf("short")).toBeUndefined();
	expect(faultOf("absent")).toContain("check absent: none of the bench's");
	expect(faultOf("broken")).toContain("check broken: does not load:");
	expect(faultOf("undeclared")).toContain(
		"check undeclared: declares no steps",
	);
	expect(faultOf("inert")).toContain(
		"check inert: its default export is not a function",
	);
}, 60_000);
