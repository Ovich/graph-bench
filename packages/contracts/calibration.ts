// The person's calibration of the LLM graders on node samples (node-replay#D14): pairs a comparison judged, drawn blind and
// shuffled, labelled A / tie / B one criterion per pass on the page's labelling screen; then per criterion how far its
// grader agrees (Cohen's κ with its 95 % range), trusted from 0.6. The page reads `CalibrationView` and posts
// `CalibrationAct`; `gbench calibrate --json` answers with the same shapes.
import type { CriterionGrader, NodesNamed } from "./rubric";

/** A draw's pairs: half where the judges split, half by lot. */
export const CALIBRATION_PAIRS = 30;
/** A fix verified on this many pairs, none labelled before. */
export const VERIFY_PAIRS = 20;
/** κ from which a grader is trusted. */
export const CALIBRATION_TRUSTED_FROM = 0.6;

/** The person's label: output A better, a tie, or B better; on one criterion, never overall. */
export type CalibrationLabel = "A" | "tie" | "B";

/** `too few pairs`: the agreement is there, on under 20 pairs: no grader is trusted on them. */
export type CalibrationTrust =
	| "trusted"
	| "too few pairs"
	| "not trusted"
	| "not calibrated";

/** A criterion as the labelling screen asks it. */
export interface CalibrationCriterion {
	name: string;
	asks: string;
	grader: Exclude<CriterionGrader, "programmatic">;
	nodes: NodesNamed;
	scale?: string[];
	guardrail?: NodesNamed;
}

/** One pair as the person reads it: its case, and per criterion both outputs (A first) of the criterion's nodes. */
export interface CalibrationPairShown {
	id: string;
	case: string;
	/** By criterion: [output A, output B], read on that criterion's nodes through the comparison's reader. */
	outputs: Record<string, [string, string]>;
	/** The agent's translations of both samples, A first, for the person alone; none unless both are translated. */
	translations?: [string, string];
	/** The case's recorded input, for the person alone behind a fold; never shown to a judge (GUI-2, PO). */
	input?: unknown;
	labels: Record<string, CalibrationLabel>;
}

/** One half of a draw's agreement: the pairs drawn by lot, or where the judges split. */
export interface HalfAgreement {
	n: number;
	agreement: number;
	kappa: number;
}

/** How far a criterion's grader agrees with the person. */
export interface CriterionAgreement {
	criterion: string;
	/** Pairs both labelled. */
	n: number;
	agreement: number;
	/** Of the pairs neither called a tie; absent when none. */
	agreementNoTies?: number;
	kappa: number;
	/** 95 % range by bootstrap. */
	kappaCi: [number, number];
	/** Why κ says nothing: one side gave the same label every time. */
	kappaNa?: string;
	/** The person's label, then the grader's: how many pairs. */
	confusion: Record<CalibrationLabel, Record<CalibrationLabel, number>>;
	half: { random: HalfAgreement; split: HalfAgreement };
	trust: CalibrationTrust;
}

/** A pair the person and the grader labelled otherwise, as the person reads it. */
export interface CalibrationDisagreement {
	id: string;
	case: string;
	outputs: [string, string];
	person: CalibrationLabel;
	grader: CalibrationLabel;
	/** The grader's reason, its "1" / "2" read as A / B. */
	why?: string;
}

/** `GET /api/experiments/:n/calibration`. */
export interface CalibrationView {
	experiment: number;
	state: "labelling" | "done" | "skipped" | "not calibrated";
	/** The person chose not to calibrate, in their words. */
	skipped?: { words: string; at: string };
	/** Why a new draw is due: the judge's model or brief changed, or a criterion's words since its labels or the skip. */
	due?: string;
	criteria: CalibrationCriterion[];
	/** The draw being labelled, or the newest; its pairs only while its labels may still change. */
	set?: {
		n: number;
		kind: "calibrate" | "verify";
		at: string;
		criteria: CalibrationCriterion[];
		labelled: { count: number; of: number };
		confirmed?: string;
		/** Labels changed after they were given. */
		changes: number;
		pairs: CalibrationPairShown[];
	};
	agreement?: CriterionAgreement[];
	disagreements?: { criterion: string; pairs: CalibrationDisagreement[] }[];
}

/** `POST /api/experiments/:n/calibration`: one label (`was`, the label it replaces, so another tab's change is not lost), or the confirm. */
export type CalibrationAct =
	| {
			act: "label";
			id: string;
			criterion: string;
			pick: CalibrationLabel;
			was?: CalibrationLabel;
	  }
	| { act: "confirm"; n: number };

/** How a criterion's judge stands against the person's own labels: a fact beside its verdicts, blocking nothing. */
export interface JudgeStanding {
	standing: "agrees" | "disagrees" | "unchecked";
	/** The pairs labelled, and those both labelled alike. */
	same?: number;
	of?: number;
}

const JUDGE_WORDS = {
	agrees: "agrees with you",
	disagrees: "does not agree with you",
	unchecked: "is not checked against you yet",
};
/** `agrees with you on 26 of 30 pairs`; `not checked against you yet`. */
export const judgeText = ({ standing, same, of }: JudgeStanding): string =>
	`${JUDGE_WORDS[standing]}${of ? ` on ${same} of ${of} pairs` : ""}`;
