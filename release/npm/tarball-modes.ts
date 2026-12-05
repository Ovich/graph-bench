// npm pack on Windows writes every file 0644; a unix binary must be 0755 inside its tarball (npm-package#D9: no
// install script fixes it later). Rewrites the ustar headers in place: the mode field, then the header checksum.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

const BLOCK = 512;

function textAt(header: Uint8Array, offset: number, length: number): string {
	const field = header.subarray(offset, offset + length);
	const end = field.indexOf(0);
	return new TextDecoder().decode(end < 0 ? field : field.subarray(0, end));
}

function writeOctal(
	header: Uint8Array,
	offset: number,
	length: number,
	value: number,
): void {
	// length - 1 octal digits, then NUL
	const digits = value.toString(8).padStart(length - 1, "0");
	header.set(new TextEncoder().encode(`${digits}\0`), offset);
}

function rewriteChecksum(header: Uint8Array): void {
	header.fill(0x20, 148, 156);
	const sum = header.reduce((total, byte) => total + byte, 0);
	// six octal digits, NUL, space: the classic ustar form
	header.set(
		new TextEncoder().encode(`${sum.toString(8).padStart(6, "0")}\0 `),
		148,
	);
}

/** Sets mode 0755 on the regular-file entry named `entryName` (e.g. `package/bin/gbench`) of a `.tgz`; throws if absent. */
export function markExecutableInTarball(
	tarballPath: string,
	entryName: string,
): void {
	const tar = gunzipSync(readFileSync(tarballPath));
	let marked = false;
	for (let at = 0; at + BLOCK <= tar.length; ) {
		const header = tar.subarray(at, at + BLOCK);
		if (header.every((byte) => byte === 0)) break;
		const prefix = textAt(header, 345, 155);
		const name = prefix
			? `${prefix}/${textAt(header, 0, 100)}`
			: textAt(header, 0, 100);
		const size = Number.parseInt(textAt(header, 124, 12).trim() || "0", 8);
		const typeFlag = String.fromCharCode(header[156] ?? 0);
		if (name === entryName && (typeFlag === "0" || typeFlag === "\0")) {
			writeOctal(header, 100, 8, 0o755);
			rewriteChecksum(header);
			marked = true;
		}
		at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
	}
	if (!marked) throw new Error(`${entryName} is not in ${tarballPath}`);
	writeFileSync(tarballPath, gzipSync(tar, { level: 9 }));
}
