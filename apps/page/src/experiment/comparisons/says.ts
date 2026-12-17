// What the technical words of a comparison mean, in plain ones: what it is, how to read it, what would make it doubtful.
// Each stands once, wherever its word does.
export const SAYS = {
	baseline:
		"The prompt every new version is compared with: the original until you keep one.",
	better:
		"The judges were not told which version wrote what, and preferred this one more often than chance explains.",
	worse:
		"The judges were not told which version wrote what, and preferred the other one more often than chance explains.",
	"not certain":
		"This many samples cannot tell the two apart. It does not say that they are equal: a small real gain may be missed.",
	evidence:
		"Each criterion on its own: where the version stands on it, case by case, against the other. No pick across them.",
	look: "One judge, one sample a case: a direction, no verdict. Enough to continue with a version or to drop it.",
	delta:
		"The difference in grade points, of 10: this version's mean less the other's. Grey: it may as well be nothing, for the samples differ more than that from case to case.",
	pairs:
		"Pairs the judges gave to this version, to the other, to neither. A pair is one sample of each to the same case, each used once.",
	winRate:
		"By case: every case counts once, a tie as half, so it is not the plain count of pairs. 50 is no difference. The true rate lies in the range 19 times out of 20.",
	tried:
		"About 1 version in 40 looks better by luck alone; the more are compared, the likelier that this is one of them. Fresh samples tell.",
	cases:
		"A case is one recorded situation that both versions answered. With few cases one odd case weighs much, however many samples it has.",
	length:
		"Judges tend to like the longer sample. 50 is no bias; far over it, length alone may explain the win, and the pairs whose lengths are within 15 % say whether it holds.",
	position:
		"How often the sample a judge read last won. 50 is no bias; far from it, the place mattered and the picks say less.",
	failed:
		"The API gave no output. They are left out; many on one side would make the two unfair to compare.",
	judges:
		"Agents started only to read these pairs. They never learn which version wrote a sample, and none of them wrote a version.",
	selfCheck:
		"A comparison of a version with itself: its win rate should be near 50 %, the judge favouring no side.",
	consistency:
		"How often a judge picks the same sample when the order is swapped; higher is better, 70 to 90 % is usual.",
	chose:
		"This version was kept because of these same samples, so they may flatter it a little.",
	reused: "A saved sample, read again here; no new call.",
	sent: "When your agent sent the request this sample came from. Judging calls nothing again.",
	samples: "One saved model call and its output.",
	versions:
		"A version is the request with something changed in it. Each is tried on the same recorded calls, so that only the change differs.",
	money:
		"What the samples cost, of what you agreed to spend on this question. The judges are not in it.",
	checks:
		"A program's pass or fail, not a judge's, on all its samples, also those outside this comparison.",
	older:
		"Another rubric holds now. These grades were given by what this one asks, and are never set against newer ones.",
	tokens:
		"The middle length of its samples in tokens; on a figure, how long that is beside the original's.",
	call: "One sample, by its number within its version. Press to see it there, with the others to the same case.",
	rubric: "What the judges grade, 1 to 10; press to read it.",
	start:
		"The baseline compared with the original itself, on fresh samples: how far it is from where it began.",
	kept: "Kept: from here on, the next ones are compared with it, so the line starts at 0 again.",
	continue: "Worth more work; it decides nothing.",
	keep: "Kept: it becomes the baseline, and new versions are compared with it.",
	drop: "Dropped: no more samples of it are sent.",
	waits: "Waits for your yes or no, said to your agent in the chat.",
	noJudge:
		"No judge but the agent that made it is on record: it was decided before decisions had to say what they rest on.",
	spent: "What its samples cost so far. The judges are not in it.",
	budget: "What you agreed to spend on this question.",
	rubricButton:
		"The rubric in force; the counts beside it are of all comparisons, under any rubric.",
} as const;
