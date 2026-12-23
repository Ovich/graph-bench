// The page reader's thread (`instance/page-reader.ts`): the project's records opened a second time, the page's reads of
// a run answered from them. Beside `main.ts`, where the compiled binary finds it. It takes in no capture: the
// instance's thread does.
import { Cache } from "./cache";
import type { ReadAnswered, ReadAsked } from "./instance/run-reads";
import { runReadOf } from "./instance/run-reads";
import { Records } from "./records";

declare const self: Worker;

const say = (answered: ReadAnswered, moved: ArrayBuffer[] = []) =>
	self.postMessage(answered, moved);

self.onmessage = ({ data }: MessageEvent<{ folder: string }>) => {
	const clock = () => new Date();
	const records = Records.open(data.folder, { clock });
	self.onmessage = async ({ data: asked }: MessageEvent<ReadAsked>) => {
		try {
			const response = runReadOf(records, asked);
			const body = await response.arrayBuffer();
			const type = response.headers.get("content-type");
			say({ id: asked.id, status: response.status, type, body }, [body]);
		} catch (error) {
			say({
				id: asked.id,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};
	say({ ready: true });
	// P-2: the first run the page opens finds the project's calls read; a slice at a time
	void Cache.readAhead({ records }).catch(() => undefined);
};
