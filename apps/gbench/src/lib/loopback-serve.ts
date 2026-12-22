// A page served on both loopback addresses: a browser given `localhost` tries ::1 first, and on Windows a refusal there
// costs it about 2 s on every connection before it falls back to 127.0.0.1 (T19).
// Each route answers only its own methods, any other refused with 405 (T118, `withOtherMethodsRefused`).
import { withOtherMethodsRefused } from "./allowed-methods";

/** `Bun.serve` on 127.0.0.1, and on ::1 at the same port where the machine has it; `stop` stops both. */
export function serveLoopback<Path extends string>(
	options: Bun.Serve.Options<undefined, Path>,
): Bun.Server<undefined> {
	if ("routes" in options && options.routes)
		options = {
			...options,
			routes: withOtherMethodsRefused(options.routes),
		} as typeof options;
	const server = Bun.serve({
		...options,
		hostname: "127.0.0.1",
	} as typeof options);
	let ipv6: Bun.Server<undefined> | undefined;
	try {
		ipv6 = Bun.serve({
			...options,
			hostname: "::1",
			port: server.port,
		} as typeof options);
	} catch {
		// no IPv6 loopback, or its port held by another program: 127.0.0.1 alone, as before
	}
	const stopFirst = server.stop.bind(server);
	server.stop = (closeActive?: boolean) => {
		void ipv6?.stop(closeActive);
		return stopFirst(closeActive);
	};
	return server;
}
