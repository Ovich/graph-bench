// The folder's port (grounding#D19): stable across restarts; the next free one when something else holds it.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { INSTANCE_PORT_COUNT, INSTANCE_PORT_FIRST } from "./consts";

/** In a home other than `~/.graph-bench` the home counts too: one address never opens two homes' pages in turn. */
export function hashedPort(
	canonical: string,
	benchHome: string,
	userHome = homedir(),
): number {
	const home = resolve(benchHome);
	const named =
		home === resolve(join(userHome, ".graph-bench"))
			? canonical
			: `${home}\n${canonical}`;
	const offset =
		Number.parseInt(folderHash(named).slice(0, 8), 16) % INSTANCE_PORT_COUNT;
	return INSTANCE_PORT_FIRST + offset;
}

export function portIsFree(port: number): boolean {
	try {
		const probe = Bun.listen({
			hostname: "127.0.0.1",
			port,
			socket: { data() {} },
		});
		probe.stop(true);
		return true;
	} catch {
		return false;
	}
}

/** The preferred port when free, else the next free one in the range, wrapping. */
export function freePortFrom(preferred: number): number {
	for (let step = 0; step < INSTANCE_PORT_COUNT; step++) {
		const port =
			INSTANCE_PORT_FIRST +
			((preferred - INSTANCE_PORT_FIRST + step) % INSTANCE_PORT_COUNT);
		if (portIsFree(port)) return port;
	}
	throw new Error(
		`no free port in ${INSTANCE_PORT_FIRST}-${INSTANCE_PORT_FIRST + INSTANCE_PORT_COUNT - 1}`,
	);
}
