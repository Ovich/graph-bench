import { createHash } from "node:crypto";
import { basename } from "node:path";

/** A given file named with what it said, `judges/coach.md` as `coach@3f2a`: another text is another name. */
export const namedByText = (path: string, text: string): string =>
	`${basename(path).replace(/\.\w+$/, "")}@${createHash("sha256").update(text).digest("hex").slice(0, 4)}`;
