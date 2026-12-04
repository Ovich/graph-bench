"""A synthetic agent for graph-bench to attach to.

One model call (Haiku) that may call one tool, ``word_count``, then answers. The model is
built inside the node, never when the graph loads, so ``langgraph dev`` serves and lists this
graph with no ANTHROPIC_API_KEY (graph-bench-grounding#D25). A user text holding ``five markers`` sends five
marked system blocks, one holding ``mixed ttl`` a 5 min block then a 1 h one: the two requests the API refuses
(graph-bench-cost-cache#D9).
"""

from __future__ import annotations

from typing import Any, Dict, List

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import AnyMessage, HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool
from langgraph.graph import MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

HAIKU_MODEL = "claude-haiku-5-5"


@tool
def word_count(text: str) -> int:
    """Count the words of a text."""
    return len(text.split())


def _marked_block(index: int, ttl: str) -> Dict[str, Any]:
    return {"type": "text", "text": f"Marked block {index + 1}.", "cache_control": {"type": "ephemeral", "ttl": ttl}}


def _asked_markers(messages: List[AnyMessage]) -> List[SystemMessage]:
    """The marked system blocks a user text asks for: five, or a 5 min then a 1 h one, else none."""
    last_user_text = next((message.text for message in reversed(messages) if isinstance(message, HumanMessage)), "")
    if "five markers" in last_user_text:
        return [SystemMessage(content=[_marked_block(index, "5m") for index in range(5)])]
    if "mixed ttl" in last_user_text:
        return [SystemMessage(content=[_marked_block(0, "5m"), _marked_block(1, "1h")])]
    return []


async def call_model(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """Ask the model, which may call ``word_count``."""
    model = ChatAnthropic(model=HAIKU_MODEL, max_tokens=512).bind_tools([word_count])
    reply = await model.ainvoke([*_asked_markers(state["messages"]), *state["messages"]], config)
    return {"messages": [reply]}


graph = (
    StateGraph(MessagesState)
    .add_node(call_model)
    .add_node("tools", ToolNode([word_count]))
    .add_edge("__start__", "call_model")
    .add_conditional_edges("call_model", tools_condition)
    .add_edge("tools", "call_model")
    .compile(name="py-graph")
)
