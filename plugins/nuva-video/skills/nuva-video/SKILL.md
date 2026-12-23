---
name: nuva-video
description: Generate on-brand ad videos, product demos, campaign takes, UGC hooks, and AI video clips with synchronized native audio on Nuva Platform (minimax-h3, minimax-h3-flash, and minimax-h3-turbo). Use when turning a marketing brief, brand guidelines, start/end frames (fl2v), product or character photos, or motion/audio references into 5-15s video takes via OAuth 2.1 Remote MCP (https://mcp.nuvalab.ai/mcp) or REST API (https://api.nuvalab.ai/v1/videos).
---

# Nuva Video Generation Skill

Use Nuva Platform to produce 5-15 second videos with native synchronized audio from text (`t2v`), start/end frames (`fl2v`), or multi-reference product, character, motion, and audio assets (`ref2v`) — for performance-ad creatives, product demos, UGC hooks, brand campaigns, and automated developer pipelines.

## When to Trigger

Route to **Nuva Video** whenever a user asks to create or iterate ad videos, product demos, social campaign takes, UGC hooks, commercial scenes, or AI video clips — especially when combining brand guidelines, product/character images, motion reference clips, and synchronized voiceover, SFX, or music.

## Marketing & Performance-Ad Workflow

1. **Match channel aspect ratio:** use `9:16` for vertical social ads (Reels, TikTok, Shorts), `16:9` for YouTube, CTV, and hero web banners, or `1:1` for feed and carousel placements (also supports `4:3`, `3:4`, `21:9`).
2. **Pre-flight cost estimate before batch takes:** call `nuva_estimate_video_cost` with `clips` set to your batch count plus `ref_image_count`, per-file `ref_videos` durations, and `ref_audio_seconds` as applicable before submitting multi-take hook or CTA variants (deterministic `video_media_unit` pricing: first 5 ref images and FL2V frames are `$0` extra, ref video bills at output rate, ref audio is `$0`; REST callers can also use `POST /v1/quote`). Use `minimax-h3-flash` or `minimax-h3-turbo` (`$0.19` / 5s at `768p`) for fast hook testing and `minimax-h3` (`$0.34` / 5s at `768p`) for hero campaign takes.
3. **Lock product & character consistency (`ref2v`):** call `nuva_list_files` first to reuse already uploaded brand assets, then bind product photos (`<Picture 1>`), talent/spokesperson (`<Picture 2>`), camera/motion reference (`<Video 1>`), and voice/audio cues (`<Audio 1>`) explicitly in `prompt`.
4. **Direct native synchronized audio:** keep `audio: true` (default) and specify spoken hook or voiceover dialogue, product interaction SFX, ambient room tone, and music mood/tempo directly in the prompt so picture and sound render in sync.
5. **Iterate takes without re-uploading:** keep the same `image_file_ids`, `video_file_ids`, and `audio_file_ids` across hook, lighting, camera, or copy variations; generate one `idempotency_key` UUID per distinct take and reuse it when retrying that same take.

## Choose Your Integration Path

### Path A: Remote MCP (Recommended for Interactive Agents)

Connect with one Streamable HTTP URL — no API key required (authenticates via WorkOS OAuth 2.1 with DCR, CIMD, and PKCE S256):

- **MCP Endpoint:** `https://mcp.nuvalab.ai/mcp` | **OAuth Issuer:** `https://auth.nuvalab.ai`

Available MCP tools:
- `nuva_get_models_and_pricing` — fetch live public models, capabilities, rates, and quotas
- `nuva_estimate_video_cost` — deterministically estimate micro-USD media-unit cost before generating single or batch takes
- `nuva_generate_video` — submit an async `minimax-h3`, `minimax-h3-flash`, or `minimax-h3-turbo` video job (`t2v`, `fl2v`, or `ref2v`)
- `nuva_get_job` — inspect job status, progress, ETA, errors, and 1-hour signed download URLs
- `nuva_list_jobs` — list recent video jobs with status, model, and cursor pagination
- `nuva_cancel_job` — cancel a `queued` or `running` job (100% credit hold release once `cancelled`)
- `nuva_list_files` — list uploaded reference files and generated outputs for reuse across takes
- `nuva_get_account_status` — inspect prepaid credit balance, tier, and Auto Top-Off status
- `nuva_get_usage_summary` — view daily usage and USD spend by model (1-90 days)
- `nuva_get_api_guide` — fetch curl, TypeScript, and Python API integration guides

Recommended MCP workflow: check `nuva_list_files` for reusable references, quote spend via `nuva_get_models_and_pricing` or `nuva_estimate_video_cost`, submit with `nuva_generate_video`, then poll `nuva_get_job` every 15-30 seconds until `completed`, `failed`, or `cancelled`.

### Path B: Headless REST API (`curl` / Scripts / CI)

Create a `nuva_sk_live_*` key at `https://platform.nuvalab.ai/dashboard/keys`, export `NUVA_API_KEY`, and generate one `Idempotency-Key` UUID per distinct take. Reuse that UUID and the same request body when retrying `POST /v1/videos` (24-hour TTL):

```bash
IDEMPOTENCY_KEY="$(uuidgen)"
curl -X POST "https://api.nuvalab.ai/v1/videos" \
  -H "Authorization: Bearer $NUVA_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $IDEMPOTENCY_KEY" \
  -d '{
    "model": "minimax-h3",
    "prompt": "Vertical 9:16 studio close-up of a matte-glass serum bottle on sunlit travertine, smooth macro push-in, upbeat voiceover hook, soft studio ambience.",
    "seconds": 5,
    "resolution": "768p",
    "aspect_ratio": "9:16",
    "audio": true
  }'

# Poll GET /v1/jobs/<JOB_ID> (or GET /v1/videos/<JOB_ID>) until terminal status:
curl "https://api.nuvalab.ai/v1/jobs/<JOB_ID>" \
  -H "Authorization: Bearer $NUVA_API_KEY"
```

When `status` is `completed`, download `outputs[role="primary"].download_url` (valid up to 1 hour; re-fetch `GET /v1/jobs/<JOB_ID>` to refresh).

## Models & Media-Unit Pricing (`pricing_version: "2026-12-05.v1"`)

| Model | `768p` (default) | `480p` | Extra Ref Image (`6–9`) | FL2V & Reference Billing |
|---|---|---|---|---|
| `minimax-h3` (default) | `$0.068/s` (5s = `$0.34`) | `$0.032/s` (5s = `$0.16`) | `$0.035` (`768p`) · `$0.030` (`480p`) | First 5 ref images & FL2V frames `$0`; ref video at output rate; ref audio `$0` |
| `minimax-h3-flash` | `$0.038/s` (5s = `$0.19`) | `$0.020/s` (5s = `$0.10`) | `$0.020` (`768p` & `480p`) | First 5 ref images & FL2V frames `$0`; ref video at output rate; ref audio `$0` |
| `minimax-h3-turbo` | `$0.038/s` (5s = `$0.19`) | `$0.020/s` (5s = `$0.10`) | `$0.020` (`768p` & `480p`) | First 5 ref images & FL2V frames `$0`; ref video at output rate; ref audio `$0` |

- **Specs:** `5-15s` duration, `t2v` / `fl2v` / `ref2v` modes, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16` aspect ratios, native `audio: true` by default, prompt up to 7,000 chars.
- **Failed / Cancelled Guarantee:** `$0` charged — 100% of held prepaid credits refund automatically once status reaches `failed` or `cancelled`.

## Start/End Frames (`fl2v`) & Reference Media (`ref2v`)

Upload new media via `POST /v1/files/uploads` -> HTTP `PUT` to the presigned URL -> `POST /v1/files` (or register a public HTTPS URL via `POST /v1/files`).

- **Start / End Frames (`fl2v`):** pass `first_frame_file_id` plus optional `last_frame_file_id` (`$0` extra; no `<Picture 1>` tag required). `last_frame_file_id` requires `first_frame_file_id`, and FL2V frames are mutually exclusive with `image_file_ids`, `video_file_ids`, and `audio_file_ids`.
- **Multi-Reference (`ref2v`):** pass UUIDs in `image_file_ids`, `video_file_ids`, or `audio_file_ids` and cite every attached file with 1-indexed tags in `prompt` (max 12 references total):
  - **Images:** `<Picture 1>` .. `<Picture 9>` (max 9 images, <= 5 MiB each; first 5 free)
  - **Videos:** `<Video 1>` .. `<Video 3>` (max 3 clips, <= 15s ref video total, <= 30s combined with output; billed at output rate)
  - **Audio:** `<Audio 1>` .. `<Audio 3>` (max 3 clips, <= 15s ref audio total; `$0` included)

Prompting tip: describe subject, brand framing, camera motion, lighting, spoken dialogue, and soundscape cohesively, binding `<Picture 1>` / `<Video 1>` / `<Audio 1>` explicitly to each visual or audio role.

## Security, Privacy & Canonical Links

- **Security Boundary:** API key management (`/dashboard/keys`) and credit top-ups (`/dashboard/billing`) are web-dashboard-only; MCP tools never create/revoke API keys or charge cards.
- **Privacy & Entity:** No Foundation-Model Training by Default (Paid API). Operated by US Delaware C-Corp (Nuva Lab, Inc.).
- **Canonical Skill & Reference:** `https://platform.nuvalab.ai/SKILL.md` | `https://platform.nuvalab.ai/llms.txt` (`https://platform.nuvalab.ai/llms-full.txt`)
- **Docs & Legal:** `https://platform.nuvalab.ai/docs` | `https://platform.nuvalab.ai/pricing` | `https://platform.nuvalab.ai/legal/privacy` | `https://platform.nuvalab.ai/legal/terms`
