// What `doctor` says of capture for one server (capture-hook#D12, D29), read from the status lines the hooks leave in
// the capture folder (FORMAT.md): no database, no mapping of the server's pid to the hook's.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ServerCaptureState } from "@graph-bench/contracts";

export type CaptureState =
	/** `bypass`: a call the hook cannot capture was seen too (US7), said beside active. */
	| { kind: "active"; bypass?: string }
	| { kind: "loaded" }
	| { kind: "bypass"; reason: string }
	| { kind: "off" };

export function captureStateText(state: CaptureState): string {
	switch (state.kind) {
		case "active":
			return state.bypass
				? `capture active; bypass: ${state.bypass}`
				: "capture active";
		case "loaded":
			return "capture loaded, no model call yet";
		case "bypass":
			return `capture bypass: ${state.reason}`;
		case "off":
			return "capture off";
	}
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
		case "loaded":
		case "off":
			return { capture: state.kind, captureReason: null };
	}
}

/** What one process's file says: the lines doctor reads, the bodies it never parses. */
interface HookProcess {
	pid: number;
	cwd: string;
	exited: boolean;
	assistantsCalled: Set<string>;
	bypassReason?: string;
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

function hookProcessOf(pid: number, file: string): HookProcess | undefined {
	let cwd: string | undefined;
	const hook: HookProcess = {
		pid,
		cwd: "",
		exited: false,
		assistantsCalled: new Set(),
	};
	for (const text of readFileSync(file, "utf8").split("\n")) {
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
				break;
			case "bypass":
				hook.bypassReason =
					typeof line.reason === "string" ? line.reason : "unknown";
				break;
			case "exit":
				hook.exited = true;
				break;
		}
	}
	return cwd === undefined ? undefined : { ...hook, cwd };
}

/** Whether a process of this pid still runs: a hook that died without its `exit` line is not a server's. */
export function processIsAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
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
	const hooked = readdirSync(captureFolder)
		.flatMap((name) => {
			const pid = Number(name.match(/^(\d+)\.jsonl$/)?.[1]);
			if (!Number.isInteger(pid) || !isAlive(pid)) return [];
			return [hookProcessOf(pid, join(captureFolder, name))];
		})
		.filter(
			(hook): hook is HookProcess =>
				hook !== undefined &&
				!hook.exited &&
				sameFolder(hook.cwd, projectFolder),
		);
	const bypass = hooked.find(
		(hook) => hook.bypassReason !== undefined,
	)?.bypassReason;
	if (
		hooked.some((hook) =>
			assistantIds.some((id) => hook.assistantsCalled.has(id)),
		)
	)
		return { kind: "active", ...(bypass === undefined ? {} : { bypass }) };
	if (bypass !== undefined) return { kind: "bypass", reason: bypass };
	return hooked.length > 0 ? { kind: "loaded" } : { kind: "off" };
}
