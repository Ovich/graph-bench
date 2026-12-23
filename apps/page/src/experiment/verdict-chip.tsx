// What a version's round came to, at the right end of its links line (sequential-testing §4.0, §4.1 Change 1, #D22): the
// product's mark and one word, as a Tag; its tip says why, the line to run next, and what stopped the line, if anything.
import {
	confirmationsLeftWordsOf,
	type ExperimentStage,
	fullPastOutOfReachWordsOf,
	outOfReachTipOf,
	type RoundView,
	stopHintOf,
} from "@graph-bench/contracts";
import { NoiseTip, type NoiseTipSays } from "../lib/noise-tip";
import { HaltWords } from "./stage";
import { outcomeResultOf } from "./verdict-figures";

/** The quick look's tip, the prototype's words: what `--quick` left and how a later round goes on from it. */
const quickLookSays = (version: string) =>
	`The first step of every round, stopped here with --quick. Only the rest of the replays can say better; a later round of ${version} continues from the quick look, reusing it:`;

/** The wave under way, said: `Wave 2 of 3 is with the judges.`, `The quick look is replayed.` */
function underwaySays({ waves }: RoundView): string | undefined {
	const last = waves.at(-1)?.wave ?? 0;
	const under = waves.find(
		({ state }) => state === "judging" || state === "replaying",
	);
	if (!under) return undefined;
	const name =
		under.wave === 0 ? "The quick look" : `Wave ${under.wave} of ${last}`;
	return `${name} ${under.state === "judging" ? "is with the judges" : "is replayed"}.`;
}

/** What the chip's tip says of a round, its halt's words left to the chip. */
export function verdictChipTipOf({
	round,
	version,
	confirmationsLeft,
}: {
	round: RoundView;
	version: string;
	/** The experiment's looks left at its held-back conversations; none held back, undefined. */
	confirmationsLeft?: number | undefined;
}): NoiseTipSays {
	const face = outcomeResultOf(round.outcome.word);
	const title = `${face.mark ? `${face.mark} ` : ""}${face.word} · ${version}`;
	const commands = round.next ? [round.next.line] : [];
	const { stopped } = round;
	if (stopped) {
		const reach =
			stopped.why === "futility"
				? [
						outOfReachTipOf({
							version,
							afterWave: stopped.afterWave,
							left: stopped.notReplayed.conversations,
						}).tip,
					]
				: [];
		return { title, says: [...reach, stopHintOf(stopped)], commands };
	}
	if (round.outcome.word.startsWith("quick look"))
		return { title, says: [quickLookSays(version)], commands };
	if (!round.outcome.final) {
		const under = underwaySays(round);
		return {
			title,
			says: [
				...(under ? [under] : []),
				"Better is still in reach; the verdict comes after the last wave.",
			],
		};
	}
	if (round.next?.kind === "finish")
		return {
			title,
			says: [
				`confirm with ${round.next.line} · ${confirmationsLeftWordsOf(confirmationsLeft)}`,
			],
			commands,
		};
	return {
		title,
		says:
			round.outOfReachAfter === undefined
				? []
				: [fullPastOutOfReachWordsOf(round.outOfReachAfter)],
		commands,
	};
}

/** The chip: `▲ better`, `▼ worse`, `· judging`, `~ better out of reach`, `quick look · not a verdict`; its tip on hover,
 * focus and tap, a halted line's cause and who acts next added. */
export function VerdictChip(props: {
	round: RoundView;
	version: string;
	confirmationsLeft?: number | undefined;
	halt?: ExperimentStage["halt"];
}) {
	const { round, halt } = props;
	const face = outcomeResultOf(round.outcome.word);
	const tip = verdictChipTipOf(props);
	return (
		<NoiseTip
			className={`xp-tag tone-${face.tone} verdict-chip`}
			component="VerdictChip"
			tip={
				halt
					? {
							...tip,
							says: [...(tip.says ?? []), <HaltWords key="halt" halt={halt} />],
						}
					: tip
			}
		>
			{face.mark && <span aria-hidden="true">{face.mark} </span>}
			{face.word}
		</NoiseTip>
	);
}
