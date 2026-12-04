// `next:` lines that run as printed in sh, PowerShell 7 and Windows PowerShell 5.1 (D15).

/** A value starting with `@` single-quoted, so PowerShell does not splat it. */
export function shellValue(value: string): string {
	return value.startsWith("@") ? `'${value}'` : value;
}

/** A `gbench` line from its words, each `@…` quoted; inline JSON never reaches here (D15). */
export function gbenchLine(...words: string[]): string {
	return ["gbench", ...words.map(shellValue)].join(" ");
}

/** D15, v1-F3: JSON goes through a file; the line is a hint (it starts with words), its path the agent's to choose. */
export function fileHint(
	verbAndTarget: string,
	fileFlag: "--input-file" | "--value-file",
): string {
	return `give JSON from a file: gbench ${verbAndTarget} ${fileFlag} <path>`;
}
