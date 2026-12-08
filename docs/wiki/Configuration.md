# Configuration

Use `.env.local` for local Next.js configuration. The root
[`.env.example`](../../.env.example) lists the assistant variables. Do not
commit secrets or use `NEXT_PUBLIC_` for the assistant password, secret,
bearer token, or model provider keys.

## Map

| Setting | Behavior |
| --- | --- |
| `DRONE_MAP_MODE=local` | Uses the credential-free local map. |
| `DRONE_MAP_MODE=provider` or unset | Uses MapTiler if `MAPTILER_API_KEY` is set. |
| `MAPTILER_API_KEY` | Read by [`/api/map-config`](../../app/api/map-config/route.ts). The returned style URL contains the key for browser tile loading, so use a key suitable for browser use. |

In provider mode without a key, the editor disables adding waypoints on the
map; you can still import, edit, preview, and save a route.

## Mission assistant

| Setting | Behavior |
| --- | --- |
| `AGENT_LOGIN_PASSWORD` | Browser assistant sign-in password, 12–256 characters. |
| `AGENT_SESSION_SECRET` | Server-side session signing secret, at least 32 characters. |
| `AGENT_ALLOWED_ORIGIN` | Exact browser origin, such as `http://localhost:3000` for local use. Deployment requires HTTPS; only loopback origins can use HTTP. |
| `AGENT_MODEL_PROVIDER` | Defaults to `openai`; set to `openrouter` for OpenRouter. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Required for OpenAI. Set an explicit model. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Key required for OpenRouter. The model defaults to `openrouter/free`; explicit IDs must also be free (ending in `:free`). |
| `AGENT_API_TOKEN` | Bearer token for private clients of `POST /api/chat`, not used by the browser assistant. |

Manual editing works without assistant configuration. See the
[README endpoint reference](../../README.md#private-chat-endpoint) for session,
retry, and single-process deployment requirements.

## Simulation

| Setting | Behavior |
| --- | --- |
| `ENABLE_SIMULATION_BRIDGE=1` | Enables the Docker-backed bridge in the development server. It remains disabled in production. |
| `SIMULATION_ENGINE=gazebo` | Selects Gazebo; otherwise the bridge uses SIH. |
| `SIMULATION_SCENERY=real` | Opts into flat satellite imagery for Gazebo if a tile source is available. The default is synthetic block scenery. |

See [Simulation](Simulation.md) for the local workflow and the
[simulation guide](../SIMULATION.md) for provider options and troubleshooting.

[Wiki home](Home.md)
