// Under a version's cases, every other case of the experiment: not tried by it, and what the original has there, so that
// nobody records more when enough are there already (runs-cases-waves#D28).
import type { UntriedCase } from "@graph-bench/contracts";
import "./cases-untried.css";

const nameOf = (version: string) =>
	version === "original" ? "the original" : version;

export function CasesUntried(props: {
	version: string;
	untried: readonly UntriedCase[];
}) {
	const by = nameOf(props.version);
	return (
		<section className="cases-untried" data-component="CasesUntried">
			<h3>
				Not tried by {by} · {props.untried.length}
			</h3>
			<ul>
				{props.untried.map(({ case: name, recorded, original }) => {
					const words = recorded?.title ?? recorded?.opens;
					return (
						<li key={name} data-testid="case-untried">
							<code>{name}</code>
							<span className="whose" title={words}>
								{recorded?.title || !words ? words : `“${words}”`}
							</span>
							<span className="state">
								{original && `the original: ${original}`}
							</span>
							<span className="state">not tried by {by}</span>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
