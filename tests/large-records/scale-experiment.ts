// One experiment of any size, as a prompt benchmark sends it: labs imported from requests, three to five tries each,
// one lab in ten with a changed variant under one of twenty reasons, every lab under two tags, a mark by one grader on
// each try and by a second on every other. Written to the records and the labs' folders as the verbs leave them.
import { experimentVerb } from "../../apps/gbench/src/experiment";
import {
	labFolderOf,
	storeVariant,
	writeIndex,
	writeLab,
} from "../../apps/gbench/src/lab/lab-folder";
import { writtenOfRequest } from "../../apps/gbench/src/lab/lab-reimport";
import type { Records } from "../../apps/gbench/src/records";
import { messageOf, requestOf, usageOf } from "./realistic-bodies";

const TRIES_PER_LAB = 4;
const IDEAS = 20;
const LABS_PER_TAG = 25;

export async function writeScaleExperiment(
	records: Records,
	folder: string,
	tries: number,
): Promise<{ labs: number; tries: number }> {
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const agreed = await experimentVerb(context, {
		verb: "experiment",
		args: ["does the new wording read better?"],
		flags: { agreed: "go" },
		folder: ".",
		inputText: JSON.stringify({
			good: "reads like a human wrote it",
			read: ["response.content[0].text"],
			baseline: "w",
			cases: 1,
			self_check: false,
			budget: 5_000,
			involve: "at-end",
			peers: [],
		}),
	});
	if (agreed.exit !== 0) throw new Error(agreed.text);
	const labs = Math.ceil(tries / TRIES_PER_LAB);
	let seed = 0;
	let sentMs = Date.now();
	const sendTries = (variant: string, count: number) => {
		for (let n = 1; n <= count; n++) {
			seed++;
			sentMs += 3;
			records.tries.add({
				variant,
				round: 1,
				n,
				kind: "try",
				status: "answered",
				cost: 0.0021,
				sentMs,
				firstContentMs: sentMs + 700,
				endedMs: sentMs + 2_400,
				response: messageOf(seed),
				usage: usageOf(seed),
				bodyHash: "scale",
				experiment: 1,
			});
			for (const by of n % 2 ? ["judge-a"] : ["judge-a", "judge-b"])
				records.grades.add({
					target: { kind: "try", variant, n },
					ok: seed % 3 !== 0,
					why: "made up for the measure",
					by,
					source: "tests/large-records",
				});
		}
	};
	for (let lab = 0; lab < labs; lab++) {
		const name = `c${lab}x`;
		const request = requestOf(lab);
		const body = Buffer.from(JSON.stringify(request), "utf8");
		const written = writtenOfRequest(body);
		const labFolder = labFolderOf(records.project.recordsFolder, name);
		const index = {
			language: "python",
			capture: "exact",
			exact: true,
		} as unknown as Parameters<typeof writeLab>[2];
		writeLab(labFolder, written, index);
		records.labs.create({
			name,
			source: { from: "request", file: `${name}.json` },
			folder: labFolder,
		});
		records.labs.addTags(name, [
			"bench",
			`batch-${Math.floor(lab / LABS_PER_TAG)}`,
		]);
		const changed = lab % 10 === 9;
		const total = 3 + (lab % 3);
		storeVariant(labFolder, name, written);
		records.variants.add({
			name,
			lab: name,
			snapshot: "scale",
			changes: [],
			request,
		});
		sendTries(name, changed ? total - 2 : total);
		let base = name;
		if (changed) {
			base = `${name}-2`;
			storeVariant(labFolder, base, written);
			records.variants.add({
				name: base,
				lab: name,
				parent: name,
				snapshot: "scale-2",
				why: `idea ${lab % (IDEAS * 10)}: a shorter opening`,
				changes: [{ file: "system.1.text.md", change: "edited" }],
				request,
			});
			sendTries(base, 2);
		}
		writeIndex(labFolder, {
			...index,
			files: Object.keys(written.files),
			base,
		});
	}
	return { labs, tries: seed };
}
