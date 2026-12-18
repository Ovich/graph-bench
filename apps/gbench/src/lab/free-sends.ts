// What a lab may send while experiments are rebuilt (node-replay#D8): a lab is a scratch pad, so only the original
// context's free samples and asks go; a changed send waits for the rebuilt experiments.
import { EXIT } from "@graph-bench/contracts";

/** What a send is: the unchanged original context within its free samples, an ask, or a counted send. */
export type SendKind = "free" | "counted" | "ask";

/** Why a send does not go, its exit and `next:`. */
export interface SendRefusal {
	exit: 2;
	why: string;
	next: string[];
}

/** Why a counted send is refused, until the rebuilt experiments replace it (one line). */
export const EXPERIMENTS_REBUILT_LINE =
	"a changed send (an edit, --without, or past the 3 free samples) needs an experiment, and experiments are being rebuilt: until then a lab sends only its original context's free samples and asks";

/** The refusal of a send that is not free; undefined when it goes. Its `next:` is a line every shell runs. */
export const freeSendRefusal = (kind: SendKind): SendRefusal | undefined =>
	kind === "counted"
		? {
				exit: EXIT.refused,
				why: EXPERIMENTS_REBUILT_LINE,
				next: ["gbench resend --help"],
			}
		: undefined;
