// What a test has a page's thread do, from the process that started it: be busy as in a heavy reading, throw where nothing
// catches, end by itself, or be ended from outside. Loaded in the thread too, where it listens.
import { isMainThread } from "node:worker_threads";

type ThreadAct = { block: number } | { throw: string } | { exit: number };
const ACTS = "page-thread-acts";
/** Where the thread says it was told, before it does it. */
const TOLD = "page-thread-told";

if (!isMainThread)
	new BroadcastChannel(ACTS).onmessage = (event) => {
		const act = (event as MessageEvent<ThreadAct>).data;
		new BroadcastChannel(TOLD).postMessage(true);
		if ("block" in act) Bun.sleepSync(act.block);
		else if ("throw" in act)
			// out of this listener: nothing of the thread's own is there to catch it
			setTimeout(() => {
				throw new Error(act.throw);
			});
		else process.exit(act.exit);
	};

/** Every page's thread started from here on does as told; before the first one starts. */
export function actingPageThreads() {
	const threads: Worker[] = [];
	const BunWorker = globalThis.Worker;
	globalThis.Worker = class extends BunWorker {
		constructor(...[url, options]: ConstructorParameters<typeof Worker>) {
			super(url, { ...options, preload: [import.meta.path] });
			threads.push(this);
		}
	} as typeof Worker;
	return {
		/** Ended from outside, as it stands. */
		end: () => threads.at(-1)?.terminate(),
		/** Once the thread has heard it: what is asked of the page next finds it at it. */
		act: (act: ThreadAct) => {
			const heard = Promise.withResolvers<void>();
			const told = new BroadcastChannel(TOLD);
			told.onmessage = () => {
				told.close();
				heard.resolve();
			};
			new BroadcastChannel(ACTS).postMessage(act);
			return heard.promise;
		},
	};
}
