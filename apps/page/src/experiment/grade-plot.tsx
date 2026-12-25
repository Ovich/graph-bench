// Two versions on the scale they were graded on, 1 to 5: the one compared with hollow, the version solid, and where more
// cases would likely put its grade, a thin line; the noise band as its two marks about the hollow one. Its band names the
// grades over the marks.
import type { GridGroup } from "../lib/data-grid";
import { isGradedBand } from "./questions";
import type { gradesOf, ResultTone } from "./verdict-figures";
import "./grade-plot.css";

const GRADES = [1, 2, 3, 4, 5];
const leftOf = (place: number) => ({ left: `${place}%` });

export const GradeScale = () => (
	<span className="grade-scale">
		{GRADES.map((grade) => (
			<span key={grade} style={leftOf((grade - 1) * 25)}>
				{grade}
			</span>
		))}
	</span>
);

const GRADED_HEADS = { interval: <GradeScale /> };

/** The bands of graded criteria with the scale their graph is on; every other column holds what it does for the rest. */
export const gradedHeaded = <Row,>(
	groups: readonly GridGroup<Row>[],
): GridGroup<Row>[] =>
	groups.map((group) =>
		isGradedBand(group) ? { ...group, heads: GRADED_HEADS } : group,
	);

export function GradePlot(props: {
	/** None before a result: the scale alone. */
	places: NonNullable<ReturnType<typeof gradesOf>>["places"] | undefined;
	tone: ResultTone;
	/** The one compared with alone. */
	isAlone?: boolean;
}) {
	const { places } = props;
	return (
		<span className={`grade-plot ${props.tone}`} data-component="GradePlot">
			{GRADES.map((grade) => (
				<u key={grade} style={leftOf((grade - 1) * 25)} />
			))}
			{places && (
				<>
					{places.chance && (
						<s
							data-component="NoiseBand"
							style={{
								...leftOf(places.chance.low),
								width: `${Math.max(places.chance.high - places.chance.low, 1)}%`,
							}}
						/>
					)}
					{!props.isAlone && (
						<i
							style={{
								...leftOf(places.low),
								width: `${Math.max(places.high - places.low, 1)}%`,
							}}
						/>
					)}
					<em style={leftOf(places.a)} />
					{!props.isAlone && <b style={leftOf(places.b)} />}
				</>
			)}
		</span>
	);
}
