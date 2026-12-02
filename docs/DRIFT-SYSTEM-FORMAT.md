# DRIFT // system format — authorable, verifiable worlds

Design spec for making solar systems **data** rather than engine code, so systems
can be authored by hand, generated procedurally, shared as small text, and
developed by other people without touching the engine.

Scope decision, locked 2026-12-02: **data only.** A system is a manifest —
orbital elements, masses, material ids, sandbox dials. No third-party force-law
code (§3.4). This document defines the format and the rules; it does not
implement them. Implementation lands in Phase 3 (`32:gen`), and Phase 3 should
*emit* this format rather than invent its own (§6).

Companion docs: physics and gameplay rationale in
[`DRIFT-SYSTEM-DESIGN.md`](DRIFT-SYSTEM-DESIGN.md) (cited below as §n);
module layering in [`DRIFT-ARCHITECTURE.md`](DRIFT-ARCHITECTURE.md).

---

## 1. The constraint that picks the design

Verified in Chromium against the game's own load path (`file://`, opaque
origin), 2026-12-02:

| capability | over `file://` | consequence |
|---|---|---|
| `fetch('system.json')` | **fails** — `TypeError: Failed to fetch` | cannot load data files at runtime |
| `<script src="system-x.js">` | **works** — populates a global registry | bundled systems are plain script files |
| `localStorage` | **works** — write and read back | paste-a-system needs no server |

Consequences, stated plainly:

1. A runtime "open a `.json` system file" feature requires the static-server
   option from ARCHITECTURE §5. It is *not free* under the current
   double-click-to-play promise, so it is a **later tier**, not the baseline.
2. The baseline is a **script-registered manifest**: a system is a small `.js`
   file that calls `DRIFT.systems.register({...})`. It is still 100% declarative
   data; the wrapper exists only because `file://` cannot fetch.
3. The share format on the wire is **one integer** (the seed, §4.3 of the design
   doc) or a compact manifest string pasted into a box, which round-trips
   through `localStorage`. Neither needs a server.

This is why the format is designed to be **expressible as an object literal
today and as JSON later** without changing its shape.

---

## 2. Why elements, not positions

The format stores **Keplerian orbital elements**, not `x, y, vx, vy`. This is
the load-bearing choice of the whole document.

From `(a, e, m, R*, G_eff)` you can *derive*, before the player ever spawns:

| derive | formula | source |
|---|---|---|
| orbital period | `T = 2π√(a³/μ)` | Kepler III (design §7.1) |
| circular speed | `v_c = √(μ/a)` | design §4.2 |
| Hill radius | `r_H = a (m/3M*)^(1/3)` | design §4.1 rule 3 |
| Roche limit | `d = 2.44 R*(ρ*/ρ)^(1/3)` | design §8 |
| two-planet stability | `Δ = (a₂−a₁)/r̄_H ≥ 3.46` | Gladman, design §4.1 rule 2 |
| Trojan stability | `m_p/(M*+m_p) < 0.03852` | Routh, design §4.1 rule 5 |

That is the difference between "configurable" and "moddable." A hand-authored
system that violates Gladman by a mile gets **rejected at import with a readable
error** instead of surprising the player forty simulated years in. Position
triples cannot be checked this way: an `e≈1.3` hyperbolic "orbit" looks like a
fine number in a text file and quietly fails.

Phase 3 already commits to Kepler elements + `solveKepler` for rails
(design §10.1 item 4). Storing the format in elements means the engine and the
authoring format are **the same representation** — no translation layer to rot.

---

## 3. The manifest

A minimal valid system, as it would sit in `systems/homerun.js`:

```js
DRIFT.systems.register({
  format: 1,                       // schema version; required, see §3.5
  id: 'homerun',                   // stable slug; the seed shares separately
  name: 'Homerun',
  seed: 0x2026D114,                // design §4.3: seed is the save file (any uint32)

  primary: {
    mu: 6.5e6,                     // design §4.2 — the playable-well value
    R:  120,                       // m; drives Roche + sublimation (§8)
    J2: 0,                         // design §7.2; >0 makes orbits precess
  },

  physics: {                       // sandbox dials, all real (design §9)
    G_mul: 1e6,                    // the 1:1000 scale model; shown as "1:N"
    eps:   0,                      // F ∝ r^-(2+eps); only 0 & harmonic close (Bertrand)
    soft_R: 60,                    // Plummer softening, m
  },

  bodies: [
    { kind: 'planet', a: 3000, e: 0.02, m: 1.9e15, mat: 'basalt',
      arg: 0, inc: 0 },                       // arg of periapsis, inc (in-plane jitter)
    { kind: 'planet', a: 5200, e: 0.00, m: 2.1e15, mat: 'ice' },
    { kind: 'moon',   parent: 0, a: 300, e: 0.05, m: 4e12, mat: 'regolith' },
    { kind: 'disk',   a0: 3400, a1: 4800, n: 60, eMax: 0.25, incMax: 0.1,
      mat: 'rubble' },                        // design §4.1 rule 4
    { kind: 'trojan', ref: 1, at: 'L4' },     // design §4.1 rule 5, paired
  ],
});
```

### 3.1 Required vs derived
- **Required:** `format`, `id`, `primary.mu`, and per body `kind` + `a` (or
  `parent+a` for moons) + one size handle. Everything else has a default.
- **Size handle**, exactly one of: `m` (mass, kg), `R` (radius, m), or
  `mat` + `R`. Mass is *derived from density* (`m = 4/3 π ρ R³`, matching
  `physics-test.js` `exact()`), so density is never over-specified.

### 3.2 Materials are **ids**, not densities
`mat` names a row in the design §8 taxonomy table (`ice`, `regolith`,
`carbonaceous`, `basalt`, `iron`, `rubble`). Each carries density, `Q*D`,
cohesion and the spin-barrier critical rate.

Why ids and not free density: gameplay, not purity. Design §7.3 `CAVENDISH`
has the player *measure* a body's mass/density, so taxonomy is a **discovery
activity** (§8). A mod that hand-sets density per body dissolves that loop.
`mat` may be overridden by an explicit `rho` — but that is flagged `custom`
in the manifest and the goal still measures the real number.

### 3.3 Sandbox dials are enumerated, not code
`physics` holds only parameters that already exist as dials in design §9:
`G_mul`, `mu`, `R*`, `J2`, `eps`, softening, restitution, friction, `Q*D`,
warp. A manifest picks values; it cannot define a new function. See §3.4.

### 3.4 Why no third-party force laws (the data-only decision)
Bertrand's theorem (design §9): only `1/r²` (`eps=0`) and the harmonic force law
close *every* bound orbit. Everything else rosettes. A mod that supplies an
arbitrary per-step `F(a,b)` can:
- break the closed orbits the goals (`MEASURE THE PRIMARY`, design §7.1) rely on;
- invalidate the Kepler rails (design §10.1 item 4), which assume a two-body
  osculating solution;
- silently break momentum conservation, which all 52 assertions guard.

Parameterized physics avoids all three: `eps` and `J2` are known, measurable
perturbations, and the resulting precession is *itself the result* — the design
§9 caveat already frames softening-induced precession (measured −6.02°/orbit at
`eps=0`) as the answer, not a bug. So mods choose among real force laws, they do
not invent one.

### 3.5 Versioning
`format` is an integer schema version. The loader accepts `format ==
SUPPORTED_FORMAT` and rejects others with the version printed — it does **not**
attempt forward-compatible parsing. Because a manifest is pure data, a future
`migrate(v)` is one pure function, added only when `format` actually bumps.

---

## 4. Load-time validation — the format's real payoff

On import, the validator derives §2 quantities and fails the load with a
line-numbered reason. Rules map to real criteria, not vibes (design §4.1):

| check | reject when | anchors |
|---|---|---|
| bound orbits | `e ≥ 1` on a `planet`/`moon`/`disk` | hyperbolic bodies escape the well |
| inside the chart | `a > min(W,H)/2 × margin` | design §12.4 warp/contact policy |
| planet spacing | Gladman `Δ < 3.46` mutual Hill | design §4.1 rule 2 (the real criterion) |
| moons in Hill sphere | moon `a > 0.5 r_H` of parent | design §4.1 rule 3 (regular sats live < 0.5 r_H) |
| Trojan valid | Routh `m_p/(M*+m_p) ≥ 0.03852` | design §4.1 rule 5 |
| Roche sanity | a `rubble` body's orbit inside its fluid Roche limit (623 m, design §8) *and* not flagged `ring:true` | it would physically shred; say so at load |
| mass budget | Σ m > `BODY_CAP`-derived ceiling | design §10.2 (cap trimming must merge, not delete) |
| total Δv reachable | primary `mu` puts `v_c` within ship Δv budget | design §4.2 / §5 |

Each failure is a **message a mod author can act on**, e.g.
`homerun: planets 0↔1 spacing 2.1 Hill (need ≥ 3.46) — widen a₁ or shed mass`.
The engine refuses to run an unstable system; it does not shrug and load it.

---

## 5. Loading, sharing, and the three tiers

| tier | mechanism | server? | status |
|---|---|---|---|
| **1. seeded** | `seed:int` → full system (design §4.3) | no | design-locked; the wire format |
| **2. manifest** | bundled `systems/*.js` self-register, or paste a manifest string | no | **this spec** |
| **3. file picker** | open `systems/*.json` via `fetch` | **yes** — ARCHITECTURE §5 server option | deferred |

- **Registry:** `DRIFT.systems.register(manifest)` appends to a list. Bundled
  systems are plain `<script>` tags in `index.html` *after* the engine script
  (load order, same reasoning as ARCHITECTURE §1). A system that registers after
  boot simply appears in the system menu on next frame.
- **Paste / share:** a system menu text box accepts a manifest object literal
  *or* a bare seed. Pasted manifests persist to `localStorage` (verified
  working over `file://`); the seed is the short share string (§4.3).
- **JSON later:** because the manifest is data-shaped, tier 3 is a *loader*
  change only — `fetch` + `JSON.parse` behind the same `register()`. No schema
  change, no engine change.

---

## 6. The generator is a producer, not the format

**Ordering trap:** if Phase 3's generator is written first, the generator's
internal representation *becomes* the format by accident, and "generated" and
"authored" systems stop being separable. Define this format first; make the
generator **emit** it.

```
seed ──▶ generator (32:gen) ──▶ manifest ──▶ validator (§4) ──▶ rails (24:rails)
                                    ▲
hand-authored systems ──────────────┘
```

Both arrows meet at the same manifest and the same validator. A procedural seed
is then *just another manifest*, which is what makes "here's a system where you
can do a 3-body slingshot in 4 minutes" (§4.3) a shareable artifact.

### 6.1 The prerequisite: determinism is not achievable yet
Design §4.3 ("the seed is the save file") and §10.2 assertion 9 ("same seed ⇒
same first 10 000 steps, hash-equal") are **both unimplementable today**:
`game.js` has 43 call sites routed through `rnd/rndi/pick`, and all three call
`Math.random()` (`game.js:15-19`). A shared seed that yields a different system
per load is worthless, so **a seeded PRNG is a hard prerequisite for sharing,
not an optimization.**

- Swap the three helpers for one `mulberry32(seed)` (~6 lines). All 43 sites
  already route through them, so it is a single-function change with a wide,
  *desirable* blast radius.
- It unblocks §10.2 assertion 9 and the whole "seed as save file" idea.
- Land it in **Phase 0** — before Phase 3 builds on it.

---

## 7. Where it lives (module plan)

Maps onto the reserved bands in ARCHITECTURE §3; no renumbering:

```
band 32  32:gen           seeded generator  → emits a manifest (Phase 3)
band 34  34:sysformat     manifest schema + validator (§4)  ← new, this spec
band 05  05:camera        unaffected — reads the built world, not the format
```

- `34:sysformat` is **pure** — it takes a manifest object, returns a validated
  element list or a list of errors. No DOM, no `ctx`. That makes it headlessly
  testable in the same way `physics-test.js` runs against `dev/stub.js`.
- `32:gen` depends on `34:sysformat` (forward edge), never the reverse. A
  hand-authored system bypasses `32:gen` entirely and enters at `34:sysformat`.

### 7.1 `dev/system-check.js` — the plugin API contract
A headless harness that loads **every** bundled and pasted system, runs each
through the validator (§4), then spins it for a fixed simulated time and applies
the **existing conservation assertions** (`physics-test.js` machinery): momentum
exchange, energy bookkeeping, Kepler III recovery within 1% (design §10.2 item
4, measured 0.1–0.8%), L drift over 300 s (measured 0.0000%).

This is the load-bearing insight for modding: **the 52-assertion suite *is* the
third-party contract.** A community system that passes `system-check.js` is, by
construction, one the engine can run honestly. It is already built; Phase 3
points it at a list of manifests instead of the hard-coded Arena.

---

## 8. What this buys

- **Adding a system = one file + one registry line.** Zero engine edits — the
  literal definition of "plug it into our engine."
- **Authoring is checkable.** Gladman/Routh/Roche at import; unstable systems
  die in the editor, not in the player's 20th minute.
- **Sharing is one integer** (seed) or a paste box, both serverless today.
- **Discovery stays intact** — materials are ids, so `CAVENDISH` and the taxonomy
  goals keep their teeth against mods.
- **The existing test suite is the plugin gate**, so community content can't
  quietly violate Newton.

## 9. Explicit non-goals
- Runtime `.json` file loading (needs the server; tier 3, later).
- Third-party force laws / per-step hooks (violates Bertrand + the rails, §3.4).
- Save-state serialization beyond the seed (a mid-run state is not a manifest;
  design §4.3 makes the *system* shareable, not an arbitrary moment).
- Crossplay / multiplayer system sync (out of scope for a single-player mode).

## 10. Open questions
1. **Manifest size ceiling.** A 10 000-body disk is legal by schema but may blow
   `BODY_CAP` and the warp policy. Cap bodies-per-manifest at load, or warn?
2. **Are nested moons (moon of moon) wanted?** Format allows `parent` chains;
   §4.1 only derives one level. Decide, then encode the depth limit.
3. **Does `eps != 0` disable the prediction arc?** The arc (design §6.1) is
   integrated, not closed-form, so it should still work — but confirm the
   rosette case before exposing `eps` in the system menu.
