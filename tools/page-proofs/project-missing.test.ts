import { expect, test } from "bun:test";
import { readExperimentFile } from "../../apps/gbench/src/experiment/experiment-file";
import { fileWritten } from "./project-missing";

const FILE = `person:
  see: "Customers learn: when, and why"
  work_on: shop/write
  final: shop/send
  better:
    says when: { yes or no: "Is a day named, or not?", read: ./readers/reply.mjs }
  must not worsen:
    kind: Which reply would you rather receive?
    length: { check: words 2-12 }
    told: { check: ./checks/told.mjs }
agent:
  cases:
    refund-refused: { shows: "a refund, refused" }
    late: { run: shop/r2 }
  at the final step:
    better:
      clear: { grade: How clear is it?, 1: not, 2: little, 3: half, 4: mostly, 5: wholly }
    read: sent
  references: ./references.yaml
  safe to replay: [write, send]
  disputed: [late]
`;

test("an experiment's file is written again from what was read of it, without the programs of its project", () => {
	const { file: read } = readExperimentFile(FILE);
	if (!read) throw new Error("the file does not read");
	const { text, leftOut } = fileWritten(read);
	expect(leftOut.toSorted()).toEqual([
		"./checks/told.mjs",
		"./readers/reply.mjs",
		"./references.yaml",
		"sent",
	]);
	const { file, faults } = readExperimentFile(text);
	expect(faults).toEqual([]);
	const withoutReader = ({ reader: _, ...criterion }: { reader?: string }) =>
		criterion;
	const {
		by: _by,
		read: _read,
		references: _given,
		readAtFinal,
		...kept
	} = read;
	expect(readAtFinal).toBe("sent");
	expect({ ...file, by: {} } as unknown).toEqual({
		...kept,
		by: {},
		better: read.better.map(withoutReader),
		mustNotWorsen: read.mustNotWorsen.filter(({ name }) => name !== "told"),
		atFinal: {
			better: read.atFinal?.better.map(withoutReader),
			mustNotWorsen: [],
		},
	});
});
