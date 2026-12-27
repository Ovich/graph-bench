// What a reader's text is, as the pair shows it: a type is one row here, its badge's word and what draws it. What a judge
// reads of it: `apps/gbench/src/compare/read-forms.ts`.
import type { ReadForm, ReadText } from "@graph-bench/contracts";
import { memo, type ReactNode } from "react";
import { Explained } from "../lib/explained";
import { JsonViewer } from "../lib/json-viewer";
import { MarkdownText } from "./markdown-text";
import "../lib/facts-tip.css";
import "./read-forms.css";

type Form = ReadForm | "text";

/** A JSON text as the page's tree, made once a text: the page is drawn again at each read of the experiment. */
const JsonText = memo((props: { text: string; name: string }) => (
	<div className="xd-readable">
		<JsonViewer
			value={JSON.parse(props.text)}
			path={props.name}
			openDepth={3}
		/>
	</div>
));

const READ_FORMS: Record<
	Form,
	{ word: string; draw: (text: string, name: string) => ReactNode }
> = {
	text: {
		word: "Text",
		draw: (text) => <pre className="xd-output">{text}</pre>,
	},
	markdown: { word: "Markdown", draw: (text) => <MarkdownText text={text} /> },
	json: {
		word: "JSON",
		draw: (text, name) => <JsonText text={text} name={name} />,
	},
};

/** A type's word inside a sentence. */
const saidOf = (form: Form) =>
	form === "text" ? "text" : READ_FORMS[form].word;

/** `text, Markdown or JSON`. */
const EVERY_FORM = (Object.keys(READ_FORMS) as Form[])
	.map(saidOf)
	.join(", ")
	.replace(/, ([^,]+)$/, " or $1");

/** The project's reader that made a text. */
export interface ReadBy {
	/** As the experiment's file names it. */
	reader: string;
	/** The one step it was given; none where it may have been given several: a reader's file names its own. */
	step?: string | undefined;
	/** The step the pair shows; none where this replay did not reach it. */
	shown?: string | undefined;
	/** That step's whole output stands under the text, in a fold of its own; else over it. */
	isOverOutput: boolean;
}

/** `./readers/reply.mjs` → `reply`. */
const readerNameOf = (reader: string) =>
	(reader.split(/[\\/]/).at(-1) ?? reader).replace(/\.\w+$/, "");

/** Where the output a text was made of is, whole; of several steps', the one shown. */
function FullOutput({ by }: { by: ReadBy }) {
	const { step, shown, isOverOutput } = by;
	if (step && !(isOverOutput && step === shown))
		return (
			<p>
				The full output is at the step <code>{step}</code>.
			</p>
		);
	if (!shown) return null;
	return (
		<p>
			The full output{" "}
			{!step && (
				<>
					of <code>{shown}</code>{" "}
				</>
			)}
			is{" "}
			{isOverOutput ? (
				<>
					below, under <strong>{shown}'s output</strong>
				</>
			) : (
				"above"
			)}
			.
		</p>
	);
}

/** What a reader is, for who sees two texts that don't look like their workflow's output. */
export const ReaderTip = ({ by, form }: { by: ReadBy; form: Form }) => (
	<div className="facts-tip" data-component="ReaderTip">
		<b>Your workflow's output, prepared for judging</b>
		<p>
			This comes from what {by.step ? <code>{by.step}</code> : "your workflow"}{" "}
			gave. <code>{readerNameOf(by.reader)}</code>, a reader file in your
			project, keeps the part to judge, as {EVERY_FORM}: here, {saidOf(form)}.
			The judges read the same content.
		</p>
		<FullOutput by={by} />
	</div>
);

/** A text as its judges read it, drawn by its type; one a reader made under its badge. */
export function TextRead(props: {
	read: Pick<ReadText, "text" | "form">;
	/** None: the output as it is. */
	by?: ReadBy | undefined;
}) {
	const { read, by } = props;
	const form = read.form ?? "text";
	const { word, draw } = READ_FORMS[form];
	if (!by) return draw(read.text, "output");
	const name = readerNameOf(by.reader);
	return (
		<>
			<div className="read-by" data-component="ReadBy">
				<Explained className="xp-tag" says={<ReaderTip by={by} form={form} />}>
					{word}
				</Explained>
				<span className="xp-faint" title={by.reader}>
					{name}
				</span>
			</div>
			{draw(read.text, name)}
		</>
	);
}
