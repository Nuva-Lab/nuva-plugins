---
name: cinematography
description: Direct camera choreography, lighting, multi-beat shot transitions, start/end-frame (fl2v) animation, and synchronized dialogue, foley, and ambience prompts on Nuva Platform. Use when composing cinematic shots, animating keyframes, or designing audiovisual timing via MCP. Do not use for non-video prose, static photography editing, or NLE timeline export scripts.
---

# Cinematography & Keyframe Direction Skill

Use this skill to craft shot-level prompts, control start-to-end frame transitions (`fl2v`), and coordinate camera movement, lighting, and synchronized native sound when generating video on Nuva Platform.

## When to Use / When Not to Use

- **Use for:** camera choreography, multi-beat scene direction, lighting and lens mood, `fl2v` keyframe-to-keyframe transitions, and tightly timed dialogue/foley/ambience prompts.
- **Do not use for:** still image generation, audio-only mixing, editing local video files with FFmpeg, or unrelated creative writing.

## Step-by-Step Direction Workflow

1. **Check live model capabilities:** call `nuva_get_models_and_pricing` to verify supported modes (`t2v`, `fl2v`, `ref2v`), duration bounds, aspect ratios, resolution options, and audio support for the target model (such as `h3-full`, `h3-flash`, or `h3-turbo`).
2. **Locate uploaded keyframes (for `fl2v`):** call `nuva_list_files` to retrieve UUIDs for existing start and end frames before asking the user to re-upload.
3. **Estimate cost before rendering:** call `nuva_estimate_video_cost` with `model`, `duration_seconds`, and `resolution` to preview USD spend prior to submission (FL2V start/end frames add `$0` extra; do not pass frame file IDs or `ref_image_count` for FL2V).
4. **Submit with clean mode separation:** for prompt-only or estimate-only requests, stop after the draft or quote; call `nuva_generate_video` or `nuva_cancel_job` only when the user asks to render or cancel. In `fl2v` mode, pass `first_frame_file_id` and optional `last_frame_file_id` (`last_frame_file_id` requires `first_frame_file_id`, and FL2V frames are mutually exclusive with `image_file_ids`, `video_file_ids`, and `audio_file_ids`). Reuse one `idempotency_key` UUID when retrying the same shot.
5. **Monitor and refine:** poll `nuva_get_job` every 15–30 seconds until terminal status (`completed`, `failed`, or `cancelled`), or inspect recent takes with `nuva_list_jobs`. Cancel superseded jobs with `nuva_cancel_job`.

## Shot-Design Structure

Write prompts as concrete, observable visual and sonic direction rather than vague adjectives:

- **Framing & lens feel:** specify shot size (extreme close-up, medium, wide establishing), angle (low-angle, eye-level, top-down), and depth of field (shallow bokeh vs. deep focus).
- **Camera movement:** use one clear primary move per beat (e.g., slow dolly-in, locked-off tripod, lateral tracking shot, whip pan, crane rise, handheld follow). Avoid stacking contradictory moves in a single short clip.
- **Lighting & palette:** describe light source direction, softness, color temperature, and contrast (e.g., warm late-afternoon window key with cool shadow fill, overcast diffused daylight, sodium streetlight reflections).
- **Temporal beats:** divide the clip chronologically (for example, opening beat, midpoint reveal or action turn, settling final composition) so motion stays paced to the chosen duration.

## `fl2v` Start / End-Frame Transitions

- **Opening frame only (`first_frame_file_id`):** describe how the scene comes alive immediately after frame 0 — subject motion, wind/particles, camera departure, and sound onset.
- **Start + end frames (`first_frame_file_id` + `last_frame_file_id`):** describe the physical path, camera trajectory, and lighting shift that bridges the first frame cleanly into the last frame without teleporting objects or changing subject geometry unexpectedly.

## Synchronized Audio Direction

Keep `audio: true` when supported by the target model and layer sound explicitly:

- **Dialogue:** place exact spoken words in quotes with delivery cues (whispered, brisk, deadpan, off-screen narrator).
- **Foley & SFX:** tie specific sounds to visible actions (ceramic cup touching wood, fabric rustle, footsteps on wet gravel, shutter click).
- **Ambience & music:** note room tone or outdoor environment plus subtle score instrumentation and tempo if desired.

## Example `fl2v` Direction Prompt

```text
Smooth, slow dolly-in bridging the opening wide frame into the closing hero shot.
Beat 1 (0-2s): Cool overcast dawn fills the courtyard as gentle wind stirs wet leaves and distant city traffic murmurs softly.
Beat 2 (2-5s): Camera glides past stone pillars while warm interior lamps flicker on inside the archway, gravel crunching beneath footsteps.
Audio: natural courtyard ambience, subtle wind through foliage, soft footsteps, and a sparse low cello note fading out as the frame settles.
```

## Reference & Limits

- Failed and cancelled renders incur `$0` charge; held prepaid credits release once status reaches `failed` or `cancelled`.
- Paid API defaults to No Foundation-Model Training by Default (Paid API).
- Retrieve completed signed MP4 URLs from `nuva_get_job` (valid up to 1 hour; call `nuva_get_job` again to refresh).
- Call `nuva_get_api_guide` for parameter schemas and `fl2v` REST examples, or inspect `https://platform.nuvalab.ai/SKILL.md`.
