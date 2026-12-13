// One experiment agreed at once, 700 tries answered in 67 labs (two variants each) with replies of 12 KB, and two
// graders' marks on each try: 1,400 in all (the shape the page and `Experiment.detail` are measured on).
import { join } from "node:path";
import { experimentVerb } from "../../apps/gbench/src/experiment";
import type { Records } from "../../apps/gbench/src/records";

export const LARGE_TRIES = 700;
export const LARGE_LABS = 67;
export const LARGE_GRADERS = ["judge-a", "judge-b"];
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
			budget: 5,
			involve: "on [keep]",
			peers: [],
		}),
	});
	let sent = 0;
	for (let lab = 0; lab < LARGE_LABS; lab++) {
		const name = `l${lab}`;
		records.labs.create({
			name,
			source: { from: "new" },
			folder: join(folder, name),
		});
		for (const variant of [name, `${name}-2`]) {
			records.variants.add({
				name: variant,
				lab: name,
				snapshot: "s",
				changes: [],
				why: `idea ${lab % 37}`,
			});
			for (let n = 1; n <= 6 && sent < LARGE_TRIES; n++, sent++) {
				records.tries.add({
					variant,
					round: 1,
					n,
					kind: "try",
					status: "answered",
					cost: 0.001,
					sentMs: Date.now() + sent,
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
