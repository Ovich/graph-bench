// Takes the viewer's snapshots off its main thread (dev tooling, never shipped): a snapshot of JOBAPP's store is one
// synchronous `VACUUM INTO` that stalls every request for as long as it takes, so the one `Source` lives here.
// Asked `{ into }`, it answers whether the source changed since its last snapshot and, when it did, takes one into `into`.
import { openSource } from "./source";

export interface SnapshotAsk {
	source: string;
	into: string;
}
export type SnapshotAnswer =
	| { took: false }
	| { took: true; mode: "backup" | "copy" | null }
	| { failed: string };

declare const self: Worker;

let opened: { folder: string; source: ReturnType<typeof openSource> } | null =
	null;
let tookOne = false;

self.onmessage = (event: MessageEvent<SnapshotAsk>) => {
	const { source: folder, into } = event.data;
	try {
		if (opened?.folder !== folder)
			opened = { folder, source: openSource(folder) };
		const { source } = opened;
		if (tookOne && !source.changed()) {
			self.postMessage({ took: false } satisfies SnapshotAnswer);
			return;
		}
		source.snapshotInto(into);
		tookOne = true;
		self.postMessage({
			took: true,
			mode: source.mode,
		} satisfies SnapshotAnswer);
	} catch (error) {
		self.postMessage({ failed: String(error) } satisfies SnapshotAnswer);
	}
};
