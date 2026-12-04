# DRIFT // Gamification & Social Layer — design notes

**Status:** brainstorming decisions (2026-12-04)  
**Branch:** `system-mode`  
**Context:** Phase 1 complete (star as Body + Plummer gravity). Phase 2 next (Δv/propellant + instrument cluster).  
This document captures the gamification ideas explored and the directions decided. It is additive to the existing design specs; it does not change physics, conservation, or the discoverable-universe premise. The local AI will integrate concrete pieces into the phase ladder and rework related docs.

Core design laws remain non-negotiable (from `DRIFT-SYSTEM-DESIGN.md`):
1. The universe is discoverable, not declared. Instruments have error; the logbook holds the player's fitted numbers.
2. Δv is the score. Every goal is reachable with roughly one tank if planned, nowhere near enough if not.
3. Every number in the logbook has a real-world twin.

The social and progression layer must respect these. No ground-truth reads by anything diegetic. Ghosts and claims are clients of the same noisy instrument stream.

## 1. Ideas explored and liked

Lightweight / high-leverage (strongest interest):
- **Naming rights + first-to-measure on a seed.** First valid (or first PRECISION) claim on a body/measurement type gets the provisional designation or discoverer credit. Others on the same seed see the name and who claimed it. Pure scientific priority, no combat.
- **Seed challenges / daily systems.** Featured seed with one or two goals (e.g. “measure the binary densities”, “least-Δv gravity assist”). Same system for everyone; claims feed a simple leaderboard. Seed is the shareable challenge code.
- Social feeling of “others are out there discovering” and the satisfaction of knowing you found something first.

Broader ideas that fit the ethos:
- Precision as progression: better measurements unlock better instrument floors, longer prediction horizons, or computer tiers (already sketched in `DRIFT-COMPUTER.md`).
- Logbook as collection + narrative: fitted values, material classifications, “published” findings that match real analogues.
- Δv-efficiency leaderboards per seed.
- Risk/reward altitude (closer = better data + higher tidal stress).
- Emergent physics events as spectacle (Roche rings, spin fission, accretion) that also feed the logbook.
- Across-seed meta-progression (better starting tanks, engine types, computer authority) unlocked by cumulative precision.
- Ship styles / classes with real engineering effects (mass, Isp, thrust, instrument noise) so different players have different optimal paths on the same seed.
- Assisted flight as earned skill (coast autopilot, course plots) once instruments are good enough.
- Computer as companion that can be confidently wrong during storms.

## 2. Multiplayer-lite / presence

Desire: side chat pane + overlay of other ships on an identical seed, so you can see others discovering in real time. Clients already do all the math, so ghosts only need position/heading/discovery events.

Constraints (static GitHub Pages, no native backend):
- Pure GitHub Pages cannot store writable user data.
- Pure P2P (Trystero / WebRTC) gives live rooms, verified identities, and state sync with zero server, but **no persistence**. State vanishes when the last peer leaves. Acceptable for “who’s here right now,” insufficient for lasting naming rights.

**Decision:** use a free-tier BaaS (Supabase or equivalent) for the shared social layer. Frontend stays on GitHub Pages. Easy to migrate later. Must feel native on the page — one-click claims, no export/paste workflows, or nobody will use it.

### Practical shape
- Optional callsign (localStorage + written to presence/claims). No email required for prototype.
- When a measurement hits PASS/PRECISION, a toast: “Claim this on the seed?” → one click writes the claim. First (or first PRECISION) gets naming rights visible to everyone else immediately.
- Thin “On this seed” panel (or extension of existing telemetry): current callsigns, ghost ships (position + heading broadcast every 1–2 s), seed-scoped chat. Toggleable. Ghosts are non-interactive observers.
- Daily/featured seed line on title or status screen that loads the seed and routes claims to the same table.

### Minimal schema (append-mostly, seed-keyed, easy to export)
- `claims`: seed, body_id, type (μ, density, Roche, …), value, precision, callsign, created_at
- Presence (or Supabase Presence): seed, callsign, pos, vel, last_seen
- Optional later: `players` for persistent profiles

Integration: new thin client module (suggested band 45 or adjacent) that reads only instrument outputs, writes only claims/presence packets, never mutates physics. Optional: if keys missing or network fails, game runs exactly as today.

## 3. Ship classes / customization

Player-created or preset ship styles that affect real capabilities (not just skins):
- Hull / tank mass → Δv budget via Tsiolkovsky
- Thrust / Isp (chemical vs ion asymmetry already documented)
- Instrument noise floor / averaging quality
- Attitude authority / damping
- Visual silhouette + thruster placement (affects recoil torque)

Examples: Scout (low mass, high thrust, mediocre instruments), Surveyor (better sensors, heavier), Hauler (big tank, low thrust). Custom within sanity bounds. Different classes create natural specialization on the same seed (Scout claims first close data; Surveyor claims precision μ).

Lands as CFG presets + state that the existing physics already respects. No new force laws.

## 4. Rollout order (suggested for phase integration)

1. Async claims + naming rights + daily seed (Supabase table or equivalent; one-click from measurement UI).
2. Ghost ships + seed-scoped chat / presence (Supabase Presence + Broadcast, or Trystero if pure-P2P session-only is preferred first).
3. Ship classes as CFG presets that affect mass/Isp/instruments.
4. Later: computer tiers, storms that corrupt ghost telemetry, meta-progression across seeds.

All of this stays outside the conservation spine and the “discoverable, not declared” rule. Δv remains the scarce resource. Every win condition is still a measurement the player can check.

## 5. Open questions for the integrating AI

- Exact band placement and import rules for the social client module so `imports.js` stays green.
- Where the claim toast, callsign field, and “On this seed” panel sit relative to existing HUD / touch overlay.
- Whether daily seed is a static list, a simple generator bias, or a published seed of the day.
- Persistence of callsign across devices (optional later auth) vs pure local + server-side first-seen.
- Ghost packet rate and what is broadcast (position only vs also current measurement intent).

## 6. Explicit non-goals

- No ground-truth reads by the computer, ghosts, or claims system.
- No combat between players; ghosts do not collide or interact physically.
- No FTL or renaming of “warp” (already used for time acceleration).
- No requirement that social features be online for the core simulation to run.

---

*Generated from design conversation 2026-12-04. Integrate into phase prompts and related docs (`STATUS.md`, `DRIFT-SYSTEM-DESIGN.md`, `DRIFT-COMPUTER.md`) as appropriate. The math remains the spectacle.*
