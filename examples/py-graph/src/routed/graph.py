"""A routed flow for graph-bench's node replay.

``route`` (no model call) sends the run on with ``Command(goto="reply", update=...)``, no edge leaving it, so a state
written as ``route`` runs next nothing; ``reply`` (one model call) -> ``check`` (one model call) -> end. The model is
built inside each node, so the graph lists with no key.
"""

from __future__ import annotations

from typing import Any, Dict, Literal

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command
from pydantic import BaseModel, Field
from typing_extensions import TypedDict

HAIKU_MODEL = "claude-haiku-5-5"


def _model() -> ChatAnthropic:
    return ChatAnthropic(model=HAIKU_MODEL, max_tokens=128)


def _text_of(content: Any) -> str:
    return content if isinstance(content, str) else str(content)


class RoutedInput(BaseModel):
    """What a routed run starts from."""

    topic: str = Field(default="graph-bench", description="What the question is about")


class RoutedState(TypedDict, total=False):
    """The routed run as it goes."""

    topic: str
    question: str
    answer: str
    verdict: str


def route(state: RoutedState) -> Command[Literal["reply"]]:
    """Ask the question and send the run to ``reply``; the input's defaults fill what was not given."""
    given = RoutedInput.model_validate({key: state[key] for key in RoutedInput.model_fields if key in state})
    return Command(goto="reply", update={**given.model_dump(), "question": f"What is {given.topic}?"})


async def reply(state: RoutedState, config: RunnableConfig) -> Dict[str, Any]:
    """Answer the question in one call."""
    message = await _model().ainvoke([HumanMessage(f"Answer: {state['question']}")], config)
    return {"answer": _text_of(message.content)}


async def check(state: RoutedState, config: RunnableConfig) -> Dict[str, Any]:
    """Check the answer in one call."""
    message = await _model().ainvoke([HumanMessage(f"Check this answer: {state['answer']}")], config)
    return {"verdict": _text_of(message.content)}


graph = (
    StateGraph(RoutedState, input_schema=RoutedInput)
    .add_node(route)
    .add_node(reply)
    .add_node(check)
    .add_edge(START, "route")
    .add_edge("reply", "check")
    .add_edge("check", END)
    .compile(name="routed_py")
)
