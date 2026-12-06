// The SHA-256 of each platform binary, for the release notes (capture-hook#D15, #D28): written by `pack:npm` beside the
// tarballs, read by the release workflow, checked by anyone with `sha256sum` against the binary npm installed.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export interface BinaryChecksum {
	/** `win32-x64`, `linux-arm64`, … */
	platform: string;
	/** The npm package that carries it. */
	pkg: string;
	/** The file inside the package's `bin/`. */
	file: string;
	sha256: string;
}

export const sha256Of = (path: string): string =>
	createHash("sha256").update(readFileSync(path)).digest("hex");

/** The `sha256sum` format, one line per binary: `<hash>  <package>/bin/<file>`. */
export function checksumLines(checksums: BinaryChecksum[]): string {
	return `${checksums
		.map((row) => `${row.sha256}  ${row.pkg}/bin/${row.file}`)
		.join("\n")}\n`;
}
