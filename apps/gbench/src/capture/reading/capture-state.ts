// What `doctor` says of capture for one server (capture-hook#D12, D29), read from the status lines the hooks leave in
// the capture folder (FORMAT.md): no database, no mapping of the server's pid to the hook's.
import {
	closeSync,
	existsSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	captureWordsOf,
	OLDER_HOOK_WORDS,
	type ServerCaptureState,
} from "@graph-bench/contracts";
import { CallReading } from "../../calls/reading";
import { processIsAlive } from "../../lib/process-alive";
import { hookBuildWords, isAnotherBuildsHook } from "./hook-build";

export type CaptureState =
	/** `bypass`: a call the hook cannot capture was seen too (US7), said beside active. */
	(
		| { kind: "active"; bypass?: string }
		/** The hook is on for this server and no graph call of its graphs is recorded yet (a file starts at the first). */
		| { kind: "loaded" }
		| { kind: "bypass"; reason: string }
		| { kind: "off" }
		/** V3-2c: capture set, and the server's process left no load mark of a hook that marks at load (Node's). */
		| { kind: "not-loaded" }
		/** V3-2c: capture set, no graph call yet, and whether the server loaded the hook can't be told: `reason` why. */
		| { kind: "cant-tell"; reason: string }
	) & {
		/** Why the hook keeps no invocation of a served graph (store-capture §5): `no hook.json in <folder>`. */
		storeIdle?: string;
		/** The folder a hook started in this checkout writes to, when it is not the project's (T15b: one for all its checkouts). */
		elsewhere?: { captureDir: string; ownDir: string };
		/** V3-9: every process the state stands on runs another build's hook (`hook` null: a 0.2.x one, no store capture);
		 * `restart` the server's line that loads this build's, when its address is known. */
		olderHook?: { hook: string | null; restart?: string };
	};

/** V3-2c, V3-9: a server on another build's hook, with the one line that restarts it on this build's when known. */
export const olderHookWords = (restart?: string): string =>
	`${OLDER_HOOK_WORDS}: restart the server${restart ? `: ${restart}` : ""}`;

/** V3-9: a state whose hook captures the store: loaded or active on a hook that has store capture (not a 0.2.x one). */
export const capturesTheStore = (state: CaptureState | undefined): boolean =>
	(state?.kind === "loaded" || state?.kind === "active") &&
	state.olderHook?.hook !== null;

export function captureStateText(state: CaptureState): string {
	return [
		kindText(state),
		...(state.olderHook ? [olderHookWords(state.olderHook.restart)] : []),
		...(state.storeIdle ? [`store capture idle: ${state.storeIdle}`] : []),
		...(state.elsewhere
			? [
					`GBENCH_CAPTURE_DIR is ${state.elsewhere.captureDir}, not the project's ${state.elsewhere.ownDir}: start the server with GBENCH_CAPTURE_DIR=${state.elsewhere.ownDir}`,
				]
			: []),
	].join("; ");
}

/**
 * A served server's capture line with the build of the hook its process loaded (T116d): bare `gbench`'s, the page's
 * and doctor's one wording (V3-4); `hook` none when its process can't be seen or loaded none.
 */
export const serverCaptureText = (
	state: CaptureState,
	hook: string | null | undefined,
): string =>
	`${captureStateText(state)}${hook ? ` · ${hookBuildWords(hook)}` : ""}`;

function kindText(state: CaptureState): string {
	const { capture, captureReason } = captureFieldsOf(state);
	return captureWordsOf(capture, captureReason);
}

/** A state as the page's server list carries it (field-017#D8): the kind, and the bypass reason when there is one. */
export function captureFieldsOf(state: CaptureState): {
	capture: ServerCaptureState;
	captureReason: string | null;
} {
	switch (state.kind) {
		case "active":
			return { capture: "active", captureReason: state.bypass ?? null };
		case "bypass":
			return { capture: "bypass", captureReason: state.reason };
		case "cant-tell":
			return { capture: "cant-tell", captureReason: state.reason };
		case "loaded":
		case "off":
		case "not-loaded":
			return { capture: state.kind, captureReason: null };
	}
}

/** What one process's file says: the lines doctor reads, the bodies it never parses. */
interface HookProcess {
	pid: number;
	cwd: string;
	exited: boolean;
	assistantsCalled: Set<string>;
	/** A Node hook's name from its load line (null: a 0.2.x hook naming none); undefined for a Python one. */
	hook?: string | null;
	bypassReason?: string;
	storeIdle?: string;
}

const sameFolder = (left: string, right: string): boolean => {
	const normal = (folder: string) =>
		resolve(folder).replaceAll("\\", "/").replace(/\/$/, "").toLowerCase();
	return normal(left) === normal(right);
};

/** The status and call-start lines, in either hook's JSON spacing (Python writes a space after the colon). */
const LINE_THAT_MATTERS = /"type":\s*"(status|start)"/;

/** A line of FORMAT.md, parsed only when it can matter here: the bodies' lines are skipped unparsed. */
function lineOf(text: string): Record<string, unknown> | undefined {
	if (!LINE_THAT_MATTERS.test(text)) return undefined;
	try {
		return JSON.parse(text) as Record<string, unknown>;
	} catch {
		// a last line cut short by a process that died
		return undefined;
	}
}

/** A hook's process from its files, its days in order: its last word wins. */
function hookProcessOf(pid: number, files: string[]): HookProcess | undefined {
	let cwd: string | undefined;
	const hook: HookProcess = {
		pid,
		cwd: "",
		exited: false,
		assistantsCalled: new Set(),
	};
	const texts = files.flatMap((file) => readFileSync(file, "utf8").split("\n"));
	for (const text of texts) {
		const line = lineOf(text);
		if (!line) continue;
		if (line.type === "start" && typeof line.assistant_id === "string")
			hook.assistantsCalled.add(line.assistant_id);
		if (line.type !== "status") continue;
		switch (line.phase) {
			case "load":
				// a load that installed nothing (`inactive`) is no hook in this process
				if (typeof line.inactive === "string") return undefined;
				cwd = typeof line.cwd === "string" ? line.cwd : undefined;
				if (String(line.runtime).startsWith("node "))
					hook.hook = typeof line.hook === "string" ? line.hook : null;
				break;
			case "bypass":
				hook.bypassReason =
					typeof line.reason === "string" ? line.reason : "unknown";
				break;
			case "store_idle":
				hook.storeIdle =
					typeof line.reason === "string" ? line.reason : "unknown";
				break;
			case "store_ready":
				hook.storeIdle = undefined;
				break;
			case "exit":
				hook.exited = true;
				break;
		}
	}
	return cwd === undefined ? undefined : { ...hook, cwd };
}

/**
 * The capture state of the server whose project is `projectFolder` and whose graphs run as `assistantIds`: from the
 * hook processes still alive that started in that folder (D29).
 */
export function captureStateOf(
	captureFolder: string,
	projectFolder: string,
	assistantIds: string[],
	isAlive: (pid: number) => boolean = processIsAlive,
): CaptureState {
	if (!existsSync(captureFolder)) return { kind: "off" };
	const hooked = [...CallReading.captured.filesByPid(captureFolder)]
		.flatMap(([pid, files]) =>
			isAlive(pid) ? [hookProcessOf(pid, files)] : [],
		)
		.filter(
			(hook): hook is HookProcess =>
				hook !== undefined &&
				!hook.exited &&
				sameFolder(hook.cwd, projectFolder),
		);
	const bypass = hooked.find(
		(hook) => hook.bypassReason !== undefined,
	)?.bypassReason;
	const storeIdle = hooked.find((hook) => hook.storeIdle)?.storeIdle;
	// the hook's last word, judged by the file: a hook.json written since is read at its next invocation
	const isBack =
		storeIdle?.startsWith("no hook.json") &&
		existsSync(join(captureFolder, "hook.json"));
	const told = storeIdle && !isBack ? { storeIdle } : {};
	const callers = hooked.filter((hook) =>
		assistantIds.some((id) => hook.assistantsCalled.has(id)),
	);
	if (callers.length > 0)
		return {
			kind: "active",
			...(bypass === undefined ? {} : { bypass }),
			...told,
			...olderHookOf(callers),
		};
	if (bypass !== undefined)
		return { kind: "bypass", reason: bypass, ...told, ...olderHookOf(hooked) };
	return hooked.length > 0
		? { kind: "loaded", ...told, ...olderHookOf(hooked) }
		: { kind: "off" };
}

/** V3-9: the processes a state stands on, when every one runs another build's hook: a 0.2.x one said first. */
function olderHookOf(
	processes: HookProcess[],
): Pick<CaptureState, "olderHook"> {
	if (!processes.every((process) => isAnotherBuildsHook(process.hook)))
		return {};
	const hook = processes.some((process) => process.hook === null)
		? null
		: (processes[0]?.hook as string);
	return { olderHook: { hook } };
}

/** Enough of a hook's file to hold its first line, the load status (the status lines go first, FORMAT.md). */
const HEAD_BYTES = 16_384;

function headOf(file: string): string {
	try {
		const descriptor = openSync(file, "r");
		try {
			const bytes = Buffer.alloc(HEAD_BYTES);
			return bytes.toString("utf8", 0, readSync(descriptor, bytes));
		} finally {
			closeSync(descriptor);
		}
	} catch {
		return "";
	}
}

/** When a hook's file began: its first line's time, epoch ms. */
export function firstLineAtOf(file: string): number | undefined {
	try {
		const { t } = JSON.parse(headOf(file).split("\n")[0] ?? "") as {
			t?: unknown;
		};
		return typeof t === "number" ? t : undefined;
	} catch {
		return undefined;
	}
}

/**
 * When the file's last `load` line was written: a process given a pid the system had already given appends to that
 * pid's day file from its own load line on (S1-1). The whole file is read: asked only of a pid the first line disowns.
 */
export function lastLoadAtOf(file: string): number | undefined {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return undefined;
	}
	const at = text.lastIndexOf('"phase":"load"');
	if (at < 0) return undefined;
	const line = lineOf(
		text.slice(text.lastIndexOf("\n", at) + 1, text.indexOf("\n", at)),
	);
	return typeof line?.t === "number" ? line.t : undefined;
}

/** What a Node process's hook said it is: its copy's version (null for one older than the field) and why store capture is off. */
export interface HookLoaded {
	hook: string | null;
	storeOff?: string;
}

/** The hook a Node process loaded, from its status lines (they go first); undefined when it is no Node hook's file. */
export function hookLoadedIn(file: string): HookLoaded | undefined {
	let loaded: HookLoaded | undefined;
	for (const text of headOf(file).split("\n")) {
		const line = lineOf(text);
		if (line?.type !== "status") continue;
		if (line.phase === "load" && String(line.runtime).startsWith("node "))
			loaded = { hook: typeof line.hook === "string" ? line.hook : null };
		if (line.phase === "store_inactive" && loaded)
			loaded.storeOff = String(line.reason);
	}
	return loaded;
}

function loadCwdOf(file: string): string | undefined {
	for (const text of headOf(file).split("\n")) {
		const line = lineOf(text);
		if (line?.type === "status" && line.phase === "load")
			return typeof line.cwd === "string" && typeof line.inactive !== "string"
				? line.cwd
				: undefined;
	}
	return undefined;
}

/**
 * A live hook started in `projectFolder` that writes into another folder than the project's (its GBENCH_CAPTURE_DIR
 * names a checkout's own, as builds before T15b had it): the folder it writes to; none when every hook writes there.
 */
export function captureDirElsewhereOf(
	captureFolder: string,
	projectFolder: string,
	isAlive: (pid: number) => boolean = processIsAlive,
): CaptureState["elsewhere"] {
	const projects = dirname(dirname(captureFolder));
	let others: string[];
	try {
		others = readdirSync(projects)
			.map((name) => join(projects, name, "capture"))
			.filter((folder) => !sameFolder(folder, captureFolder));
	} catch {
		return undefined;
	}
	for (const folder of others) {
		for (const [pid, files] of CallReading.captured.filesByPid(folder)) {
			if (!isAlive(pid)) continue;
			// each day's file starts with the process's load line
			const cwd = loadCwdOf(files.at(-1) as string);
			if (cwd !== undefined && sameFolder(cwd, projectFolder))
				return { captureDir: folder, ownDir: captureFolder };
		}
	}
	return undefined;
}
