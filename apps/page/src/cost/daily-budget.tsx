// The project's daily budget, at the right end of the top line: a bar of the day's normal use, then of today's extension,
// and what is spent of them; a click opens the detail. It only shows: the agent changes both on the person's words.
import { type ProjectSpending, untilText } from "@graph-bench/contracts";
import { Fragment, useCallback, useRef, useState } from "react";
import { budgetOf } from "../lib/amount-words";
import { useDismiss } from "../lib/dismiss";
import { localTimeOf, momentOf } from "../lib/local-time";
import "./daily-budget.css";

type Day = Pick<ProjectSpending, "aDay" | "extension"> & { spent: number };

/** A limit as short as it says itself: `$15`, `$2.50`. */
const limitWords = (dollars: number): string =>
	Number.isInteger(dollars) ? `$${dollars}` : budgetOf(dollars);

/** A sum spent, in cents; one under a cent is said so, never as none (F15). */
const spentWords = (dollars: number): string =>
	dollars > 0 && dollars < 0.01 ? "< $0.01" : budgetOf(dollars);

/** `$18.40 of $25`: the day's in all, which the bar splits. */
export const dayWords = ({ aDay, extension, spent }: Day): string =>
	`${spentWords(spent)} of ${limitWords(aDay + extension)}`;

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
	const {
		aDay,
		extension,
		spent,
		left,
		startsAgainAt,
		log = [],
		daysBefore = [],
	} = spending;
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
			{spent.total > 0 && (
				<dl>
					{(
						[
							["Experiments", spent.experiments],
							["Labs", spent.labs],
							["Runs", spent.recordings],
						] as const
					)
						.filter(([, dollars]) => dollars > 0)
						.map(([where, dollars]) => (
							<Fragment key={where}>
								<dt>{where}</dt>
								<dd>{spentWords(dollars)}</dd>
							</Fragment>
						))}
				</dl>
			)}
			{log.length + daysBefore.length > 0 && (
				<ol
					className="spend-log"
					aria-label="What it went on, the newest first"
				>
					{log.map(({ at, name, what, dollars }) => (
						<li key={`${at} ${what}`}>
							<time dateTime={at}>{at && localTimeOf(at, "minutes")}</time>
							<span className="of" title={name}>
								{name}
							</span>
							<span className="cost">{spentWords(dollars)}</span>
							<span className="what">{what}</span>
						</li>
					))}
					{daysBefore.map(({ day, dollars }) => (
						<li key={day} className="day">
							<time dateTime={day}>{momentOf(day).day}</time>
							<span className="cost">{spentWords(dollars)}</span>
						</li>
					))}
				</ol>
			)}
			Starts again at midnight, in {untilText(startsAgainAt, Date.now())}
		</>
	);
}
