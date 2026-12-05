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

## 7. Integration outcome (architect chat, 2026-12-05)

Integrated against shipped state at `phase-1-done` (11 modules, Phase 2 NEXT).
The doc's own guardrails were verified rather than trusted: no ground-truth
reads matches `DRIFT-COMPUTER.md` §0 verbatim; "no requirement to be online"
and "ghosts never touch physics" are the load-bearing rules, promoted below.
Corrections and decisions a phase-builder must not re-litigate:

**C1 — Band.** The social client does **not** take band 45 (reserved for
`computer.js`, ARCH band map). It is **`src/social.js`, band 46**:
- reads: instrument/computer outputs + `game.seed` + grading events (forward
  edges 44/45/40 → 46);
- writes: network packets + panel UI state **only** — never sim state;
- importers: `view.js`, `state.js`, `main.js` only; nothing in bands 10–60 may
  import it. `imports.js` asserts exactly this when it lands.

**C2 — Sim purity, the hard rule.** The simulation stays a pure function of
(seed, input, time). Social data is an *output stream* of the sim, never an
input to it: ghosts are interpolated render-path decoration (band 70), claims
fire off grading events, chat never mutates anything. This is what keeps the
determinism net (0a replay hashes) covering the social era for free.

**C3 — Offline-first is a tested behavior, not a vibe.** If keys/origin/
network are absent, zero network calls are attempted and the game is
byte-identical to today. Browser suite gains a no-network assertion;
`dev/stub.js` has no `fetch`, so `social.js` must guard its own existence
checks at the module boundary, not per-call.

**C4 — Ordering.** The doc's rollout is right in spirit but its step 1 has
prerequisites: a claim needs a *measurement type* to claim (§7.1–7.4 =
Phase 4) and a populated seed system (generator = Phase 3). So the ladder
places: **P8 claims/naming/daily-seed** (first social phase, after P4's
grading exists), **P9 presence** (ghosts + chat, on P8's plumbing),
**P10 ship classes** (see C6). The BaaS client skeleton can be built and
test-mocked any time after P4 without waiting on the social UX.

**C5 — Daily seed needs no backend at all.** `seed = fn(UTC-date-string)` —
every client derives the same number with zero requests; the optional static
`seed-of-day.json` on Pages is only for featuring/claim-routing. The seed *is*
the challenge code (§4.3), and GitHub Pages serves the one thing Pages is good
at: static JSON.

**C6 — Meta-progression vs challenge fairness (real tension, resolved).**
"Better starting tanks" across seeds collides with same-seed Δv-efficiency
leaderboards: a ranked challenge with unequal tanks ranks loadouts, not
pilots. Rule: **meta-progression may unlock capability (noise floor, fit
speed, computer authority — the COMPUTER.md ladder) but never the Δv budget
used in ranked challenges.** If tank/engine upgrades land later, challenges
rank *per class*, and the class config is part of the challenge key.

**C7 — Identity without accounts.** Callsign in localStorage + an anonymous
device keypair generated on first run; claim rows are signed by the public
key (callsign is display, not authority). No email, no auth table; migration
to real auth later is additive. Spoofing a display name costs nothing, so
the schema should key `claims` on the device key from day one.

**C8 — Generator requirement (rides along to Phase 3).** Claims key on
`body_id`, so the Phase 3 generator must emit **stable body ids** — derived
deterministically from seed + placement index, invariant across peers and
replays. One line in the gen prompt when it's written; cheap now, expensive
to retrofit after claims exist.

**Answers to §5 (open questions):** band 46 per C1; panel placement — claim
toast rides the existing notification tier above the HUD with the TOUCH
thumb-band rule (0b), "On this seed" is a fourth view of the computer panel
(NAV/ENCOUNTERS/SURVEY/**CREW**), names render as body-label decorations; daily
seed per C5; callsign per C7; ghost packet v1 = pos + vel + callsign + last
named discovery, 1 Hz, render-only.

**Phase ladder (authoritative copy: DESIGN §11):** 0–6 unchanged — the social
layer is post-spine content and does not reorder the physics plan. Added:
**7** computer Mk I (course plot + coast autopilot + encounters), **8**
social I — claims/naming/daily seed, **9** social II — presence/chat/ghosts,
**10** ship classes (class-normalized challenges, C6). Soft-ship boundary
stays "after Phase 3": social phases are optional-on-top by construction.

*Original footer: generated from design conversation 2026-12-04; integration
performed 2026-12-05 against `phase-1-done`. The math remains the spectacle.*
