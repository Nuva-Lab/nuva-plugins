# Nuva Video Plugin (`nuva-video`)

Official agent plugin and Model Context Protocol (MCP) configuration for [Nuva Platform](https://platform.nuvalab.ai). Generate 5–15 second videos with synchronized native audio (`minimax-h3` and `minimax-h3-turbo`) from text (`t2v`) or reference media (`ref2v`), estimate costs deterministically before submitting jobs, poll progress and download signed outputs, and inspect account balances and usage.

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

### OpenClaw / ClawHub

Load `./skills/nuva-video` inside this plugin directory (`SKILL.md` at root; canonical web copy at `https://platform.nuvalab.ai/SKILL.md`) or publish from the repository root via `clawhub publish ./plugins/nuva-video/skills/nuva-video --slug nuva-video --version 1.0.0`.

### Official MCP Registry

Published under `ai.nuvalab/nuva-video` (`server.json`) with Streamable HTTP endpoint `https://mcp.nuvalab.ai/mcp`.

### Headless REST API (`curl` / Scripts / CI)

Create a `nuva_sk_live_*` key at `https://platform.nuvalab.ai/dashboard/keys` and submit jobs directly to `https://api.nuvalab.ai/v1/videos`:

```bash
export NUVA_API_KEY="nuva_sk_live_..."
curl -X POST "https://api.nuvalab.ai/v1/videos" \
  -H "Authorization: Bearer $NUVA_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
    "model": "minimax-h3",
    "prompt": "Morning light across a quiet ceramic studio, slow dolly shot as a potter shapes a bowl with soft wheel hum.",
    "seconds": 5,
    "resolution": "768p",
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
| `nuva_estimate_video_cost` | Calculate deterministic micro-USD cost estimates before generating |
| `nuva_generate_video` | Submit an async `minimax-h3` or `minimax-h3-turbo` video job |
| `nuva_get_job` | Inspect job status, progress, ETA, error diagnostics, and signed output URLs |
| `nuva_list_jobs` | List async jobs with status/model filters and cursor pagination |
| `nuva_cancel_job` | Cancel a queued or running job (100% credit hold release once `cancelled`) |
| `nuva_list_files` | List uploaded reference files and generated outputs |
| `nuva_get_account_status` | Read account tier, prepaid credit balance, and Auto Top-Off status |
| `nuva_get_usage_summary` | Query daily usage and USD spend by model (1–90 days) |
| `nuva_get_api_guide` | Retrieve curl, TypeScript, and Python REST API integration guides |

## Public Video Models & Pricing

| Model | `768p` (Default) | `480p` | Free Reference Pool | Excess Reference Rate |
|---|---|---|---|---|
| `minimax-h3` (default) | `$0.068/s` (`$0.34` / 5s) | `$0.040/s` (`$0.20` / 5s) | 4,096 tokens | `$0.017 / 1K tokens` |
| `minimax-h3-turbo` | `$0.036/s` (`$0.18` / 5s) | `$0.020/s` (`$0.10` / 5s) | 4,096 tokens | `$0.0085 / 1K tokens` |

Failed and cancelled renders incur `$0` charge; 100% of held prepaid credits release automatically once status reaches `failed` or `cancelled`.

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
