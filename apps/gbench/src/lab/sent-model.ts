// The model a lab's request names, by the name its price goes by.

import { Cost } from "../cost";
import type { WrittenBody } from "./reading/lab-files";

export const modelOf = (written: WrittenBody): string | null =>
	Cost.modelOf(JSON.parse(written.body.toString("utf8")));
