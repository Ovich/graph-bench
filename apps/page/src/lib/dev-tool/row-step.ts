// Which way a key moves over a tool's rows: ↓ and `j` down, ↑ and `k` up, any other key not at all.

export function rowStepOf(key: string): 1 | -1 | 0 {
	if (key === "ArrowDown" || key === "j") return 1;
	if (key === "ArrowUp" || key === "k") return -1;
	return 0;
}
