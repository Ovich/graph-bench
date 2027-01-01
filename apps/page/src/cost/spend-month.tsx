// What was spent, a month at a time (prototype `2027-01-01-budget-days`): a line a day, its bar beside the dearest day's; a
// day opens on what it went on, each of those on when. It only shows.
import type { SpendDay, SpendMonth, SpendWork } from "@graph-bench/contracts";
import { useState } from "react";
import { spentWords } from "../lib/amount-words";
import { Loading } from "../lib/loading";
import { localTimeOf, shortDayOf } from "../lib/local-time";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";

const SORTS: Record<SpendWork["kind"], string> = {
	experiment: "Experiments",
	lab: "Labs",
	run: "Runs",
	unkept: "Deleted",
};

/** The month under way first; read again as what is spent today moves. */
export function MonthRead({ spent }: { spent: number }) {
	const [asked, setAsked] = useState<string>();
	const { reading, retry } = useRetriedRead<SpendMonth>(
		asked ? `/api/spending/${asked}` : "/api/spending",
		spent,
	);
	if (!reading) return <Loading what="reading what was spent…" />;
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="spending-problem"
				what="What was spent"
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	return <Month spent={reading.value} onMonth={setAsked} />;
}

export function Month({
	spent: { month, months, dollars, days },
	onMonth,
}: {
	spent: SpendMonth;
	onMonth: (month: string) => void;
}) {
	const at = months.indexOf(month);
	const turnTo = (to: string | undefined, way: string, sign: string) => (
		<button
			type="button"
			className="rail-icon"
			disabled={!to}
			aria-label={`the month ${way}`}
			title={to && monthWords(to)}
			onClick={() => to && onMonth(to)}
		>
			{sign}
		</button>
	);
	return (
		<div className="spend-month" data-component="SpendMonth">
			<header>
				{turnTo(months[at - 1], "before", "‹")}
				<b>{monthWords(month)}</b>
				{turnTo(months[at + 1], "after", "›")}
				<span className="cost">{spentWords(dollars)}</span>
			</header>
			{days.length ? (
				<div className="days">
					{days.map((day) => (
						<Day
							key={day.day}
							day={day}
							most={Math.max(...days.map((each) => each.dollars))}
						/>
					))}
				</div>
			) : (
				<p className="faint">nothing spent</p>
			)}
		</div>
	);
}

const MONTH = new Intl.DateTimeFormat("en-GB", {
	month: "long",
	year: "numeric",
});
const monthWords = (month: string): string => {
	const [year, nth] = month.split("-").map(Number) as [number, number];
	return MONTH.format(new Date(year, nth - 1, 1));
};

/** One day open at a time. */
const Day = ({ day, most }: { day: SpendDay; most: number }) => (
	<details className="day" name="spend-day" data-component="SpendDay">
		<summary>
			<i className="fold-sign" />
			<span>{shortDayOf(day.day)}</span>
			<span className="day-bar" aria-hidden="true">
				<b style={{ width: `${(day.dollars / most) * 100}%` }} />
			</span>
			<span className="cost">{spentWords(day.dollars)}</span>
		</summary>
		<BySort works={day.works} />
		{day.works.map((work) => (
			<Work key={`${work.name} ${work.what}`} work={work} />
		))}
	</details>
);

/** What each sort of work cost, where there are several. */
function BySort({ works }: { works: SpendWork[] }) {
	const sorts = [...Map.groupBy(works, ({ kind }) => kind)];
	if (sorts.length < 2) return null;
	return (
		<div className="sorts">
			{sorts.map(([kind, its]) => (
				<span key={kind}>
					{SORTS[kind]}{" "}
					<b>{spentWords(its.reduce((sum, each) => sum + each.dollars, 0))}</b>
				</span>
			))}
		</div>
	);
}

function Work({ work: { name, what, dollars, log } }: { work: SpendWork }) {
	const said = (
		<>
			<span className="of" title={name}>
				{name}
			</span>
			<span className="cost">{spentWords(dollars)}</span>
			<span className="what">{what}</span>
		</>
	);
	if (!log.length) return <div className="work alone">{said}</div>;
	return (
		<details className="work">
			<summary>
				<i className="fold-sign" />
				{said}
			</summary>
			<ol>
				{log.map((each) => (
					<li key={`${each.at} ${each.what}`}>
						<time dateTime={each.at}>{localTimeOf(each.at, "minutes")}</time>
						<span>{each.what}</span>
						<span className="cost">{spentWords(each.dollars)}</span>
					</li>
				))}
			</ol>
		</details>
	);
}
