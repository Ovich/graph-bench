/** The nodes a checkpoint namespace names, outermost first: `research:<id>|think:<id>` → `["research", "think"]`. */
export function pathOfNamespace(namespace: string[]): string[] {
	return namespace
		.flatMap((part) => part.split("|"))
		.filter(Boolean)
		.map((part) => part.split(":")[0] ?? part);
}
