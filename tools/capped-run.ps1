# Windows side of tools/capped-run.mjs, which starts it with the command as a JSON array in CAPPED_RUN_ARGV (PowerShell's
# own parameter binding would take the command's flags, `-e` and the like, as its own): runs the command and every process it starts in one Job Object, capped on the
# memory the whole tree commits (JOB_OBJECT_LIMIT_JOB_MEMORY), so uv/python servers, bun and Chromium count, not only
# node. The command starts suspended and enters the job before it runs, so no child escapes. At the cap the whole job is
# terminated and the run says `killed at the <n> MB cap: <command>`. At the end it prints the tree's peak, then any
# process the command left running (by PID and command line), which it then stops with the job. -MemoryMB 0: no cap,
# peak measured only. Exit code: the command's, 137 when killed at the cap.
param([int]$MemoryMB = 0)
[string[]]$Command = ConvertFrom-Json $env:CAPPED_RUN_ARGV
$ErrorActionPreference = 'Stop'

# the person's key in this machine's environment never reaches the command (tools/real-key.mjs's rule, T142): the job's
# processes inherit this one's environment. Started from capped-run.mjs, which removed both already, this finds none: it
# is for this script run directly only
if ($env:GBENCH_ALLOW_REAL_KEY -ne '1') {
	$realKeys = @('GBENCH_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY') | Where-Object { Test-Path "Env:$_" }
	if ($realKeys) {
		foreach ($name in $realKeys) { Remove-Item "Env:$name" }
		[Console]::Error.WriteLine('real key in the environment: removed for this run')
	}
}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class CappedJob {
	[StructLayout(LayoutKind.Sequential)] struct BasicLimit {
		public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
		public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
		public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
	}
	[StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong a, b, c, d, e, f; }
	[StructLayout(LayoutKind.Sequential)] struct ExtendedLimit {
		public BasicLimit Basic; public IoCounters Io;
		public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
	}
	[StructLayout(LayoutKind.Sequential)] struct CompletionPortLink { public IntPtr Key, Port; }
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct StartupInfo {
		public int cb; public string lpReserved, lpDesktop, lpTitle;
		public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
		public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
	}
	[StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr hProcess, hThread; public int pid, tid; }

	[DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr a, string name);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref ExtendedLimit info, int len);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref CompletionPortLink info, int len);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, ref ExtendedLimit info, int len, IntPtr ret);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, int len, IntPtr ret);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
	[DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateIoCompletionPort(IntPtr file, IntPtr port, IntPtr key, uint threads);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool GetQueuedCompletionStatus(IntPtr port, out uint msg, out IntPtr key, out IntPtr ov, uint ms);
	[DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcess(string app, System.Text.StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref StartupInfo si, out ProcessInfo pi);
	[DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr t);
	[DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
	[DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
	[DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);

	const uint KillOnJobClose = 0x2000, JobMemory = 0x200, CreateSuspended = 0x4, StartfUseStdHandles = 0x100;
	const uint MsgJobMemoryLimit = 10;

	public static bool KilledAtCap;
	public static ulong PeakBytes;
	static IntPtr job;

	public static int Run(string commandLine, long capBytes) {
		job = CreateJobObject(IntPtr.Zero, null);
		var limit = new ExtendedLimit();
		limit.Basic.LimitFlags = KillOnJobClose | (capBytes > 0 ? JobMemory : 0);
		limit.JobMemoryLimit = new UIntPtr((ulong)Math.Max(capBytes, 0));
		if (!SetInformationJobObject(job, 9, ref limit, Marshal.SizeOf(limit))) throw new Exception("job limit: " + Marshal.GetLastWin32Error());
		var port = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, IntPtr.Zero, 1);
		var link = new CompletionPortLink { Key = job, Port = port };
		if (!SetInformationJobObject(job, 7, ref link, Marshal.SizeOf(link))) throw new Exception("job port: " + Marshal.GetLastWin32Error());

		var si = new StartupInfo();
		si.cb = Marshal.SizeOf(si);
		si.dwFlags = (int)StartfUseStdHandles;
		si.hStdInput = GetStdHandle(-10); si.hStdOutput = GetStdHandle(-11); si.hStdError = GetStdHandle(-12);
		ProcessInfo pi;
		if (!CreateProcess(null, new System.Text.StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero, true, CreateSuspended, IntPtr.Zero, null, ref si, out pi))
			throw new Exception("cannot start: " + commandLine + " (error " + Marshal.GetLastWin32Error() + ")");
		if (!AssignProcessToJobObject(job, pi.hProcess)) throw new Exception("job assign: " + Marshal.GetLastWin32Error());
		ResumeThread(pi.hThread);

		while (WaitForSingleObject(pi.hProcess, 0) != 0) {
			uint msg; IntPtr key, ov;
			if (GetQueuedCompletionStatus(port, out msg, out key, out ov, 200) && msg == MsgJobMemoryLimit) {
				KilledAtCap = true;
				TerminateJobObject(job, 137);
			}
		}
		uint code; GetExitCodeProcess(pi.hProcess, out code);
		var after = new ExtendedLimit();
		QueryInformationJobObject(job, 9, ref after, Marshal.SizeOf(after), IntPtr.Zero);
		PeakBytes = after.PeakJobMemoryUsed.ToUInt64();
		return KilledAtCap ? 137 : (int)code;
	}

	public static List<int> ProcessesInJob() {
		const int slots = 4096;
		var buf = Marshal.AllocHGlobal(8 + slots * IntPtr.Size);
		try {
			if (!QueryInformationJobObject(job, 3, buf, 8 + slots * IntPtr.Size, IntPtr.Zero)) return new List<int>();
			int count = Marshal.ReadInt32(buf, 4);
			var pids = new List<int>();
			for (int i = 0; i < count; i++) pids.Add((int)Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64());
			return pids;
		} finally { Marshal.FreeHGlobal(buf); }
	}

	public static void StopLeftRunning() { TerminateJobObject(job, 1); }
}
'@

function Join-CommandLine([string[]]$parts) {
	($parts | ForEach-Object {
		if ($_ -notmatch '[\s"]' -and $_ -ne '') { $_ }
		else { '"' + ($_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }
	}) -join ' '
}

$program = $Command[0]
$resolved = Get-Command $program -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($resolved) { $program = $resolved.Source }
$line = Join-CommandLine (@($program) + @($Command | Select-Object -Skip 1))
if ($program -match '\.(cmd|bat)$') { $line = 'cmd.exe /d /s /c "' + $line + '"' }

$capBytes = [long]$MemoryMB * 1MB
$code = [CappedJob]::Run($line, $capBytes)
$peakMB = [math]::Round([CappedJob]::PeakBytes / 1MB)
$shown = $Command -join ' '
$capNote = if ($MemoryMB -gt 0) { "cap $MemoryMB MB" } else { 'no cap' }
[Console]::Error.WriteLine("capped-run: peak $peakMB MB committed by the tree ($capNote): $shown")
if ([CappedJob]::KilledAtCap) { [Console]::Error.WriteLine("killed at the $MemoryMB MB cap: $shown") }
# a 1 s grace, so the stops the command sent as it ended have landed; one already gone is not listed
Start-Sleep -Seconds 1
$left = @(foreach ($leftPid in [CappedJob]::ProcessesInJob()) {
	$found = Get-CimInstance Win32_Process -Filter "ProcessId=$leftPid" -ErrorAction SilentlyContinue
	if ($found) { "  $leftPid $($found.CommandLine)" }
})
if ($left.Count -gt 0) {
	[Console]::Error.WriteLine("capped-run: $($left.Count) process(es) left running by the command, now stopped:")
	foreach ($leftLine in $left) { [Console]::Error.WriteLine($leftLine) }
}
[CappedJob]::StopLeftRunning()
exit $code
