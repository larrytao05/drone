# Architecture

The app keeps editable source, calculated waypoints, assistant proposals, and
simulator telemetry separate. A calculation or proposal does not save a route;
a simulator result is not a live aircraft result.

| Layer | Entry points | Responsibility |
| --- | --- | --- |
| Next.js app | [`app/page.tsx`](../../app/page.tsx), [`app/api/`](../../app/api/) | Mount the editor and expose map configuration, assistant, and simulation endpoints. |
| Editor | [`web/MissionEditor.tsx`](../../web/MissionEditor.tsx), [`web/editor.ts`](../../web/editor.ts), [`web/mission-input.ts`](../../web/mission-input.ts) | Keep draft text and selection, turn valid inputs into a plan, and show review and preview. |
| Planner | [`src/index.ts`](../../src/index.ts), [`src/core.ts`](../../src/core.ts) | Validate route or orbit inputs and calculate waypoints and framing without a browser or server. |
| Assistant | [`src/agent-contract.ts`](../../src/agent-contract.ts), [`src/agent.ts`](../../src/agent.ts), [`web/server/`](../../web/server/) | Define request and change schemas, run bounded model turns, and return outcomes for client review. |
| Simulator | [`src/simulation-contract.ts`](../../src/simulation-contract.ts), [`web/server/simulation-bridge.ts`](../../web/server/simulation-bridge.ts), [`scripts/sim1_interactive.py`](../../scripts/sim1_interactive.py) | Transfer a route snapshot to a local simulator and return status and telemetry. |

## Data flow

1. The browser parses the draft and sends complete inputs to `planMission`.
   The map and read-only waypoint table display the calculated result. Draft
   storage and backup files store source inputs rather than calculated output.
2. If the assistant is configured, the browser sends a snapshot and binding
   to the authenticated server endpoint. The browser checks that the returned
   proposal still belongs to the current draft and recalculates it before the
   user can apply it.
3. If local simulation is enabled, the simulation client sends a separate
   route snapshot to the bridge. The browser displays bridge status
   and telemetry without replacing the editable route.

See [Waypoint planner](Waypoint-Planner.md), [Mission assistant](Mission-Assistant.md),
and [Simulation](Simulation.md) for the boundaries of each layer.

[Wiki home](Home.md)
