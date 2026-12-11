// A round's peers, filed or not, and whether their verdicts split (exp-reading#1249): the agent reads every peer,
// a peer reading `--by` its name only its own.
import type { ExperimentRecord, VerdictRecord } from "../records";

/** Each mandate peer, filed or not: a verdict `--by` it on the variant, held or waiting on the person (exp-reading#1249). */
export function peersFiledOf(
	peerNames: string[],
	onVariant: VerdictRecord[],
): { name: string; filed: boolean }[] {
	return peerNames.map((name) => ({
		name,
		filed: onVariant.some(
			(each) => typeof each.by === "object" && each.by.peer === name,
		),
	}));
}

/** Two filed verdicts on a variant that differ (keep vs next): shown as "split" where they are visible. */
export const splitOf = (onVariant: VerdictRecord[]) =>
	new Set(onVariant.map((each) => each.kind)).size > 1;

export const peersFiledText = (filed: { name: string; filed: boolean }[]) =>
	filed
		.map((peer) => `${peer.name} ${peer.filed ? "filed" : "not filed"}`)
		.join(" · ");

/** The brief's peer line: every peer to the agent, its own status to a peer (exp-reading#1249). */
export function briefPeersLine(
	experiment: ExperimentRecord | undefined,
	verdicts: VerdictRecord[],
	reader: string | undefined,
): string[] {
	const names = experiment?.mandate.peers.map((peer) => peer.name) ?? [];
	if (names.length === 0) return [];
	const filed = peersFiledOf(names, verdicts);
	if (reader === undefined)
		return [
			`peers: ${peersFiledText(filed)}${splitOf(verdicts) ? " · split" : ""}`,
		];
	const own = filed.find((peer) => peer.name === reader);
	return own ? [`you: ${own.filed ? "filed" : "not filed"}`] : [];
}
