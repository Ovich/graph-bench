// A bench served as the instance serves it, in this process: the machinery's server, the page's thread before it, and what
// the instance alone knows kept for the thread (`now-watch.ts`).
import { join } from "node:path";
import { PageThread } from "../page";
import { Checkouts } from "./checkouts";
import {
	type MachineryServerOptions,
	serveMachinery,
} from "./machinery-server";
import { startNowWatch } from "./now-watch";

/** `options` as `serveMachinery` takes them, their `pagePort` the address served. */
export async function serveBench(
	options: MachineryServerOptions,
	/** How often the bench is looked at, when not as the instance does. */
	everyMs?: { held: number; bench: number },
) {
	const startedAt = options.startedAt ?? new Date().toISOString();
	const checkouts =
		options.checkouts ??
		new Checkouts(options.verbContext, () => ({
			stop: () => undefined,
			startAttached: Promise.resolve(),
		}));
	const { records } = options.verbContext;
	const machinery = serveMachinery({ ...options, startedAt, checkouts });
	let open = 0;
	records.now.clear();
	const watch = startNowWatch(checkouts, () => open, everyMs);
	const page = await PageThread.start({
		port: options.pagePort,
		recordsPath: join(records.project.recordsFolder, "records.sqlite"),
		folder: options.folder,
		machinery: `http://127.0.0.1:${machinery.port}`,
		startedAt,
		onPages: (now) => {
			if (now > open) watch.pageOpened();
			open = now;
		},
		onFault: ({ where, what }) => console.error(where, what),
		onGaveUp: (why) => console.error(why),
	});
	return {
		/** Where the machinery answers the page's addresses itself. */
		machinery: `http://127.0.0.1:${machinery.port}`,
		pagesOpen: () => open,
		stop: async () => {
			watch.stop();
			machinery.stop(true);
			await page.stop();
		},
	};
}
