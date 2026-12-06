"""agent: a tool-calling loop (model -> tool -> model) with two tools and a 5 min cached system block."""

from __future__ import annotations

from typing import Any, Dict

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import SystemMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool
from langgraph.graph import MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

from .fixtures import system_block


@tool
def word_count(text: str) -> int:
    """Count the words of a text."""
    return len(text.split())


@tool
def shout(text: str) -> str:
    """Upper-case a text."""
    return text.upper()


TOOLS = [word_count, shout]


async def call_model(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """Ask the model with the cached policy first; it may call a tool."""
    model = ChatAnthropic(model="claude-haiku-5-5", max_tokens=256).bind_tools(TOOLS)
    reply = await model.ainvoke([SystemMessage(content=[system_block("5m")]), *state["messages"]], config)
    return {"messages": [reply]}


graph = (
    StateGraph(MessagesState)
    .add_node(call_model)
    .add_node("tools", ToolNode(TOOLS))
    .add_edge("__start__", "call_model")
    .add_conditional_edges("call_model", tools_condition)
    .add_edge("tools", "call_model")
    .compile(name="dev_agent_py")
)
