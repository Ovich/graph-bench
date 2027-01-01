// The page's server, on a thread of its own: it holds the address the person knows, so nothing the machinery does keeps
// the page waiting, nor the page a command. Hides the Worker, its routes, the page's assets, and starting it again after
// it ends; the machinery sees `PageThread` alone: its code read ahead, then its start.

import type { ProcessFault } from "../lib/process-fault";
import { isCompiled } from "../lib/self-command";
import type { PageThreadSays, PageThreadStart } from "./thread-messages";

/** How often in a while a thread that ended by itself is started again: past it, something ends it each time. */
const RESTARTS_MOST = 3;
const RESTARTS_WITHIN_MS = 60_000;
/** Before another try at an address that could not be held again. */
const RETRY_PAUSE_MS = 1_000;
const STOP_LIMIT_MS = 2_000;

interface PageThreadOptions extends PageThreadStart {
	/** Pages open now, by count: the instance ends once unused. */
	onPages(open: number): void;
	/** A fault of the thread's own: kept as the instance's, so the ping and `doctor` say it. */
	onFault(fault: ProcessFault): void;
	/** It ended more often than it is started again: the instance ends, with the reason. */
	onGaveUp(why: string): void;
}

/** One thread, listening. */
interface OpenThread {
	port: number;
	/** Why it ended, once it has. */
	ended: Promise<string>;
	end(): void;
}

/** Compiled, the thread's entry is a file of the binary beside the main one (the builds name both: `package.json`). */
const threadEntry = () =>
	new URL(`./page/page-thread.js`, import.meta.url).href;
const threadSource = () => new URL("./page-thread.ts", import.meta.url).href;

/** A thread whose code is being read, told nothing yet; `ended` says why it ended, once it has. */
function loadThread(): { worker: Worker; ended: Promise<string> } {
	const worker = new Worker(isCompiled() ? threadEntry() : threadSource(), {
		// as it is now, one bench home for both: left out, Bun gives the environment this process was born with
		env: { ...process.env } as Record<string, string>,
	});
	let lastError: string | undefined;
	worker.addEventListener("error", ({ message }) => {
		lastError = message;
	});
	const ended = new Promise<string>((resolve) => {
		worker.addEventListener("close", ({ code }) =>
			resolve(lastError ?? `it ended with code ${code}`),
		);
	});
	return { worker, ended };
}

let loadedAhead: ReturnType<typeof loadThread> | undefined;

/** Reads the first thread's code beside whatever the bench does before it can start it: its records opened. */
function loadAhead(): void {
	loadedAhead ??= loadThread();
}

/** Starts one thread; resolves once it listens, rejects with why it can't. */
function openThread(
	start: PageThreadStart,
	{ onPages, onFault }: Pick<PageThreadOptions, "onPages" | "onFault">,
): Promise<OpenThread> {
	const { worker, ended } = loadedAhead ?? loadThread();
	loadedAhead = undefined;
	return new Promise((resolve, reject) => {
		const heard = {
			listening: ({ port }) =>
				resolve({ port, ended, end: () => worker.terminate() }),
			refused: ({ message, code }) => {
				reject(Object.assign(new Error(message), code ? { code } : {}));
				worker.terminate();
			},
			pages: ({ open }) => onPages(open),
			fault: ({ fault }) => onFault(fault),
		} satisfies {
			[Kind in PageThreadSays["kind"]]: (
				said: Extract<PageThreadSays, { kind: Kind }>,
			) => void;
		};
		worker.addEventListener(
			"message",
			({ data }: MessageEvent<PageThreadSays>) =>
				(heard[data.kind] as (said: PageThreadSays) => void)(data),
		);
		void ended.then((why) => reject(new Error(`the page's thread: ${why}`)));
		worker.postMessage(start);
	});
}

/** Starts the thread and resolves once it listens; rejects with why it can't (the port held), as Bun.serve throws. */
async function start(
	options: PageThreadOptions,
): Promise<{ port: number; stop(): Promise<void> }> {
	const { onPages, onFault, onGaveUp, ...asked } = options;
	let thread = await openThread(asked, options);
	// the address the person knows, also when the system picked it
	const kept = { ...asked, port: thread.port };
	let isStopped = false;

	/** Another thread on the same address; one that can't hold it yet has ended already. */
	const openedAgain = async (): Promise<OpenThread> => {
		try {
			return await openThread(kept, options);
		} catch (error) {
			await Bun.sleep(RETRY_PAUSE_MS);
			return {
				port: kept.port,
				ended: Promise.resolve((error as Error).message),
				end: () => undefined,
			};
		}
	};
	const keepUp = async () => {
		let restarts: number[] = [];
		for (;;) {
			const why = await thread.ended;
			if (isStopped) return;
			onPages(0);
			const now = performance.now();
			restarts = restarts.filter((at) => now - at < RESTARTS_WITHIN_MS);
			if (restarts.length === RESTARTS_MOST) {
				onGaveUp(
					`the page's thread ended ${RESTARTS_MOST + 1} times within a minute, the last time: ${why}`,
				);
				return;
			}
			restarts.push(now);
			onFault({
				where: "the page's thread ended, started again",
				what: why,
				at: new Date().toISOString(),
			});
			thread = await openedAgain();
			if (isStopped) thread.end();
		}
	};
	void keepUp();

	return {
		port: kept.port,
		stop: async () => {
			isStopped = true;
			thread.end();
			await Promise.race([thread.ended, Bun.sleep(STOP_LIMIT_MS)]);
		},
	};
}

export const PageThread = { loadAhead, start };
