/**
 * `profile_reading_js`: reads the user's profile note, asks the model what the person did and writes it. Served on its
 * own, and invoked inside `intake_js`'s `profile_read` node, a nested served graph (store-capture §12 tests 2-3).
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { END, START, StateGraph } from "@langchain/langgraph";
import { IntakeState, type IntakeRun, storeOf } from "./state.ts";

export const graph = new StateGraph(IntakeState)
  .addNode("read_note", async (state: IntakeRun) => {
    const store = storeOf();
    const note = await store.get(["profile", state.userId], "note");
    const model = new ChatAnthropic({ model: "claude-haiku-5-5", maxTokens: 64 });
    const reply = await model.invoke(`Say what this person did: ${note?.value?.text ?? "nothing known"}`);
    if (state.noteRereads) await store.get(["profile", state.userId], "note");
    await store.put(["profile_writes", state.userId], "w-1", { field: "team", text: reply.text });
    return { notes: ["profile read"] };
  })
  .addEdge(START, "read_note")
  .addEdge("read_note", END)
  .compile({ name: "profile_reading_js" });

