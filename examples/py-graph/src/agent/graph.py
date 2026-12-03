"""A synthetic agent for graph-bench to attach to.

One model call (Haiku) that may call one tool, ``word_count``, then answers. The model is
built inside the node, never when the graph loads, so ``langgraph dev`` serves and lists this
graph with no ANTHROPIC_API_KEY (graph-bench-grounding#D25).
"""

from __future__ import annotations

from typing import Any, Dict

from langchain_anthropic import ChatAnthropic
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool
from langgraph.graph import MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

HAIKU_MODEL = "claude-haiku-5-5"


@tool
def word_count(text: str) -> int:
    """Count the words of a text."""
    return len(text.split())


async def call_model(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """Ask the model, which may call ``word_count``."""
    model = ChatAnthropic(model=HAIKU_MODEL, max_tokens=512).bind_tools([word_count])
    reply = await model.ainvoke(state["messages"], config)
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
