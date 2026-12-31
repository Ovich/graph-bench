// An instance served for the test beside it, its page's thread ended or kept busy on a line of its input: `end`, `block <ms>`.
import { join } from "node:path";
import { serveInstance } from ".";

const threads: Worker[] = [];
const BunWorker = globalThis.Worker;
globalThis.Worker = class extends BunWorker {
	constructor(...[url]: ConstructorParameters<typeof Worker>) {
		super(url, { preload: [join(import.meta.dir, "busy-thread.fixture.ts")] });
		threads.push(this);
	}
} as typeof Worker;
const folder = process.argv[2] as string;
await serveInstance(folder, folder);
for await (const line of console) {
	const [act, ms] = line.split(" ");
	if (act === "end") threads.at(-1)?.terminate();
	else new BroadcastChannel("busy").postMessage(Number(ms));
	console.log("told");
}
