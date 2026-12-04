import { createHash } from "node:crypto";

/** A folder's real path hashed: the name its instance file and its records share (grounding#D19, see-graph#D10). */
export function folderHash(canonical: string): string {
	return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}
