// The project's daily budget, at the right end of the top line: a bar of the day's normal use, then of today's extension,
// and what is spent of them; a click opens the detail. It only shows: the agent changes both on the person's words.
import { type ProjectSpending, untilText } from "@graph-bench/contracts";
import { useCallback, useRef, useState } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { useDismiss } from "../lib/dismiss";
import "./daily-budget.css";

type Day = Pick<ProjectSpending, "aDay" | "extension"> & { spent: number };

/** A limit as short as it says itself: `$15`, `$2.50`. */
const limitWords = (dollars: number): string =>
	Number.isInteger(dollars) ? `$${dollars}` : budgetOf(dollars);

/** A sum spent, in cents; one under a cent is said so, never as none (F15). */
const spentWords = (dollars: number): string =>
	dollars > 0 && dollars < 0.01 ? "< $0.01" : budgetOf(dollars);

/** `$18.40 of $15 + $10`. */
export const dayWords = ({ aDay, extension, spent }: Day): string =>
	`${spentWords(spent)} of ${limitWords(aDay)}${extension ? ` + ${limitWords(extension)}` : ""}`;

const shareOf = (spent: number, of: number): string =>
	`${of > 0 ? Math.min(100, Math.max(0, (spent / of) * 100)) : 100}%`;

/** The day's budget, then its extension, sharing the bar as their dollars do, filled in turn. */
export function DayBar({ day: { aDay, extension, spent } }: { day: Day }) {
	return (
		<span className="daybar" aria-hidden="true">
			<i style={{ flexGrow: aDay || 1 }}>
				<b style={{ width: shareOf(spent, aDay) }} />
			</i>
			{extension > 0 && (
				<i className="ext" style={{ flexGrow: extension }}>
					<b style={{ width: shareOf(spent - aDay, extension) }} />
				</i>
			)}
		</span>
	);
}

export function DailyBudget({
	spending,
}: {
	spending?: ProjectSpending | undefined;
}) {
	const [isOpen, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const close = useCallback(() => {
		setOpen(false);
	}, []);
	useDismiss(isOpen, root, close);
	const day = spending && { ...spending, spent: spending.spent.total };
	return (
		<div className="budget" data-component="DailyBudget" ref={root}>
			<button
				type="button"
				className={
					day
						? spending.left <= 0
							? "budget-b out"
							: "budget-b"
						: "budget-b none"
				}
				aria-expanded={isOpen}
				onClick={() => setOpen(!isOpen)}
			>
				{day ? (
					<>
						<DayBar day={day} />
						{dayWords(day)}
					</>
				) : (
					"No budget"
				)}
			</button>
			{isOpen && (
				<section className="budget-detail" aria-label="The daily budget">
					{spending ? (
						<DayDetail spending={spending} />
					) : (
						"Nothing paid is sent until this project has a daily budget. Your agent proposes one."
					)}
				</section>
			)}
		</div>
	);
}

/** Read at each open: the figures move with the state, the hours with them. */
function DayDetail({ spending }: { spending: ProjectSpending }) {
	const { aDay, extension, spent, left, startsAgainAt } = spending;
	return (
		<>
			<div className="fig">
				<strong>{spentWords(spent.total)}</strong> spent today
				<span className="left">
					{left > 0 ? `${budgetOf(left)} left` : "nothing left"}
				</span>
			</div>
			<DayBar day={{ aDay, extension, spent: spent.total }} />
			<div className="ends">
				<span>every day {limitWords(aDay)}</span>
				{extension > 0 && (
					<span className="ext">today's extension {limitWords(extension)}</span>
				)}
			</div>
			<dl>
				<dt>Experiments</dt>
				<dd>{dollarsOf(spent.experiments)}</dd>
				<dt>Labs</dt>
				<dd>{dollarsOf(spent.labs)}</dd>
				<dt>Runs</dt>
				<dd>{dollarsOf(spent.recordings)}</dd>
			</dl>
			Starts again at midnight, in {untilText(startsAgainAt, Date.now())}
		</>
	);
}
