// One experiment agreed at once, 700 tries answered in 67 labs (two variants each) with replies of 12 KB, and two
// graders' marks on each try: 1,400 in all (the shape the page and `Experiment.detail` are measured on).
import { experimentVerb } from "../../apps/gbench/src/experiment";
import { labVerb } from "../../apps/gbench/src/lab";
import { readBody, storeVariant } from "../../apps/gbench/src/lab/lab-folder";
import type { Records } from "../../apps/gbench/src/records";

const LARGE_TRIES = 700;
const LARGE_LABS = 67;
const LARGE_GRADERS = ["judge-a", "judge-b"];
const REPLY = "word ".repeat(2400);

export async function writeLargeExperiment(
	records: Records,
	folder: string,
): Promise<void> {
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	await experimentVerb(context, {
		verb: "experiment",
		args: ["which wording keeps the answer short?"],
		flags: { agreed: "go" },
		folder: ".",
		inputText: JSON.stringify({
			good: "a short, right answer",
			read: ["response.text"],
			baseline: "w",
			cases: 1,
			self_check: false,
			budget: 5,
			involve: "on [keep]",
			peers: [],
		}),
	});
	// 700 tries over the 134 variants of the 67 labs: five or six each, every lab holding some
	const VARIANTS = LARGE_LABS * 2;
	const triesOf = (variant: number) =>
		Math.floor((LARGE_TRIES * (variant + 1)) / VARIANTS) -
		Math.floor((LARGE_TRIES * variant) / VARIANTS);
	for (let lab = 0; lab < LARGE_LABS; lab++) {
		const name = `l${lab}`;
		const opened = await labVerb(context, {
			verb: "lab",
			args: [],
			flags: { new: name },
			folder: ".",
		});
		if (opened.exit !== 0) throw new Error(opened.text);
		const labFolder = records.labs.get(name)?.folder ?? "";
		const recorded = readBody(labFolder, null);
		if (!recorded) throw new Error(`${name}: no recorded body`);
		for (const [index, variant] of [name, `${name}-2`].entries()) {
			storeVariant(labFolder, variant, recorded);
			records.variants.add({
				name: variant,
				lab: name,
				...(index ? { parent: name } : {}),
				snapshot: "s",
				changes: [],
				why: `idea ${lab % 37}`,
			});
			for (let n = 1; n <= triesOf(lab * 2 + index); n++) {
				records.tries.add({
					variant,
					round: 1,
					n,
					kind: "try",
					status: "answered",
					cost: 0.001,
					sentMs: Date.now(),
					response: { content: [{ type: "text", text: REPLY }] },
					usage: { input_tokens: 10, output_tokens: 100 + n },
					experiment: 1,
				});
				for (const by of LARGE_GRADERS)
					records.grades.add({
						target: { kind: "try", variant, n },
						ok: n % 2 === 0,
						why: "fixture",
						by,
					});
			}
		}
	}
}
