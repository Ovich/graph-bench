// Follows a source folder's records through scratch snapshots (dev tooling, never shipped).
// Every poll that finds the source changed takes a fresh snapshot into the idle one of two scratch homes (in a worker,
// so the viewer answers meanwhile), opens the bench's own `Records` on it and swaps it in; the viewer only ever reads
// through the returned `records`.
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { restrictToOwner } from "../../apps/gbench/src/lib/owner-only-access";
import { Records } from "../../apps/gbench/src/records";
import type { SnapshotAnswer, SnapshotAsk } from "./snapshot-worker";
import type { Source } from "./source";

export const FOLLOW_INTERVAL_MS = 1_500;
const SNAPSHOT_LIMIT_MS = 60_000;

export interface Follower {
	/** The newest snapshot's records, one object for the viewer's life. */
	records: Records;
	/** How the newest snapshot was taken. */
	mode: () => "backup" | "copy" | null;
	/** Polls once (the interval calls this); resolves true when a new snapshot was swapped in. */
	poll(): Promise<boolean>;
	stop(): void;
}

export async function follow(options: {
	/** The source records folder (`records.sqlite` in it): only read. */
	source: string;
	/** A scratch folder of the dev tool's own: the snapshots live here. */
	scratch: string;
	name: string;
}): Promise<Follower> {
	const snapshots = new Worker(
		new URL("./snapshot-worker.ts", import.meta.url).href,
	);
	const project = join(options.scratch, "project");
	mkdirSync(project, { recursive: true });
	const homes = [
		join(options.scratch, "slot-a"),
		join(options.scratch, "slot-b"),
	];
	let current: { records: Records; slot: number } | null = null;
	let generation = 0;
	let mode: Source["mode"] = null;
	let polling: Promise<boolean> | null = null;
	const clock = () => new Date();

	const takeSnapshot = (into: string) =>
		new Promise<SnapshotAnswer>((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error("the snapshot took over a minute")),
				SNAPSHOT_LIMIT_MS,
			);
			snapshots.onmessage = (event: MessageEvent<SnapshotAnswer>) => {
				clearTimeout(timer);
				resolve(event.data);
			};
			snapshots.postMessage({
				source: options.source,
				into,
			} satisfies SnapshotAsk);
		});

	const pollOnce = async (): Promise<boolean> => {
		const slot = current ? 1 - current.slot : 0;
		const home = homes[slot] as string;
		const into = dirname(Records.captureFolder(project, { home }));
		const answer = await takeSnapshot(into);
		if ("failed" in answer) throw new Error(answer.failed);
		if (!answer.took) return false;
		mode = answer.mode;
		// `Records.open` cuts its folder to the owner on Windows with an ACL that is not inherited, which would lock out
		// the files already in it: give each its own grant first.
		for (const name of readdirSync(into))
			restrictToOwner(join(into, name), 0o600);
		const records = Records.open(project, { clock, home });
		const old = current;
		current = { records, slot };
		generation++;
		old?.records.close();
		return true;
	};
	// One snapshot at a time: a poll asked while one runs shares it.
	const poll = (): Promise<boolean> => {
		polling ??= pollOnce().finally(() => {
			polling = null;
		});
		return polling;
	};
	await poll();

	const records = new Proxy({} as Records, {
		get(_, key: string | symbol) {
			const held = (current as { records: Records }).records;
			if (key === "changeMark")
				return () => `${generation}:${held.changeMark()}`;
			if (key === "project") return { ...held.project, name: options.name };
			return Reflect.get(held, key);
		},
	});
	return {
		records,
		mode: () => mode,
		poll,
		stop() {
			current?.records.close();
			current = null;
			snapshots.terminate();
		},
	};
}
