# Mission assistant

The assistant can answer, ask a clarification, or propose a change for you
to review. Complete the route coordinates, height, and framing, then sign in
under **Mission assistant**. A takeoff point is required for saving a reviewed
route, not for chat.

The browser editor accepts height-change proposals only. Compare the
locally calculated result with the current route, then select **Apply
proposed change** or **Dismiss**. Changing the route source makes the old
proposal stale.
Applying a proposal changes the draft but does not save it. Conversation
text stays in memory and is lost on reload.

## Runtime tools

[`runAgentTurn`](../../src/agent.ts) runs against an immutable snapshot and
caller-supplied planner and context functions. Its four tools are:

| Tool | Purpose |
| --- | --- |
| `get_mission_context` | Describe the current mission without exposing raw snapshot coordinates to the model. |
| `preview_change` | Validate and summarize a candidate using the planner. |
| `propose_change` | Stage a validated change for caller review. |
| `ask_clarification` | Return a question instead of choosing missing inputs. |

The default turn is capped at four model calls, six tool calls, and 30 seconds;
the SDK does not retry automatically. Do not put sensitive locations in chat
text: the model receives that text even though the server redacts coordinates
from its generated context and tool summaries.

## Browser and private client contracts

- The browser signs in through `POST /api/agent/session` and sends chat to
  `POST /api/agent`. **Retry same request** reuses the original ID and body
  within the server's retry window; **Cancel request** retires the pending
  result in the editor.
- A private integration can use `POST /api/chat` with a bearer token. Its
  change schema also supports orbit radius. It does not share the browser's
  retry guarantees.
- The [agent contract](../../src/agent-contract.ts) binds a response to a
  mission branch, revision, canonical input digest, schema version, and planner
  version. The server does not know what draft the editor is currently showing.
  The client must check the binding and recalculate before accepting a proposal.

See [Configuration](Configuration.md) and the
[README endpoint reference](../../README.md#private-chat-endpoint) for setup
and limits.

[Wiki home](Home.md)
