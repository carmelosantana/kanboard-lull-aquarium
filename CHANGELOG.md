# Changelog

All notable changes to Lull Aquarium are documented here.
This project follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## 0.1.0 — 2026-12-23

### Added
- The Aquarium screensaver for Lull (addon contract 1): five procedural species with boids schooling
  and vertex-shader tail flex, drawn instanced; sand, rocks, kelp, caustics, god rays, bubbles, depth
  fog and camera drift.
- Quality tiers and a reduced-motion mode.
- `spec.json` for Lull's eval harness.
- Four more entries from Lull's Eval v2 (2026-12-23), one per model, in the `aquarium` collection: Astra, Fable, GLM
  and Muse. Each ships the exact file the judges scored, with a `meta.json` for Lull's info card.

### Fixed
- The high tier no longer asks for MSAA, which made same-seed frames differ by a few pixels between
  runs on a real GPU and failed Lull's `deterministic` check intermittently.
