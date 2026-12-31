// A bench served as the instance serves it, in this process: the machinery's server, and the page's thread before it.
import { join } from "node:path";
import { PageThread } from "../page";
import {
	type MachineryServerOptions,
	serveMachinery,
} from "./machinery-server";

/** `options` as `serveMachinery` takes them, their `pagePort` the address served. */
export async function serveBench(
	options: MachineryServerOptions,
): Promise<{ stop(): Promise<void> }> {
	const machinery = serveMachinery(options);
	const page = await PageThread.start({
		port: options.pagePort,
		recordsPath: join(
			options.verbContext.records.project.recordsFolder,
			"records.sqlite",
		),
		folder: options.folder,
		machinery: `http://127.0.0.1:${machinery.port}`,
		startedAt: new Date().toISOString(),
		onPages: () => undefined,
		onFault: ({ where, what }) => console.error(where, what),
		onGaveUp: (why) => console.error(why),
	});
	return {
		stop: async () => {
			machinery.stop(true);
			await page.stop();
		},
	};
}
