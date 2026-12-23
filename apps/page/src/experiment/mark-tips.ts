// What the cases' marks mean, each said in its own mark's tip and nowhere else (no legend lines, as the approved
// sequential-testing prototype has it): Δ, how much better the version is than the one it is read against in that case;
// ±, a case whose replays answered very differently; the dashed outline, an answer whose two judgments disagreed (T146).
import { identifierOf } from "./criterion-name";

/** Δ's tip: `Δ how much better v5 is than original on holds_more_value, in that case: −1 to +1, above 0 better`. */
export const deltaTipOf = (a: string, b: string, on: string) =>
	`Δ how much better ${b} is than ${a} on ${identifierOf(on)}, in that case: −1 to +1, above 0 better`;

/** ±'s tip. */
export const UNSTABLE_TIP =
	"± unstable: its replays answered very differently, so one alone is not reliable";

/** The dashed outline's tip: an answer whose two judgments disagreed. */
export const DISAGREED_TIP =
	"judgments disagreed: the two judgments of a pair picked differently, so it is not reliable";
