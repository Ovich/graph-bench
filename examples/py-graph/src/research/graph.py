"""A research flow for graph-bench's Calls tool (graph-bench-calls#D25).

``plan`` (one model call, unstreamed) -> ``fanout`` ``Send``s to ``research``, a compiled subgraph of one node
``think`` (one call each, in parallel, each writing one custom event ``{"researching": <part>}``) -> ``write`` (one
call, its system prompt marked ``cache_control``) -> end. The model is built inside each node, so the graph lists
with no key.
"""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send
from pydantic import BaseModel, Field
from typing_extensions import TypedDict

HAIKU_MODEL = "claude-haiku-5-5"


def _model(**options: Any) -> ChatAnthropic:
    return ChatAnthropic(model=HAIKU_MODEL, max_tokens=256, **options)


def _text_of(content: Any) -> str:
    return content if isinstance(content, str) else str(content)


class ResearchInput(BaseModel):
    """What a research starts from."""

    topic: str = Field(default="graph-bench", description="What to research")
    fanout: int = Field(default=2, ge=1, description="How many parts are researched in parallel")


class ResearchState(TypedDict, total=False):
    """The research as it goes."""

    topic: str
    fanout: int
    outline: str
    notes: Annotated[List[str], operator.add]
    report: str


class PartState(TypedDict, total=False):
    """One part researched by the subgraph."""

    part: str
    notes: Annotated[List[str], operator.add]


async def think(state: PartState, config: RunnableConfig) -> Dict[str, Any]:
    """Research one part, saying which first."""
    get_stream_writer()({"researching": state["part"]})
    reply = await _model().ainvoke([HumanMessage(f"Research this part: {state['part']}")], config)
    return {"notes": [_text_of(reply.content)]}


research = StateGraph(PartState).add_node(think).add_edge(START, "think").add_edge("think", END).compile()


async def plan(state: ResearchState, config: RunnableConfig) -> Dict[str, Any]:
    """Outline the parts, in one unstreamed call; the input's defaults fill what was not given."""
    given = ResearchInput.model_validate({key: state[key] for key in ResearchInput.model_fields if key in state})
    reply = await _model(disable_streaming=True).ainvoke(
        [HumanMessage(f"Outline {given.fanout} parts of: {given.topic}")], config
    )
    return {**given.model_dump(), "outline": _text_of(reply.content)}


def fan_out(state: ResearchState) -> List[Send]:
    """Send one ``research`` per part."""
    return [Send("research", {"part": f"{state['topic']} · part {index + 1}"}) for index in range(state["fanout"])]


async def write(state: ResearchState, config: RunnableConfig) -> Dict[str, Any]:
    """Write the report, the system prompt marked for the cache."""
    system = SystemMessage(
        content=[
            {
                "type": "text",
                "text": "You write a short report from research notes.",
                "cache_control": {"type": "ephemeral"},
            }
        ]
    )
    notes = "\n".join(state.get("notes", []))
    reply = await _model().ainvoke([system, HumanMessage(f"Notes:\n{notes}")], config)
    return {"report": _text_of(reply.content)}


graph = (
    StateGraph(ResearchState, input_schema=ResearchInput)
    .add_node(plan)
    .add_node("research", research)
    .add_node(write)
    .add_edge(START, "plan")
    .add_conditional_edges("plan", fan_out, ["research"])
    .add_edge("research", "write")
    .add_edge("write", END)
    .compile(name="research_py")
)
