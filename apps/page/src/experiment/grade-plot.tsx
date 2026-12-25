// Two versions on the scale they were graded on, 1 to 5: the one compared with hollow, the version solid, and where more
// cases would likely put its grade, a thin line. Its band names the grades over the marks.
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
					{!props.isAlone && (
						<i
							style={{
								...leftOf(places.low),
								width: `${Math.max(places.high - places.low, 1)}%`,
							}}
						/>
					)}
					<s style={leftOf(places.a)} />
					{!props.isAlone && <b style={leftOf(places.b)} />}
				</>
			)}
		</span>
	);
}
