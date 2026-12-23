# Nuva Lab Plugins (`Nuva-Lab/nuva-plugins`)

Official multi-plugin marketplace repository for [Nuva Platform](https://platform.nuvalab.ai). Add this marketplace once in Claude Code or OpenAI Codex to install official Nuva Lab agent plugins backed by OAuth 2.1 Remote MCP.

## Quick Install

### Claude Code

```bash
/plugin marketplace add Nuva-Lab/nuva-plugins
/plugin install nuva-video@nuva-lab
```

### OpenAI Codex

```bash
codex plugin marketplace add Nuva-Lab/nuva-plugins
codex plugin add nuva-video@nuva-lab
```

## Available Plugins

| Plugin | Directory | MCP Endpoint | Summary |
|---|---|---|---|
| [`nuva-video`](./plugins/nuva-video) | `plugins/nuva-video/` | `https://mcp.nuvalab.ai/mcp` | Generate 5–15 second on-brand ad videos, product demos, UGC hooks, campaign takes, and AI video clips with synchronized native audio (`minimax-h3`, `minimax-h3-flash`, and `minimax-h3-turbo`) from text (`t2v`), start/end frames (`fl2v`), or multi-reference media (`ref2v`), estimate clip and batch costs deterministically, monitor async jobs, and inspect usage. |

See [`plugins/nuva-video/README.md`](./plugins/nuva-video/README.md) for direct Remote MCP setup (Claude Code, Codex, Cursor), ClawHub / OpenClaw skill usage, Official MCP Registry metadata, REST API examples, and the complete tool and pricing reference.

## Authentication & Security Boundary

- **Interactive OAuth 2.1:** Hosted MCP endpoints authenticate interactively via WorkOS OAuth 2.1 (`https://auth.nuvalab.ai`) with Dynamic Client Registration (DCR), Client ID Metadata Documents (CIMD), and PKCE S256. No static API keys or credentials are bundled in this repository.
- **Web-Only Account Controls:** API key creation/revocation (`https://platform.nuvalab.ai/dashboard/keys`) and credit top-ups (`https://platform.nuvalab.ai/dashboard/billing`) stay strictly in signed-in web dashboard sessions.

## Validation & Packaging

Run from the repository root (requires Node.js 20+, zero external dependencies):

```bash
node scripts/validate-plugin.mjs
node scripts/build-openai-zip.mjs
```

- `scripts/validate-plugin.mjs` validates root Claude, Codex, and Cursor marketplace manifests, every manifest and asset under `plugins/nuva-video/`, public-repo hygiene checks, deterministic OpenAI ZIP packaging, and local `claude` / `codex` CLI checks when installed.
- `scripts/build-openai-zip.mjs` builds `dist/nuva-video-openai-plugin.zip` from `plugins/nuva-video/` for the OpenAI Universal Plugin Directory.

## Privacy, Legal & Links

- **Data Policy:** No Foundation-Model Training by Default (Paid API).
- **Corporate Entity:** US Delaware C-Corp (Nuva Lab, Inc.).
- **Documentation:** [API Docs](https://platform.nuvalab.ai/docs) · [Pricing](https://platform.nuvalab.ai/pricing) · [SKILL.md](https://platform.nuvalab.ai/SKILL.md) · [llms.txt](https://platform.nuvalab.ai/llms.txt) · [OpenAPI 3.1](https://api.nuvalab.ai/openapi.platform.json)
- **Legal & Support:** [Privacy Policy](https://platform.nuvalab.ai/legal/privacy) · [Terms of Service](https://platform.nuvalab.ai/legal/terms) · `support@nuvalab.ai`

## License

MIT — see [LICENSE](./LICENSE).
