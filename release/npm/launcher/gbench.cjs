#!/usr/bin/env node
// graph-bench's npm bin: finds this machine's @graph-bench/<os>-<cpu> package and runs its binary (npm-package#D9).
// Plain Node, no dependency, so `npx graph-bench` runs where Bun is not installed.
"use strict";
const { spawnSync } = require("node:child_process");
const targets = require("./targets.json");

function fail(message) {
	process.stderr.write(`${message}\n`);
	process.exit(1);
}

function binaryPath() {
	if (process.env.GBENCH_BINARY) return process.env.GBENCH_BINARY;
	const target = targets.find(
		(row) => row.os === process.platform && row.cpu === process.arch,
	);
	if (!target) {
		const supported = targets.map((row) => `${row.os}-${row.cpu}`).join(", ");
		fail(
			`graph-bench has no binary for ${process.platform}-${process.arch}; supported: ${supported}`,
		);
	}
	try {
		return require.resolve(`${target.pkg}/bin/${target.bin}`);
	} catch {
		// npx keeps what it installed: a copy made before npm showed this machine's package is missing it for good
		const npxCopy = /^.*[\\/]_npx[\\/][^\\/]+/.exec(__dirname)?.[0];
		if (npxCopy)
			fail(
				`graph-bench: ${target.pkg} is missing from npx's copy. Delete the folder ${npxCopy}, then the same line again.`,
			);
		fail(
			`graph-bench: ${target.pkg} is not installed (npm skipped optional dependencies?). Reinstall without --no-optional / --omit=optional.`,
		);
	}
}

function runBinary(binary) {
	return spawnSync(binary, process.argv.slice(2), {
		stdio: "inherit",
		windowsHide: true,
	});
}

const binary = binaryPath();
let run = runBinary(binary);
// A package packed on Windows carries no execute bit; give the binary its own once, as npm does for a bin.
if (run.error && run.error.code === "EACCES") {
	try {
		require("node:fs").chmodSync(binary, 0o755);
	} catch {
		fail(
			`graph-bench: ${binary} is not executable and cannot be fixed by this user; reinstall graph-bench, or chmod +x it`,
		);
	}
	run = runBinary(binary);
}
if (run.error) {
	const given = process.env.GBENCH_BINARY ? " (set by GBENCH_BINARY)" : "";
	fail(
		`graph-bench: cannot run ${binary}${given}: ${run.error.code ?? run.error.message}`,
	);
}
if (run.signal) process.kill(process.pid, run.signal);
process.exit(run.status ?? 1);
