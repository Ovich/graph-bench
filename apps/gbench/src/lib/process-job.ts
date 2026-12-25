// Every process this one starts from now ends with it, however it ends (T7c, T43: a killed wrapper left the app's server
// orphaned). On Windows this process joins a Job Object that kills on close, its handle held by this process alone and
// closed by the system when it ends: joined before the child is spawned, the child and all it starts are in it from
// creation, with no window before an assignment. The job allows no breakaway, so a child's own job (libuv's, which
// lets its children break away silently) stops their breakaway at this one. Elsewhere the child leads its own process
// group, and signals are passed to the group.
import { dlopen, FFIType, ptr } from "bun:ffi";

/** JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, and neither BREAKAWAY_OK nor SILENT_BREAKAWAY_OK. */
const KILL_ON_JOB_CLOSE = 0x2000;
/** JobObjectExtendedLimitInformation. */
const EXTENDED_LIMITS = 9;
/** JOBOBJECT_EXTENDED_LIMIT_INFORMATION's size on x64; its BasicLimitInformation.LimitFlags at 16. */
const LIMITS_SIZE = 144;
const LIMIT_FLAGS_AT = 16;
/** GetCurrentProcess()'s pseudo-handle. */
const THIS_PROCESS = -1;

/** The job this process holds open, so it is closed only when this process ends. */
let heldJob: unknown = null;

/**
 * Puts this process in a job that kills, when it ends, all it starts from now; on Windows, why it could not, else null.
 * Never call it before starting a process meant to outlive this one (the instance, the hub): it would end with it.
 */
export function startsEndWithThisProcess(): string | null {
	if (process.platform !== "win32" || heldJob) return null;
	try {
		const { symbols: kernel } = dlopen("kernel32.dll", {
			CreateJobObjectW: {
				args: [FFIType.ptr, FFIType.ptr],
				returns: FFIType.ptr,
			},
			SetInformationJobObject: {
				args: [FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32],
				returns: FFIType.i32,
			},
			AssignProcessToJobObject: {
				args: [FFIType.ptr, FFIType.i64],
				returns: FFIType.i32,
			},
			GetLastError: { args: [], returns: FFIType.u32 },
		});
		const job = kernel.CreateJobObjectW(null, null);
		if (!job) return `CreateJobObject failed (error ${kernel.GetLastError()})`;
		const limits = new Uint8Array(LIMITS_SIZE);
		new DataView(limits.buffer).setUint32(
			LIMIT_FLAGS_AT,
			KILL_ON_JOB_CLOSE,
			true,
		);
		if (
			!kernel.SetInformationJobObject(
				job,
				EXTENDED_LIMITS,
				ptr(limits),
				LIMITS_SIZE,
			)
		)
			return `SetInformationJobObject failed (error ${kernel.GetLastError()})`;
		if (!kernel.AssignProcessToJobObject(job, BigInt(THIS_PROCESS)))
			return `AssignProcessToJobObject failed (error ${kernel.GetLastError()})`;
		heldJob = job;
		return null;
	} catch (error) {
		return `no Job Object here: ${(error as Error).message}`;
	}
}
