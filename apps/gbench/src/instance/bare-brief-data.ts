// What bare `gbench --json` carries of the instance's brief (IS-5): the servers at the top, as every verb's envelope
// carries them, the same rows as the brief's own; the whole brief beside, with what this shell's sends would do.
import type { LabSendsWord } from "@graph-bench/contracts";

export function bareBriefData(briefData: unknown, labSends: LabSendsWord) {
	const brief = briefData as { servers?: unknown[] };
	return { servers: brief.servers ?? [], brief: { ...brief, labSends } };
}
