# The pids of the processes whose environment holds the text given, one a line; itself left out (tools/run-mark.mjs).
# Windows lists no process's environment, so each one's is read from its own memory (64-bit PEB: the process parameters
# at 0x20, there the environment at 0x80 and its size at 0x3F0). A process of another user is not opened, and passed over.
param([Parameter(Mandatory)][string]$Mark)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class RunMark {
	const uint QUERY = 0x400, READ = 0x10;
	[DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
	[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
	[DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr process, IntPtr at, byte[] into, IntPtr size, out IntPtr read);
	[DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int what, IntPtr[] into, int size, out int length);
	static byte[] Read(IntPtr process, long at, long size) {
		var bytes = new byte[size];
		IntPtr read;
		return ReadProcessMemory(process, new IntPtr(at), bytes, new IntPtr(size), out read) ? bytes : null;
	}
	public static bool Holds(int pid, string text) {
		var process = OpenProcess(QUERY | READ, false, pid);
		if (process == IntPtr.Zero) return false;
		try {
			var basic = new IntPtr[6];
			int length;
			if (NtQueryInformationProcess(process, 0, basic, IntPtr.Size * 6, out length) != 0 || basic[1] == IntPtr.Zero) return false;
			var parameters = Read(process, basic[1].ToInt64() + 0x20, 8);
			if (parameters == null) return false;
			long at = BitConverter.ToInt64(parameters, 0);
			var place = Read(process, at + 0x80, 8);
			var size = Read(process, at + 0x3F0, 8);
			if (place == null || size == null) return false;
			long bytes = BitConverter.ToInt64(size, 0);
			if (bytes <= 0 || bytes > 1 << 24) return false;
			var environment = Read(process, BitConverter.ToInt64(place, 0), bytes);
			return environment != null && Encoding.Unicode.GetString(environment).Contains(text);
		} finally {
			CloseHandle(process);
		}
	}
}
'@
foreach ($process in [Diagnostics.Process]::GetProcesses()) {
	if ($process.Id -ne $PID -and [RunMark]::Holds($process.Id, $Mark)) { $process.Id }
}
