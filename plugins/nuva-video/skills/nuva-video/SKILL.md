---
name: nuva-video
description: Generate videos with synchronized native audio on Nuva Platform (minimax-h3 and minimax-h3-turbo). Supports text-to-video (t2v) and multi-reference video (ref2v) via OAuth 2.1 Remote MCP (https://mcp.nuvalab.ai/mcp) or REST API (https://api.nuvalab.ai/v1/videos).
---

# Nuva Video Generation Skill

Use Nuva Platform to generate 5-15 second videos with native synchronized audio from text (`t2v`) or uploaded reference images, videos, and audio (`ref2v`).

## Choose Your Integration Path

### Path A: Remote MCP (Recommended for Interactive Agents)

Connect with a single Streamable HTTP URL — no API key required (authenticates interactively via WorkOS OAuth 2.1 with DCR, CIMD, and PKCE S256):

- **MCP Endpoint:** `https://mcp.nuvalab.ai/mcp`
- **OAuth Issuer:** `https://auth.nuvalab.ai`

Available MCP tools:
- `nuva_get_models_and_pricing` — fetch live public models, capabilities, rates, and quotas
- `nuva_estimate_video_cost` — calculate exact micro-USD cost before generating
- `nuva_generate_video` — submit an async `minimax-h3` or `minimax-h3-turbo` video job
- `nuva_get_job` — inspect job status, progress, ETA, errors, and 1-hour signed download URLs
- `nuva_list_jobs` — list recent video jobs with status, model, and cursor pagination
- `nuva_cancel_job` — cancel a `queued` or `running` job (100% credit hold release once `cancelled`)
- `nuva_list_files` — list uploaded reference files and generated outputs
- `nuva_get_account_status` — inspect prepaid credit balance, tier, and Auto Top-Off status
- `nuva_get_usage_summary` — view daily usage and USD spend by model (1-90 days)
- `nuva_get_api_guide` — fetch curl, TypeScript, and Python API integration guides

Recommended MCP workflow: call `nuva_get_models_and_pricing` or `nuva_estimate_video_cost` first, submit with `nuva_generate_video`, then poll `nuva_get_job` every 5 seconds until `completed`, `failed`, or `cancelled`.

### Path B: Headless REST API (`curl` / Scripts / CI)

Create a `nuva_sk_live_*` key at `https://platform.nuvalab.ai/dashboard/keys`, export `NUVA_API_KEY`, and always pass a unique `Idempotency-Key` UUID on `POST /v1/videos` (24-hour TTL):

```bash
IDEMPOTENCY_KEY="$(uuidgen)"
curl -X POST "https://api.nuvalab.ai/v1/videos" \
  -H "Authorization: Bearer $NUVA_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
  -d '{
    "model": "minimax-h3",
    "prompt": "Warm sunrise over a coastal coffee bar, handheld 35mm camera gliding toward a freshly poured latte with soft cafe ambience.",
    "seconds": 5,
    "resolution": "768p",
    "aspect_ratio": "16:9",
    "audio": true
  }'

# Poll GET /v1/jobs/<JOB_ID> (or GET /v1/videos/<JOB_ID>) every 4-5s until terminal status:
curl "https://api.nuvalab.ai/v1/jobs/<JOB_ID>" \
  -H "Authorization: Bearer $NUVA_API_KEY"
```

When `status` is `completed`, download `outputs[role="primary"].download_url` (valid for up to 1 hour; re-fetch `GET /v1/jobs/<JOB_ID>` to refresh).

## Models & Token-Pool Pricing

| Model | `768p` (default) | `480p` | Free Ref Pool | Excess Ref Tokens |
|---|---|---|---|---|
| `minimax-h3` (default) | `$0.068/s` (5s = `$0.34`) | `$0.040/s` (5s = `$0.20`) | 4,096 tokens | `$0.017 / 1K` |
| `minimax-h3-turbo` | `$0.036/s` (5s = `$0.18`) | `$0.020/s` (5s = `$0.10`) | 4,096 tokens | `$0.0085 / 1K` |

- **Specs:** `5-15s` duration, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16` aspect ratios, native `audio: true` by default, prompt up to 7,000 chars.
- **Failed / Cancelled Guarantee:** `$0` charged — 100% of held prepaid credits refund automatically once status reaches `failed` or `cancelled`.

## Reference Media (`ref2v`) & Prompt Tags

Upload reference files via `POST /v1/files/uploads` -> HTTP `PUT` to the presigned upload URL -> `POST /v1/files` (or register a public HTTPS URL directly via `POST /v1/files`). Pass the returned file UUIDs in `image_file_ids`, `video_file_ids`, or `audio_file_ids`, and cite them with 1-indexed placeholders in `prompt`:

- **Images:** `<Picture 1>` .. `<Picture 9>` (max 9 images, <= 5 MiB each)
- **Videos:** `<Video 1>` .. `<Video 3>` (max 3 clips, <= 15s ref video total, <= 30s combined with output)
- **Audio:** `<Audio 1>` .. `<Audio 3>` (max 3 clips, 80 tokens/s)
- **Total Cap:** max 12 references per request

Prompting tip: describe subject, camera motion, lighting, and soundscape in one cohesive paragraph, referencing `<Picture 1>` / `<Video 1>` / `<Audio 1>` explicitly where each asset should appear or sound.

## Security, Privacy & Canonical Links

- **Security Boundary:** API key management (`/dashboard/keys`) and credit top-ups (`/dashboard/billing`) are web-dashboard-only; MCP tools never create/revoke API keys or charge cards.
- **Privacy & Entity:** No Foundation-Model Training by Default (Paid API). Operated by US Delaware C-Corp (Nuva Lab, Inc.).
- **Canonical Skill:** `https://platform.nuvalab.ai/SKILL.md`
- **LLM Reference:** `https://platform.nuvalab.ai/llms.txt` (`https://platform.nuvalab.ai/llms-full.txt`)
- **Docs & Legal:** `https://platform.nuvalab.ai/docs` | `https://platform.nuvalab.ai/pricing` | `https://platform.nuvalab.ai/legal/privacy` | `https://platform.nuvalab.ai/legal/terms`
