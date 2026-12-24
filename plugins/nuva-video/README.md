# Video by Nuva Plugin (`nuva-video`)

Official agent plugin and Model Context Protocol (MCP) configuration for [Nuva Platform](https://platform.nuvalab.ai). Multi-model video generation with synchronized native audio (`h3-full`, `h3-flash`, and `h3-turbo`) — generate videos from text (`t2v`), start/end frames (`fl2v`), or multi-reference product, character, motion, and audio assets (`ref2v`), discover live capabilities and pricing via `nuva_get_models_and_pricing` / `GET /v1/models`, estimate costs before submitting jobs, poll progress and download signed outputs, and inspect account balances and usage.

## Installation

### Claude Code

Add the Nuva Lab self-hosted marketplace and install `nuva-video`:

```bash
/plugin marketplace add Nuva-Lab/nuva-plugins
/plugin install nuva-video@nuva-lab
```

Or register the Remote MCP server directly:

```bash
claude mcp add --transport http nuva https://mcp.nuvalab.ai/mcp
claude mcp login nuva
```

### OpenAI Codex

Add the Nuva Lab Codex marketplace:

```bash
codex plugin marketplace add Nuva-Lab/nuva-plugins
codex plugin add nuva-video@nuva-lab
```

Or connect the Remote MCP server directly:

```bash
codex mcp add nuva --url https://mcp.nuvalab.ai/mcp
codex mcp login nuva
```

### Cursor

Install from the Cursor Plugin Marketplace (`.cursor-plugin/plugin.json`) or add the server to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "nuva": {
      "url": "https://mcp.nuvalab.ai/mcp"
    }
  }
}
```

### skills.sh

```bash
npx skills add Nuva-Lab/nuva-plugins --skill nuva-video
```

### OpenClaw / ClawHub

Load `./skills/nuva-video` inside this plugin directory (`SKILL.md` at root; canonical web copy at `https://platform.nuvalab.ai/SKILL.md`) or publish from the repository root via `clawhub publish ./plugins/nuva-video/skills/nuva-video --slug nuva-video --version 1.2.1`. Focused creator skills are also bundled under `./skills/commercial-video`, `./skills/cinematography`, and `./skills/character-motion`.

### Official MCP Registry

Published under `ai.nuvalab/nuva-video` (`server.json`) with Streamable HTTP endpoint `https://mcp.nuvalab.ai/mcp`.

### Headless REST API (`curl` / Scripts / CI)

Discover live models without authentication, then create a `nuva_sk_live_*` key at `https://platform.nuvalab.ai/dashboard/keys` and submit jobs directly to `https://api.nuvalab.ai/v1/videos`:

```bash
# Discover live models, capabilities, limits, and pricing (unauthenticated)
curl "https://api.nuvalab.ai/v1/models"

export NUVA_API_KEY="nuva_sk_live_..."
IDEMPOTENCY_KEY="$(uuidgen)" # reuse this UUID and body when retrying the same take
curl -X POST "https://api.nuvalab.ai/v1/videos" \
  -H "Authorization: Bearer $NUVA_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
  -d '{
    "model": "h3-full",
    "prompt": "Morning light across a quiet ceramic studio, slow dolly shot as a potter shapes a bowl with soft wheel hum.",
    "seconds": 5,
    "aspect_ratio": "16:9",
    "audio": true
  }'
```

## Authentication & Security Boundary

- **Remote MCP (`https://mcp.nuvalab.ai/mcp`):** Uses interactive WorkOS OAuth 2.1 (`https://auth.nuvalab.ai`) with Dynamic Client Registration (DCR), Client ID Metadata Documents (CIMD), and PKCE S256. No static API keys or credentials are bundled in this plugin.
- **Web-Only Account Controls:** API key creation/revocation (`https://platform.nuvalab.ai/dashboard/keys`) and credit top-ups (`https://platform.nuvalab.ai/dashboard/billing`) are restricted to signed-in web sessions and cannot be performed through MCP tools.

## MCP Tools

| Tool | Purpose |
|---|---|
| `nuva_get_models_and_pricing` | Fetch live public models, capabilities, rates, and quotas |
| `nuva_estimate_video_cost` | Deterministically estimate micro-USD media-unit costs before generating single or batch takes |
| `nuva_generate_video` | Submit an async video job (`t2v`, `fl2v`, or `ref2v`) using `h3-full`, `h3-flash`, `h3-turbo`, or any live model ID from `nuva_get_models_and_pricing` |
| `nuva_get_job` | Inspect job status, progress, ETA, error diagnostics, and signed output URLs |
| `nuva_list_jobs` | List async jobs with status/model filters and cursor pagination |
| `nuva_cancel_job` | Cancel a queued or running job (100% credit hold release once `cancelled`) |
| `nuva_list_files` | List uploaded reference files and generated outputs |
| `nuva_get_account_status` | Read account tier, prepaid credit balance, and Auto Top-Off status |
| `nuva_get_usage_summary` | Query daily usage and USD spend by model (1–90 days) |
| `nuva_get_api_guide` | Retrieve curl, TypeScript, and Python REST API integration guides |

## Currently Available Models

| Wire ID | Display Name | Family / Role |
|---|---|---|
| `h3-full` (default) | `H3-full` | BF16 MiniMax H3 — default tier for hero takes |
| `h3-flash` | `H3-flash` | BF16 MiniMax H3 — batch generation tier |
| `h3-turbo` | `H3-turbo` | BF16 MiniMax H3 — iteration tier |

Always query `nuva_get_models_and_pricing` (MCP) or `GET https://api.nuvalab.ai/v1/models` (REST) for the live model catalog, supported modes (`t2v`, `fl2v`, `ref2v`), resolutions, aspect ratios, duration bounds, reference limits, and current unit pricing. Use `nuva_estimate_video_cost` / `POST /v1/quote` for pre-flight USD estimates. Failed and cancelled renders incur `$0` charge; 100% of held prepaid credits release automatically once status reaches `failed` or `cancelled`.

## Privacy, Legal & Links

- **Data Policy:** No Foundation-Model Training by Default (Paid API).
- **Corporate Entity:** US Delaware C-Corp (Nuva Lab, Inc.).
- **Documentation:** [API Docs](https://platform.nuvalab.ai/docs) · [Pricing](https://platform.nuvalab.ai/pricing) · [SKILL.md](https://platform.nuvalab.ai/SKILL.md) · [llms.txt](https://platform.nuvalab.ai/llms.txt) · [OpenAPI 3.1](https://api.nuvalab.ai/openapi.platform.json)
- **Legal & Support:** [Privacy Policy](https://platform.nuvalab.ai/legal/privacy) · [Terms of Service](https://platform.nuvalab.ai/legal/terms) · `support@nuvalab.ai`

## Validation & Packaging

Run from the `Nuva-Lab/nuva-plugins` repository root:

```bash
node scripts/validate-plugin.mjs
node scripts/build-openai-zip.mjs
```

## License

MIT — see [LICENSE](./LICENSE).
