---
name: character-motion
description: Keep characters, products, and scenes consistent across shots using multi-reference (ref2v) image, video, and audio inputs (<Picture N>, <Video N>, <Audio N>) on Nuva Platform. Use for character swaps, motion and expression transfer, and reusable cast or prop continuity via MCP. Do not use for pure text-to-video briefs with no reference assets or for local video editing.
---

# Character & Motion Continuity Skill

Use this skill to bind uploaded character, product, environment, motion, and voice/audio references into multi-reference (`ref2v`) video generations on Nuva Platform so identity and motion carry cleanly across shots.

## When to Use / When Not to Use

- **Use for:** consistent characters or spokespersons across multiple shots, product placement with exact SKU references, character swaps guided by a source video, motion or expression transfer from a reference clip, and voice/audio-conditioned takes.
- **Do not use for:** pure `t2v` shots without reference files, `fl2v` start/end-frame interpolation (use `cinematography` instead), or offline image/video editing scripts.

## Step-by-Step `ref2v` Workflow

1. **Discover live `ref2v` limits:** call `nuva_get_models_and_pricing` to confirm the target model supports `ref2v` and read its live `max_references` file-count caps (`total`, `image`, `video`, `audio`). For duration and file-size details, call `nuva_get_api_guide` with `topic: "reference-media"`.
2. **Inventory uploaded references:** call `nuva_list_files` first to collect existing file UUIDs for characters, products, backdrops, motion clips, and audio cues. Check each video and audio file's `duration_ms` against the current H3 per-file minimum (`>= 2,000 ms` / 2s each) and ask for a replacement before quoting or submitting if a clip is too short. Reuse file IDs across shots so repeated generations stay consistent without re-uploading.
3. **Quote before submitting:** call `nuva_estimate_video_cost` with `model`, `duration_seconds`, `resolution`, and reference counts/durations (`ref_image_count`, `ref_video_seconds` or `ref_videos`, `ref_audio_seconds` — not file UUIDs) to preview the pre-flight USD cost estimate before rendering.
4. **Submit with explicit reference binding:** for prompt-only or estimate-only requests, stop after the draft or quote; call `nuva_generate_video` or `nuva_cancel_job` only when the user asks to render or cancel. Pass `image_file_ids`, `video_file_ids`, and/or `audio_file_ids` (never combine with FL2V `first_frame_file_id` / `last_frame_file_id`). Use one `idempotency_key` UUID per distinct shot and reuse it on retries.
5. **Track and verify:** poll `nuva_get_job` every 15–30 seconds until `completed`, `failed`, or `cancelled`. Review `nuva_list_jobs` for multi-shot sequences and call `nuva_cancel_job` to abort unneeded runs.

## Explicit Tag Binding (1-Indexed)

For H3-series models (such as `h3-full`, `h3-flash`, and `h3-turbo`), bind every attached file in `prompt` using 1-indexed tags matching the order of IDs in each array:

- **`<Picture 1>`, `<Picture 2>`, ...** — maps 1:1 to `image_file_ids` (character identity, wardrobe, product geometry, or environment reference).
- **`<Video 1>`, `<Video 2>`, ...** — maps 1:1 to `video_file_ids` (motion path, pacing, choreography, gesture, or camera movement reference).
- **`<Audio 1>`, `<Audio 2>`, ...** — maps 1:1 to `audio_file_ids` (spoken rhythm, vocal timbre cue, SFX timing, or music beat reference).

Always state **what to keep** from each reference and **what to override**:

- **Character consistency across shots:** bind the subject's face, hair, and outfit to `<Picture 1>`, the location or props to `<Picture 2>`, and describe the new camera angle, action, lighting, and spoken dialogue explicitly.
- **Character swap onto motion clip:** bind the replacement subject's appearance to `<Picture 1>` and take body posture, timing, and camera movement from `<Video 1>`. Explicitly state that `<Picture 1>` replaces the original performer in `<Video 1>` while keeping `<Video 1>`'s motion cadence (and specify whether to keep `<Video 1>`'s background or replace it with `<Picture 2>`).
- **Expression & gesture transfer:** state which micro-expressions, head turns, or hand gestures transfer from `<Video 1>` onto the character defined by `<Picture 1>`, avoiding contradictory action descriptions.

## Continuity Checklist

- Keep every referenced file ID array order aligned with the `<Picture N>` / `<Video N>` / `<Audio N>` numbers in `prompt`.
- Do not exceed the target model's `max_references` caps returned by `nuva_get_models_and_pricing`.
- Carry identical `<Picture 1>` / `<Picture 2>` anchors and lighting/wardrobe wording across sequential shots in a scene.
- Keep `audio: true` when synchronized speech, footsteps, or music cues are part of the shot, and inspect completed outputs via `nuva_get_job` (signed URLs valid up to 1 hour).

## Example `ref2v` Prompt (Character + Motion Swap)

```text
Replace the performer in <Video 1> with the character from <Picture 1> (keep <Picture 1>'s face, hair, and red coat unchanged).
Follow <Video 1>'s exact walking cadence, shoulder turn, waving hand gesture, and lateral tracking camera path.
Place the scene in the bright studio backdrop shown in <Picture 2> with soft diffused overhead lighting.
Audio: keep natural footsteps and coat fabric rustle synchronized with <Video 1>'s movement, plus clean studio room tone.
```

## Privacy & Support

- Failed and cancelled jobs incur `$0` charge; held prepaid credits release once status reaches `failed` or `cancelled`.
- Paid API defaults to No Foundation-Model Training by Default (Paid API).
- For full `POST /v1/files` upload and `ref2v` REST examples, call `nuva_get_api_guide` or see `https://platform.nuvalab.ai/SKILL.md`.
