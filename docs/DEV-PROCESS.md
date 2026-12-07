# DRIFT // dev process — multi-conversation protocol

This project is built across many short-lived chats. Chats forget; the repo
doesn't. So **the repo is the source of truth, always.** Memory systems
(engraphis, chat memory) are caches that point at it.

## State hierarchy (conflict rule: higher wins)

1. **Code + test suites** — the three suites *are* the current behavior.
2. **`docs/STATUS.md`** — current phase, next action, deviations, NEXT-PROMPT.
   The only file that says "what now." Updated by the closing chat, in the
   closing commit, always.
3. **Design docs** — decisions and measured numbers (DESIGN, ARCHITECTURE,
   FORMAT). Change these only deliberately; a phase that changes the plan
   edits the doc and says so in STATUS.md under Deviations.
4. **engraphis / chat memories** — orientation and cross-chat hints. May be
   stale; never act on memory over STATUS.md.

## Conversation lifecycle

**Opening ritual** (before any edit):
1. `git log --oneline -5 && git status --short` — confirm you're where STATUS.md claims.
2. Read `docs/STATUS.md`. If told "start the next phase," its NEXT-PROMPT is the job.
3. Run `node dev/imports.js && node dev/physics-test.js` — expected greens
   are in STATUS.md's last-green section (rev 7: imports 23 · physics 126 ·
   browser 110 — always read STATUS, never this line).
   Mismatch = stale assumption or broken tree. Stop and report; don't "fix" blindly.
4. `node dev/browser-test.js` before declaring anything done.

**Closing ritual** (the phase isn't done until all of this is true):
1. All three suites green.
2. `docs/STATUS.md` updated: checkbox, deviations (write "none" explicitly),
   open threads, last-green commit, and a **NEXT-PROMPT**.
3. One conventional commit per checkpoint; final commit includes STATUS.md.
4. `git push`. Optional: `git tag phase-N-done` at phase close (rollback anchor).
5. If chat memory is available: record decisions/learnings made this session
   (not activity logs — decisions).

## Prompt chaining (why work-prompts are generated at phase END)

Phase *goals* never change — they're the §11 table in DESIGN ("deliverable /
proves"). Phase *work-prompt* is volatile: it depends on what the last chat
learned, deviated, or broke. So:

- Batch (now): goals + exit criteria, already locked in DESIGN §11.
- Chained (automatic): the closing chat writes NEXT-PROMPT into STATUS.md as
  its final deliverable. The chat that just did Phase N knows Phase N+1's real
  starting state better than any prompt written in advance ever could.

**NEXT-PROMPT self-containedness rule:** a brand-new conversation needs
nothing but the folder's injection prompt + the NEXT-PROMPT text. If it
doesn't hold up standalone, it's not done.

## Git discipline

- Phase work on `system-mode` (or a `phase-N` branch off it, merged back at
  close). Never push mid-red.
- Multi-commit phases: push at green checkpoints only; if a chat dies, the
  ledger + last pushed green are the recovery point.
- Evidence scripts in `docs/evidence/` are pre-0-S artifacts: they patch the
  single `game.js` in place and restore it. Since Phase 0-S the engine is
  `src/`, so run one against a pre-0-S checkout (the `phase-0a-done` tag) or
  read its recorded output in DESIGN; port one only when a new claim needs
  it. After running them `git status` must show clean — if not, restore from git.

## Verification gates (definition of done, per phase)

The phase table's "proves" column is the exit criterion. The suites are
non-negotiable: `imports.js` (module graph — successor to `regions.js`), `physics-test.js` (Newton),
`browser-test.js` (the real game in Chrome). A phase that can't show all
three green in its closing commit didn't happen.

## The folder injection prompt

Paste this into the OpenWebUI Drift project folder so every conversation
starts oriented. Deliberately short: it routes to files, it does not duplicate
them. (~110 tokens)

```
You are working on DRIFT, a Newtonian-asteroids game: /home/user/drift,
GitHub RidDleZ33/Drift, active branch system-mode. Static http(s) delivery.

Rules, in order:
1. The repo is the source of truth; chat and memory are caches. Read
   docs/STATUS.md FIRST — it is the only file that says what to do next.
2. Before editing: git log -5 + status; confirm HEAD matches STATUS.md; run
   the suites STATUS.md lists (currently imports, physics — browser before
   closing). Expected greens are in STATUS.md. Mismatch = stale tree: stop
   and report, do not "fix" blindly.
3. Done = all suites green (as listed in STATUS.md: imports, physics,
   browser), docs/STATUS.md updated (checkbox, deviations, NEXT-PROMPT), one
   clean commit, pushed. Full contract: docs/DEV-PROCESS.md.
4. Delivery: static http(s) + ES modules, no bundler (docs/DRIFT-ARCHITECTURE
   §1.1–1.2). The engine is src/ — 10 band-mapped modules; new code goes in
   the module for its band (STATUS.md names the file). Physics constants are
   real SI in CFG (src/cfg.js). New claims need a measurement.
5. No scope creep: discoveries go to STATUS.md open threads, not into the diff.
```

## Anti-drift rules

- No scope creep: a phase prompt does its phase. Ideas discovered mid-phase go
  to STATUS.md → Open threads, not into the diff.
- Delivery: ES modules over static http(s), no bundler, no transpile
  (ARCHITECTURE §1.1–1.2; the old `file://` single-file premise is dead —
  pivot recorded 2026-12-03, split landed 2026-12-03 as Phase 0-S). All
  engine code lives in `src/*.js`; a new subsystem gets its own file in its
  band, and `dev/imports.js` keeps the DAG honest.
- Physics numbers stay real SI in CFG; new claims get a script or a citation.
