// `next:` hints of the runs feature (D15); runnable lines are built by lib/command-lines.

/** D15, v1-F3: JSON goes through a file; the line is a hint (it starts with words), its path the agent's to choose. */
export function fileHint(
	verbAndTarget: string,
	fileFlag: "--input-file" | "--value-file",
): string {
	return `give JSON from a file: gbench ${verbAndTarget} ${fileFlag} <path>`;
}
