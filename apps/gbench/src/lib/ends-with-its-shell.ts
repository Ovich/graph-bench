// This process ends when the shell that launched it is gone (T55): Claude Code's TaskStop on Windows kills only the tool's
// bash, leaving what bash started (env.exe → cmd → this process) running, so neither this process's job nor anything
// waiting on it would ever end. Its ancestors up to and including the launching shell (the nearest bash, sh, zsh, fish,
// PowerShell, consecutive ones together; with none, up to the first process that is no pass-through such as env.exe or
// `cmd /c`, the agent) are each held by a handle, never by a pid a later process could reuse, and polled.
import { dlopen, FFIType, ptr } from "bun:ffi";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const SHELLS = new Set([
	"bash",
	"sh",
	"dash",
	"zsh",
	"fish",
	"powershell",
	"pwsh",
]);
const PASS_THROUGHS = new Set([
	"env",
	"cmd",
	"conhost",
	"winpty",
	"winpty-agent",
]);
/** TH32CS_SNAPPROCESS. */
const ALL_PROCESSES = 0x2;
/** PROCESSENTRY32W's size on x64, its th32ProcessID, th32ParentProcessID and szExeFile offsets. */
const ENTRY_SIZE = 568;
const PID_AT = 8;
const PARENT_AT = 32;
const EXE_AT = 44;
/** SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION. */
const WAIT_AND_QUERY = 0x0010_0000 | 0x1000;
/** WaitForSingleObject's answer for a process that ended. */
const ENDED = 0;
const THIS_PROCESS = -1n;
const POLL_MS = 1_000;

interface Ancestor {
	pid: number;
	name: string;
	handle: bigint;
}

/** Each process by pid: its parent and its image's name, lowercase without `.exe`. */
function processTable(
	kernel: ReturnType<typeof openKernel>,
): Map<number, { parent: number; name: string }> {
	const table = new Map<number, { parent: number; name: string }>();
	const snapshot = kernel.CreateToolhelp32Snapshot(ALL_PROCESSES, 0);
	if (snapshot === -1n) return table;
	const entry = new Uint8Array(ENTRY_SIZE);
	const view = new DataView(entry.buffer);
	view.setUint32(0, ENTRY_SIZE, true);
	for (
		let more = kernel.Process32FirstW(snapshot, ptr(entry));
		more;
		more = kernel.Process32NextW(snapshot, ptr(entry))
	) {
		const exe = new TextDecoder("utf-16le").decode(entry.subarray(EXE_AT));
		table.set(view.getUint32(PID_AT, true), {
			parent: view.getUint32(PARENT_AT, true),
			name: exe
				.slice(0, exe.indexOf("\0"))
				.toLowerCase()
				.replace(/\.exe$/, ""),
		});
	}
	kernel.CloseHandle(snapshot);
	return table;
}

const openKernel = () =>
	dlopen("kernel32.dll", {
		CreateToolhelp32Snapshot: {
			args: [FFIType.u32, FFIType.u32],
			returns: FFIType.i64,
		},
		Process32FirstW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		Process32NextW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		OpenProcess: {
			args: [FFIType.u32, FFIType.i32, FFIType.u32],
			returns: FFIType.i64,
		},
		GetProcessTimes: {
			args: [FFIType.i64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
			returns: FFIType.i32,
		},
		WaitForSingleObject: {
			args: [FFIType.i64, FFIType.u32],
			returns: FFIType.u32,
		},
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
	}).symbols;

/**
 * The Windows pid of the MSYS2 or Cygwin parent of the first of these processes it knows, as its own `ps` says: Git Bash
 * starts a program through a process that ends at once (env.exe's Windows parent is gone), its shell known only there.
 */
function msysParentOf(pids: number[]): number {
	const ps = Bun.which("ps");
	if (
		!ps ||
		!["msys-2.0.dll", "cygwin1.dll"].some((runtime) =>
			existsSync(join(dirname(ps), runtime)),
		)
	)
		return 0;
	const rows = (
		spawnSync(ps, ["-a"], { encoding: "utf8", windowsHide: true }).stdout ?? ""
	)
		.split("\n")
		.flatMap((line) => {
			const [pid, parent, , winpid] = line
				.replace(/^\s*[A-Z]?\s+/, "")
				.split(/\s+/)
				.map(Number);
			return pid && winpid ? [{ pid, parent, winpid }] : [];
		});
	for (const pid of pids) {
		const msys = rows.find(({ winpid }) => winpid === pid);
		const parent = msys && rows.find(({ pid }) => pid === msys.parent);
		if (parent) return parent.winpid;
	}
	return 0;
}

/** Where the launching shell's chain stops: after the nearest shells, else at the first process that is no pass-through. */
function launcherChain(chain: Ancestor[]): number {
	const shell = chain.findIndex(({ name }) => SHELLS.has(name));
	if (shell === -1) {
		const agent = chain.findIndex(({ name }) => !PASS_THROUGHS.has(name));
		return agent === -1 ? chain.length : agent + 1;
	}
	let end = shell + 1;
	while (end < chain.length && SHELLS.has(chain[end]?.name ?? "")) end++;
	return end;
}

/**
 * Calls `gone` once with the first of this process's ancestors up to its launching shell that ends; on Windows, why it
 * cannot watch them, else null. Elsewhere a killed shell's process group ends with it.
 */
export function endsWithItsShell(
	gone: (ancestor: { pid: number; name: string }) => void,
): string | null {
	if (process.platform !== "win32") return null;
	try {
		const kernel = openKernel();
		const createdAt = (handle: bigint): bigint => {
			const times = new BigUint64Array(4);
			const at = ptr(times);
			kernel.GetProcessTimes(handle, at, at + 8, at + 16, at + 24);
			return times[0] ?? 0n;
		};
		const table = processTable(kernel);
		const chain: Ancestor[] = [];
		let child = process.pid;
		let childCreated = createdAt(THIS_PROCESS);
		for (;;) {
			const parent = table.has(table.get(child)?.parent ?? 0)
				? (table.get(child)?.parent ?? 0)
				: msysParentOf([
						child,
						...chain.map(({ pid }) => pid).reverse(),
						process.pid,
					]);
			const name = table.get(parent)?.name;
			const handle = name ? kernel.OpenProcess(WAIT_AND_QUERY, 0, parent) : 0n;
			if (!handle) break;
			const created = createdAt(handle);
			// a parent created after its child is a later process holding a dead parent's pid
			if (created > childCreated || chain.some((a) => a.pid === parent)) {
				kernel.CloseHandle(handle);
				break;
			}
			chain.push({ pid: parent, name: name ?? "", handle });
			[child, childCreated] = [parent, created];
		}
		const watched = chain.slice(0, launcherChain(chain));
		for (const { handle } of chain.slice(watched.length))
			kernel.CloseHandle(handle);
		if (watched.length === 0) return "no launching shell found";
		const poll = setInterval(() => {
			const ended = watched.find(
				({ handle }) => kernel.WaitForSingleObject(handle, 0) === ENDED,
			);
			if (!ended) return;
			clearInterval(poll);
			gone(ended);
		}, POLL_MS);
		poll.unref();
		return null;
	} catch (error) {
		return `its shell unwatched: ${(error as Error).message}`;
	}
}
