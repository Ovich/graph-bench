// What the words of a comparison mean, for someone who is no statistician: what it is, how to read it, what would make it
// doubtful. Each stands once, wherever its word does.
export const SAYS = {
	better:
		"The judges were not told which version wrote what, and preferred this one more often than chance explains. The points are how far apart their grades are.",
	worse:
		"The judges were not told which version wrote what, and preferred the other one more often than chance explains. The points are how far apart their grades are.",
	"not certain":
		"The picks are too evenly split, or too few, to say which one is better. It does not say that the two are equal: more cases could still settle it.",
	look: "One judge read one pair of each case. That is enough to go on with a version or to drop it, never to call it better or worse.",
	grades:
		"The mean grade of each version's answers, from 1 to 10, given with the two side by side. Only the difference counts: other judges would grade the same answers higher or lower.",
	pairs:
		"A pair: one answer of each version to the same case, each answer used once. One judge reads it, and says which answer is better.",
	difference:
		"The new version's grade less the other's. “Not certain”: it may as well be nothing, because the answers differ more than that from case to case. A criterion is called certain only where luck would do as much about once in 100, for there are several of them.",
	sure: "Made again on other cases like these, the share of picks would most likely fall between the two figures. 50% is no difference: as long as it lies between them, nothing is shown.",
	luck: "Two versions that are equal would still not get the same picks. “Better” and “worse” are said only where luck alone would come this far about once in 20 comparisons.",
	tried:
		"About 1 version in 40 looks better by luck alone. The more are compared, the likelier that this is one of them: new answers tell.",
	cases:
		"A case is one recorded situation that both versions answered. With few cases one odd case weighs much, however many answers it has.",
	length:
		"Judges tend to like the longer answer. This is the share of picks where the two are about as long: near 50%, the length alone would explain the result.",
	second:
		"A judge may lean towards the answer it reads last. Each version is shown last as often as the other; far from 50%, the picks say less about the answers.",
	failed:
		"Requests that got no answer. They are left out; many on one side would make the two unfair to compare.",
	judges:
		"Agents started only to read these pairs. They never learn which version wrote an answer, and no version is judged by the agent that wrote it.",
	itself:
		"The same pair read twice, the two answers in the other order. The further below 100%, the more a pick is left to chance.",
	replies:
		"How each raw reply was turned into what its reader sees before it was judged: by one rule, for both versions.",
	fresh:
		"These answers had not been read when the version was chosen for another comparison, so a lucky first result does not count twice.",
	chose:
		"This version was kept because of these same answers, so they may flatter it a little.",
	reused: "A saved answer, read again here; no new call.",
	sent: "When your agent sent the request this answer came from. Judging calls nothing again.",
	tries:
		"Each time your agent sent a request to the model. One try gives one answer.",
	versions:
		"A version is the request with something changed in it. Each is tried on the same recorded calls, so that only the change differs.",
	money:
		"What the tries cost, of what you agreed to spend on this question. The judges are not in it.",
	moneyShared:
		"Another experiment asks the same question, and both spend from the one budget you agreed to.",
	scripts: "Counted by a program in its answers, not judged.",
	range:
		"The dot is the difference in points; the bar is where it may lie. A bar that crosses 0 is grey: there may be no difference.",
	lookMark: "One judge, one pair a case: it shows a direction, never a result.",
	start:
		"The kept version compared with the original itself, on new answers: how far it is from where it began, measured and not added up.",
	kept: "Kept by a human: from here on, the next ones are compared with it, so the line starts at 0 again.",
} as const;
