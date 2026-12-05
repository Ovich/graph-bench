// The five npm targets (npm-package#D11), read from the one table the launcher also requires.
import targetRows from "./launcher/targets.json" with { type: "json" };

export type Target = {
	pkg: string;
	os: "win32" | "darwin" | "linux";
	cpu: "x64" | "arm64";
	bun: string;
	bin: "gbench" | "gbench.exe";
};

export const TARGETS: readonly Target[] = targetRows as Target[];

/** The row for Node's `process.platform` and `process.arch`, if graph-bench ships one. */
export function targetFor(platform: string, arch: string): Target | undefined {
	return TARGETS.find(
		(target) => target.os === platform && target.cpu === arch,
	);
}

/** A target's folder and short name under `dist/npm/`: `<os>-<cpu>`. */
export function targetName(target: Target): string {
	return `${target.os}-${target.cpu}`;
}
