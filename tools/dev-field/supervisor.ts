// The dev supervisor's process handling (dev tooling, never shipped): starts services as its own children and stops
// only those, each by its PID and its process tree, never by a name or a pattern.
import { spawnSync } from "node:child_process";
import { type FSWatcher, watch } from "node:fs";

export interface Service {
	name: string;
	cmd: string[];
	cwd?: string;
	env?: Record<string, string>;
	/** Restart on a change under these folders (a restart of this service alone). */
	restartOn?: string[];
	/** Restart when it exits by itself. */
	keepAlive?: boolean;
	proc?: ReturnType<typeof Bun.spawn>;
	/** Runs after each start with the new PID. */
	onStart?: (pid: number) => void;
}

/**
 * `pid` and what it started stopped. On POSIX a detached process leads its own group, its children (a command under
 * `sh -c`) in it: the group is signalled; a process that leads none is signalled alone.
 */
export function killTree(pid: number): void {
	if (process.platform === "win32") {
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
			windowsHide: true,
			stdio: "ignore",
		});
		return;
	}
	for (const target of [-pid, pid]) {
		try {
			process.kill(target, "SIGTERM");
			return;
		} catch {
			// no such group: the process alone; neither: already gone
		}
	}
}

export function createSupervisor() {
	const services: Service[] = [];
	const watchers: FSWatcher[] = [];
	let stopping = false;

	const start = (service: Service) => {
		const proc = Bun.spawn(service.cmd, {
			cwd: service.cwd,
			env: { ...process.env, ...service.env },
			stdio: ["ignore", "inherit", "inherit"],
			windowsHide: true,
		});
		service.proc = proc;
		service.onStart?.(proc.pid);
		void proc.exited.then(() => {
			if (stopping || service.proc !== proc) return;
			if (service.keepAlive) {
				console.log(`dev-field: ${service.name} exited, restarting`);
				setTimeout(() => !stopping && start(service), 1_000);
			}
		});
	};
	const stopOne = async (service: Service) => {
		const proc = service.proc;
		service.proc = undefined;
		if (!proc) return;
		killTree(proc.pid);
		await proc.exited;
	};
	const restart = async (service: Service) => {
		console.log(`dev-field: ${service.name} source changed, restarting`);
		await stopOne(service);
		if (!stopping) start(service);
	};

	return {
		add(service: Service) {
			services.push(service);
			start(service);
			let timer: ReturnType<typeof setTimeout> | undefined;
			for (const folder of service.restartOn ?? [])
				watchers.push(
					watch(folder, { recursive: true }, (_, file) => {
						const name = String(file ?? "");
						if (/\.test\.ts$|[\\/]page[\\/]|node_modules/.test(name)) return;
						clearTimeout(timer);
						timer = setTimeout(() => void restart(service), 300);
					}),
				);
		},
		async stopAll() {
			stopping = true;
			for (const watcher of watchers) watcher.close();
			await Promise.all(services.map(stopOne));
		},
	};
}

/** Waits for a URL to answer, bounded; throws a clear error when it does not. */
export async function waitForUrl(url: string, limitMs: number): Promise<void> {
	const until = Date.now() + limitMs;
	while (Date.now() < until) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
			if (response.status < 500) return;
		} catch {
			// not up yet
		}
		await Bun.sleep(250);
	}
	throw new Error(`${url} did not answer within ${limitMs / 1000} s`);
}

/** Opens the URL in the default browser, with no console window. */
export function openInBrowser(url: string): void {
	const command =
		process.platform === "win32"
			? ["rundll32", "url.dll,FileProtocolHandler", url]
			: process.platform === "darwin"
				? ["open", url]
				: ["xdg-open", url];
	Bun.spawn(command, {
		stdio: ["ignore", "ignore", "ignore"],
		windowsHide: true,
	});
}
