// A child's whole tree ends with this process, however it ends (T7c: a killed wrapper left the app's server orphaned):
// on Windows a Job Object that kills on close, its handle held by this process alone, closed by the system when this
// process ends. Elsewhere the child leads its own process group, and signals are passed to the group.
import { dlopen, FFIType, ptr } from "bun:ffi";

/** JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE. */
const KILL_ON_JOB_CLOSE = 0x2000;
/** JobObjectExtendedLimitInformation. */
const EXTENDED_LIMITS = 9;
/** JOBOBJECT_EXTENDED_LIMIT_INFORMATION's size on x64; its BasicLimitInformation.LimitFlags at 16. */
const LIMITS_SIZE = 144;
const LIMIT_FLAGS_AT = 16;
/** PROCESS_SET_QUOTA | PROCESS_TERMINATE: what assigning a process to a job needs. */
const ASSIGN_ACCESS = 0x0100 | 0x0001;

/** The jobs this process holds open, so none is closed before it ends. */
const jobs: unknown[] = [];

/** Puts the process `pid` (and all it starts from now) in a job that ends with this process; whether it is. */
export function endsWithThisProcess(pid: number): boolean {
	if (process.platform !== "win32") return false;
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
			OpenProcess: {
				args: [FFIType.u32, FFIType.i32, FFIType.u32],
				returns: FFIType.ptr,
			},
			AssignProcessToJobObject: {
				args: [FFIType.ptr, FFIType.ptr],
				returns: FFIType.i32,
			},
		});
		const job = kernel.CreateJobObjectW(null, null);
		const limits = new Uint8Array(LIMITS_SIZE);
		new DataView(limits.buffer).setUint32(
			LIMIT_FLAGS_AT,
			KILL_ON_JOB_CLOSE,
			true,
		);
		const child = kernel.OpenProcess(ASSIGN_ACCESS, 0, pid);
		if (!job || !child) return false;
		jobs.push(job);
		return (
			kernel.SetInformationJobObject(
				job,
				EXTENDED_LIMITS,
				ptr(limits),
				LIMITS_SIZE,
			) !== 0 && kernel.AssignProcessToJobObject(job, child) !== 0
		);
	} catch {
		// no job: the child still runs, its tree outliving a killed parent as before
		return false;
	}
}
