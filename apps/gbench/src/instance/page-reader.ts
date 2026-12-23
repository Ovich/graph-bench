// The page's reads of a run on a thread of their own, over a second connection to the same records: a recording taken in,
// a verb or an experiment's work on the instance's thread holds no view back. Until it is up, and once it failed, the
// instance's thread answers, by the same functions (`run-reads.ts`).

import { isCompiled } from "../lib/self-command";
import type { Records } from "../records";
import { type ReadAnswered, type RunReadPath, runReadOf } from "./run-reads";

export interface PageReader {
	answer(path: RunReadPath, request: Bun.BunRequest<string>): Promise<Response>;
	/** Whether its thread answers now; else the instance's does. */
	isUp(): boolean;
	stop(): void;
}

const workerUrl = () =>
	new URL(
		isCompiled() ? "./page-reader.worker.js" : "../page-reader.worker.ts",
		import.meta.url,
	).href;

export function startPageReader(records: Records, folder: string): PageReader {
	const waiting = new Map<number, (answered?: ReadAnswered) => void>();
	let isUp = false;
	let lastId = 0;
	const worker = new Worker(workerUrl(), {
		// a thread takes the environment its process started with: the bench home named since is given
		env: { ...process.env } as Record<string, string>,
	});
	worker.unref();
	const failed = () => {
		isUp = false;
		worker.terminate();
		for (const answer of waiting.values()) answer();
		waiting.clear();
	};
	worker.onerror = failed;
	worker.addEventListener("close", failed);
	worker.onmessage = ({ data }: MessageEvent<ReadAnswered>) => {
		if ("ready" in data) {
			isUp = true;
			return;
		}
		waiting.get(data.id)?.(data);
		waiting.delete(data.id);
	};
	worker.postMessage({ folder });

	return {
		async answer(path, request) {
			const asked = { path, params: { ...request.params }, url: request.url };
			if (!isUp) return runReadOf(records, asked);
			const id = ++lastId;
			const answered = await new Promise<ReadAnswered | undefined>(
				(resolve) => {
					waiting.set(id, resolve);
					worker.postMessage({ id, ...asked });
				},
			);
			if (!answered || "ready" in answered) return runReadOf(records, asked);
			if ("error" in answered) throw new Error(answered.error);
			return new Response(answered.body, {
				status: answered.status,
				headers: answered.type ? { "content-type": answered.type } : {},
			});
		},
		isUp: () => isUp,
		stop: failed,
	};
}
