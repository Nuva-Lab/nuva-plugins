---
name: commercial-video
description: Plan and generate product ads, e-commerce demos, UGC hooks, and short-form social reels (9:16, 16:9, 1:1) with synchronized native audio on Nuva Platform. Use when creating marketing creatives, batch hook or CTA variations, or channel-ready ad takes via MCP. Do not use for static image editing, ad-account bidding, or unrelated copywriting.
---

# Commercial Video Skill

Use this skill to turn a product brief, SKU photo, or ad script into commercial video creatives with synchronized voiceover, sound effects, and background music via Nuva Platform MCP tools.

## When to Use / When Not to Use

- **Use for:** product demos, e-commerce listings, paid-social ads (Reels, TikTok, Shorts), UGC-style hooks, launch teasers, and multi-take hook/CTA batches.
- **Do not use for:** static banners or image resizing, ad-spend/campaign bid management, or tasks that do not generate video.

## Step-by-Step Commercial Workflow

1. **Discover live models and limits:** call `nuva_get_models_and_pricing` before selecting a model, resolution, duration, or reference count. Use the returned live catalog (for example `h3-full` for hero takes, `h3-flash` for batch generation, or `h3-turbo` for iteration) rather than hardcoded specs.
2. **Match placement aspect ratio:** pick a supported aspect ratio from the target model:
   - `9:16` for vertical social feeds (Reels, TikTok, Shorts)
   - `16:9` for web hero banners, YouTube, and widescreen placements
   - `1:1` for square feeds and carousels
3. **Reuse existing brand assets:** call `nuva_list_files` first so uploaded product photos, presenter portraits, logos, and reference clips are reused instead of re-uploaded.
4. **Estimate batch cost pre-flight:** call `nuva_estimate_video_cost` with `clips` equal to the number of identical takes and include each take's reference counts/durations (`ref_image_count`, `ref_video_seconds` or `ref_videos`, `ref_audio_seconds`). Because `clips` multiplies a single configuration, quote heterogeneous pacing or reference variants (e.g., 5s vs 10s takes) separately and sum the totals. Confirm the estimated USD total fits the user's budget (`nuva_get_account_status` shows live balance).
5. **Direct synchronized ad audio:** keep `audio: true` when supported by the model, and write spoken hooks, product interaction sounds, room tone, and music mood directly into `prompt` so visuals and audio render together.
6. **Submit and track jobs:** for prompt-only or estimate-only requests, stop after the draft or quote; call `nuva_generate_video` or `nuva_cancel_job` only when the user asks to render or cancel. Pass one unique `idempotency_key` UUID per distinct take (reusing the same key and body on retries), poll `nuva_get_job` every 15–30 seconds until `completed`, `failed`, or `cancelled`, and call `nuva_cancel_job` to stop an unneeded `queued` or `running` take.

## Structuring High-Clarity Ad Prompts

Include these concrete elements in each take prompt:

- **Opening hook (0–2s):** state the immediate visual action and first spoken line or sound cue.
- **Product framing:** describe packaging material, label placement, surface, lighting, and hero angle.
- **Demonstration beat:** specify hand or product movement and camera path (e.g., macro push-in, tabletop orbit, handheld reveal).
- **Audio & voiceover:** quote short spoken dialogue verbatim and specify ambience and music style/tempo.
- **Closing frame (final 1–2s):** settle on a clean product hero composition suitable for optional editor end-cards or captions.

## Multi-Take Batch Pattern

For hook or CTA testing, keep the core product setup, lighting, and uploaded reference file IDs constant while varying one element per take:

- **Hook variant:** swap the opening 2-second visual or spoken question across takes.
- **Angle variant:** test close-up tabletop demo vs. presenter handheld framing.
- **Pacing variant:** compare tight 5-second cutdowns against longer story beats allowed by the model's duration range.

Generate each take with its own `idempotency_key`, check progress with `nuva_list_jobs`, and inspect completed outputs using `nuva_get_job` (signed download URLs remain valid for up to 1 hour; re-fetch `nuva_get_job` to refresh).

## Example `ref2v` Prompt Template (1 product image = `image_file_ids[0]`)

For pure text-to-video (`t2v`) with no uploaded image, omit `<Picture 1>` and describe the product directly.

```text
Vertical 9:16 handheld product ad on a sunlit travertine kitchen counter.
Opening hook (0-2s): <Picture 1> matte-glass vitamin C serum drops catch bright morning light as a presenter smiles toward camera and says, "Glow starts in five seconds."
Demo (2-4s): Smooth push-in as one amber drop lands cleanly on the back of a hand; crisp glass-dropper click and soft linen rustle.
Close (4-5s): Hold on <Picture 1> upright beside sliced citrus with upbeat acoustic guitar pulse and clean room tone.
```

## Safety, Privacy & Cost Controls

- Failed and cancelled renders incur `$0` charge; held prepaid credits release once status reaches `failed` or `cancelled`.
- Paid API defaults to No Foundation-Model Training by Default (Paid API).
- API key creation and credit top-ups stay strictly in the signed-in web dashboard (`https://platform.nuvalab.ai/dashboard/keys` and `/dashboard/billing`).
- For full live tool specs and REST examples, call `nuva_get_api_guide` or inspect `https://platform.nuvalab.ai/SKILL.md`.
