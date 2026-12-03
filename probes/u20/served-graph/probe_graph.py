"""U20's and U21's Python graph: the shapes of model call graph-bench must see.

- ``plan``: a Haiku call whose answer is kept only as text in ``plan``, its
  message never added to ``messages`` (the call state cannot show).
- ``research``: a subgraph whose ``think`` node calls Haiku with a reasoning effort (adaptive thinking) and the ``word_count``
  tool, then ``tools`` runs it, until the model stops asking.

Models are built inside their nodes (graph-bench-grounding#D25).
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


class ProbeState(MessagesState):
    """The messages, and the plan kept as text only."""

    plan: str


async def plan(state: ProbeState, config: RunnableConfig) -> Dict[str, Any]:
    """Ask for a one-line plan; keep its text, not its message (Haiku 5.5 refuses a temperature)."""
    model = ChatAnthropic(model=HAIKU_MODEL, max_tokens=100)
    reply = await model.ainvoke([("system", "Answer with a one-line plan."), *state["messages"]], config)
    return {"plan": reply.text}


async def think(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """Think, and count words with the tool when asked."""
    model = ChatAnthropic(
        model=HAIKU_MODEL, max_tokens=2048, effort="low"
    ).bind_tools([word_count])
    reply = await model.ainvoke(state["messages"], config)
    return {"messages": [reply]}


research = (
    StateGraph(MessagesState)
    .add_node(think)
    .add_node("tools", ToolNode([word_count]))
    .add_edge("__start__", "think")
    .add_conditional_edges("think", tools_condition)
    .add_edge("tools", "think")
    .compile(name="research")
)

graph = (
    StateGraph(ProbeState)
    .add_node(plan)
    .add_node("research", research)
    .add_edge("__start__", "plan")
    .add_edge("plan", "research")
    .compile(name="probe_graph")
)
