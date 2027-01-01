// The model a lab's request names, by the name its price goes by.

import { CostReading } from "../../cost/reading";
import type { WrittenBody } from "./lab-files";

export const modelOf = (written: WrittenBody): string | null =>
	CostReading.modelOf(JSON.parse(written.body.toString("utf8")));
