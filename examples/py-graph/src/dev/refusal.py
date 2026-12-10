"""refusal: one structured-looking call whose answer is cut by ``stop_reason: refusal`` part-way through its JSON."""

from __future__ import annotations

from typing import Any, Dict

from langchain_anthropic import ChatAnthropic
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, MessagesState, StateGraph

from .fixtures import load

FIXTURE = load("refusal")


async def strategy(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """Ask for the plan as JSON; the stand-in's ``[refuse]`` trigger cuts the answer with a refusal."""
    model = ChatAnthropic(model="claude-haiku-5-5", max_tokens=256)
    answer = await model.ainvoke([("user", f"{FIXTURE['ask']} [refuse]")], config)
    return {"messages": [answer]}


graph = (
    StateGraph(MessagesState)
    .add_node(strategy)
    .add_edge(START, "strategy")
    .add_edge("strategy", END)
    .compile(name="dev_refusal_py")
)
