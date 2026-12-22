// T59a: what the bench keeps on the disk is bounded. At each start the copies a gather made 30 days ago go; what went is
// said once, with the space it freed, by the first brief, doctor or page to read next.
import { sizeWords } from "../lib/size-words";
import { Records } from "../records";
import type { InstanceContext } from "./verb-routes";

export function dropUnusedOnDisk({ records, clock }: InstanceContext): void {
	const { recordsFolder } = records.project;
	const freed: [string, number][] = [
		[
			"the copies gathers made 30 days ago and more",
			Records.dropOldCheckoutCopies(recordsFolder, clock()),
		],
	];
	const said = freed.filter(([, bytes]) => bytes > 0);
	if (said.length)
		Records.sayOnce(
			recordsFolder,
			`freed ${sizeWords(said.reduce((sum, [, bytes]) => sum + bytes, 0))} at the bench's start: ${said.map(([what, bytes]) => `${what} (${sizeWords(bytes)})`).join(", ")}`,
		);
}
