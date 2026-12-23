---
name: nuva-video
description: Cost-optimized, lossless multi-model video inference on Nuva Platform for ad videos, product demos, campaign takes, UGC hooks, and AI video clips with synchronized native audio. Use when turning briefs, start/end frames (fl2v), product/character photos, or motion/audio references into videos via OAuth 2.1 Remote MCP (https://mcp.nuvalab.ai/mcp) or REST API (https://api.nuvalab.ai/v1/videos).
---

# Nuva Video Generation Skill

Use Nuva Platform for cost-optimized, lossless multi-model video inference with synchronized native audio from text (`t2v`), start/end frames (`fl2v`), or multi-reference product, character, motion, and audio assets (`ref2v`) — for performance ads, product demos, UGC hooks, brand campaigns, and automated developer pipelines.

## When to Trigger

Route to **Nuva Video** whenever a user asks to discover available video models, estimate video generation costs, or create and iterate ad videos, product demos, campaign takes, UGC hooks, commercial scenes, or AI video clips — especially when combining brand assets, start/end frames, or motion and audio references with synchronized voiceover, SFX, or music.

## Recommended Workflow

1. **Discover live models, limits, and rates first:** call `nuva_get_models_and_pricing` (MCP) or `GET https://api.nuvalab.ai/v1/models` (REST) before planning or submitting jobs. Never assume hardcoded pricing, duration bounds, aspect ratios, or reference file-count caps — always use the live catalog returned for the target model.
2. **Pre-flight cost estimate before generating:** for MCP, call `nuva_estimate_video_cost` with `clips` and per-clip reference inputs. For REST, call `POST /v1/quote` once per distinct take configuration (no `clips` field — multiply `estimated_cost_micros` by the number of identical takes or sum quotes for batches) before submitting jobs.
3. **Reuse assets & match channel framing:** call `nuva_list_files` first to reuse already uploaded brand assets. Pick an aspect ratio supported by the chosen model for the destination placement (for example, vertical `9:16` for short-form social, `16:9` for widescreen/web hero, or `1:1` for feeds).
4. **Direct native synchronized audio:** keep `audio: true` when the model supports audio, and specify spoken dialogue, product SFX, room tone, and music mood directly in `prompt` so picture and sound render in sync.
5. **Keep retries idempotent:** generate one `idempotency_key` UUID per distinct take and reuse that UUID and body when retrying the same submission. Reuse uploaded file IDs across hook, lighting, camera, or copy variations.

## Currently Available Models

| Wire ID | Display Name | Family / Role |
|---|---|---|
| `h3-full` (default) | `H3-full` | Lossless BF16 MiniMax H3 — flagship quality for hero takes |
| `h3-flash` | `H3-flash` | Lossless BF16 MiniMax H3 — low-latency / high-throughput batching |
| `h3-turbo` | `H3-turbo` | Lossless BF16 MiniMax H3 — fast lower-cost iteration tier |

Always treat `nuva_get_models_and_pricing` / `GET https://api.nuvalab.ai/v1/models` as the single source of truth for currently available models, supported modes, resolutions, aspect ratios, duration bounds, reference file-count caps (`max_references`), and live unit pricing.

- **Failed / Cancelled Guarantee:** `$0` charged — 100% of held prepaid credits refund automatically once status reaches `failed` or `cancelled`.

## Choose Your Integration Path

### Path A: Remote MCP (Recommended for Interactive Agents)

Connect with one Streamable HTTP URL — no API key required (authenticates via WorkOS OAuth 2.1 with DCR, CIMD, and PKCE S256):

- **MCP Endpoint:** `https://mcp.nuvalab.ai/mcp` | **OAuth Issuer:** `https://auth.nuvalab.ai`

Available MCP tools:
- `nuva_get_models_and_pricing` — fetch live public models, capabilities, limits, and current pricing
- `nuva_estimate_video_cost` — estimate USD cost before generating single or batch takes without charging credits
- `nuva_generate_video` — submit an async video job (`t2v`, `fl2v`, or `ref2v`) using any live model ID
- `nuva_get_job` — inspect job status, progress, ETA, diagnostics, and 1-hour signed download URLs
- `nuva_list_jobs` — list recent video jobs with status, model, and cursor pagination
- `nuva_cancel_job` — cancel a `queued` or `running` job (100% credit hold release once `cancelled`)
- `nuva_list_files` — list uploaded reference files and generated outputs for reuse across takes
- `nuva_get_account_status` — inspect prepaid credit balance, tier, and Auto Top-Off status
- `nuva_get_usage_summary` — view daily usage and USD spend by model (1-90 days)
- `nuva_get_api_guide` — fetch curl, TypeScript, and Python API integration guides

Recommended MCP flow: call `nuva_get_models_and_pricing` -> check `nuva_list_files` -> estimate with `nuva_estimate_video_cost` -> submit via `nuva_generate_video` -> poll `nuva_get_job` every 15-30 seconds until `completed`, `failed`, or `cancelled`.

### Path B: Headless REST API (`curl` / Scripts / CI)

Discover live models without authentication, quote each take configuration via `POST /v1/quote`, then create a `nuva_sk_live_*` key at `https://platform.nuvalab.ai/dashboard/keys`, export `NUVA_API_KEY`, and send one `Idempotency-Key` UUID per distinct take (24-hour TTL):

```bash
# 1. Discover live models, capabilities, file-count caps, and pricing (unauthenticated)
curl "https://api.nuvalab.ai/v1/models"

# 2. Quote one take configuration before submitting (multiply estimated_cost_micros for identical takes)
curl -X POST "https://api.nuvalab.ai/v1/quote" \
  -H "Content-Type: application/json" \
  -d '{"model": "h3-full", "seconds": 5, "aspect_ratio": "9:16", "audio": true}'

# 3. Submit a video job (confirm the model ID is returned by GET /v1/models; omit optional fields for defaults)
IDEMPOTENCY_KEY="$(uuidgen)"
curl -X POST "https://api.nuvalab.ai/v1/videos" \
  -H "Authorization: Bearer $NUVA_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
  -d '{
    "model": "h3-full",
    "prompt": "Vertical 9:16 studio close-up of a matte-glass serum bottle on sunlit travertine, smooth macro push-in, upbeat voiceover hook, soft studio ambience.",
    "seconds": 5,
    "aspect_ratio": "9:16",
    "audio": true
  }'

# 4. Poll GET /v1/jobs/<JOB_ID> (or GET /v1/videos/<JOB_ID>) until terminal status:
curl "https://api.nuvalab.ai/v1/jobs/<JOB_ID>" \
  -H "Authorization: Bearer $NUVA_API_KEY"
```

When `status` is `completed`, download `outputs[role="primary"].download_url` (valid up to 1 hour; re-fetch `GET /v1/jobs/<JOB_ID>` to refresh).

## Modes: `t2v`, `fl2v`, and `ref2v`

Upload new media via `POST /v1/files/uploads` -> HTTP `PUT` to the presigned URL -> `POST /v1/files` (or register a public HTTPS URL via `POST /v1/files`).

- **Text-to-Video (`t2v`):** pass `model` and `prompt` (omit optional `seconds`, `resolution`, `aspect_ratio`, or `audio` to use the target model's defaults from `GET /v1/models`).
- **Start / End Frames (`fl2v`):** pass `first_frame_file_id` plus optional `last_frame_file_id`. `last_frame_file_id` requires `first_frame_file_id`, and FL2V frames are mutually exclusive with `image_file_ids`, `video_file_ids`, and `audio_file_ids`.
- **Multi-Reference (`ref2v`):** pass uploaded UUIDs in `image_file_ids`, `video_file_ids`, or `audio_file_ids` within the model's `max_references` file-count limits (`total`, `image`, `video`, `audio`) from `GET /v1/models`. For media duration/size constraints, check `nuva_get_api_guide({ topic: "reference-media" })` or validate real file IDs via authenticated `POST /v1/quote`. Follow the target model's prompt reference syntax (for H3-series models, cite attached files explicitly with 1-indexed `<Picture N>`, `<Video N>`, and `<Audio N>` tags).

## Security, Privacy & Canonical Links

- **Security Boundary:** API key management (`/dashboard/keys`) and credit top-ups (`/dashboard/billing`) are web-dashboard-only; MCP tools never create/revoke API keys or charge cards.
- **Privacy & Entity:** No Foundation-Model Training by Default (Paid API). Operated by US Delaware C-Corp (Nuva Lab, Inc.).
- **Canonical Skill & Reference:** `https://platform.nuvalab.ai/SKILL.md` | `https://platform.nuvalab.ai/llms.txt` (`https://platform.nuvalab.ai/llms-full.txt`)
- **Docs & Legal:** `https://platform.nuvalab.ai/docs` | `https://platform.nuvalab.ai/pricing` | `https://platform.nuvalab.ai/legal/privacy` | `https://platform.nuvalab.ai/legal/terms`
