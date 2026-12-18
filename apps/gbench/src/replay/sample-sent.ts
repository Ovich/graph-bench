// What each sample call was actually sent (node-replay T6): the stream carries no effort, so it is read from the capture
// hook's record of the version server's request, joined by the run's id, the call's node and its order in that node.
import { sentOfCaptured } from "../calls";
import type { CapturedCallRecord, SampleCallRecord } from "../records";

/** The sample's calls, each with the effort its captured request asked (and its model when the stream lacked one). */
export function withSent(
	calls: SampleCallRecord[],
	captured: CapturedCallRecord[],
): SampleCallRecord[] {
	const byNode = new Map<string, CapturedCallRecord[]>();
	for (const each of captured) {
		const node = each.node ?? "";
		byNode.set(node, [...(byNode.get(node) ?? []), each]);
	}
	const taken = new Map<string, number>();
	return calls.map((call) => {
		const at = taken.get(call.node) ?? 0;
		taken.set(call.node, at + 1);
		const match = byNode.get(call.node)?.[at];
		if (!match) return call;
		const { model, effort } = sentOfCaptured(match);
		return {
			...call,
			...(!call.model && model ? { model } : {}),
			...(effort ? { effort } : {}),
		};
	});
}
