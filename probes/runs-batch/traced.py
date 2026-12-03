"""The Python tracer's side of the runs-batch probe.

One traced parent with a traced child, the child given two attachments (a text and a PNG's bytes),
sent to the receiver at argv[1]. Run with the py-graph example's environment:
``uv run --project examples/py-graph python probes/runs-batch/traced.py <url>``.
"""

import sys

from langsmith import Client, traceable, tracing_context
from langsmith.schemas import Attachment

client = Client(api_url=sys.argv[1], api_key="probe-placeholder")
PNG_BYTES = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4])


@traceable(name="describe_file", run_type="tool", client=client)
def describe_file(note: Attachment, image: Attachment, question: str) -> str:
    """Answer about the file (synthetic)."""
    return f"answered: {question}"


@traceable(name="probe_parent", client=client)
def parent(question: str) -> str:
    """Call the child with two attachments."""
    return describe_file(Attachment(mime_type="text/plain", data=b"a short note"), Attachment(mime_type="image/png", data=PNG_BYTES), question)


with tracing_context(enabled=True):
    parent("what is in the file?")
client.flush()
print("py traced")
