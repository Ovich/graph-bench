/** U17's graphs: a static interrupt (interruptBefore at compile time) and, to compare, a dynamic one (interrupt()). */
import { Annotation, interrupt, START, StateGraph } from "@langchain/langgraph";

const DraftState = Annotation.Root({ topic: Annotation<string>(), draft: Annotation<string>(), verdict: Annotation<string>() });
const builderOf = (review: (state: typeof DraftState.State) => Partial<typeof DraftState.State>) =>
  new StateGraph(DraftState)
    .addNode("write_draft", (state) => ({ draft: `a draft about ${state.topic}` }))
    .addNode("review", review)
    .addEdge(START, "write_draft")
    .addEdge("write_draft", "review");

export const staticInterrupt = builderOf(() => ({ verdict: "reviewed" })).compile({ interruptBefore: ["review"] });
export const dynamicInterrupt = builderOf((state) => ({ verdict: interrupt({ question: "Keep this draft?", draft: state.draft }) as string })).compile();
