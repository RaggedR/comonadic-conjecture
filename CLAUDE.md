# CLAUDE.md

## What this is

The **comonadic-test conjecture**: a precise, falsifiable statement about *when a
trace-swept (`extend`) test is irreducible* in a deterministic simulation's test
suite. A Claude-Conjecture candidate (see `~/.claude/CLAUDE.md` → Team Ambition).

`README.md` is the human entry point (conjecture, taxonomy, five-system evidence).
`claude-conjecture.tex` → `.pdf` is the formal statement + open theorem.

## Commands

```bash
deno test -A                 # run both exhibits (4 tests)
deno check *.ts              # type-check
tectonic claude-conjecture.tex   # rebuild the PDF
open -a Skim claude-conjecture.pdf
```

## Architecture

Two self-contained Deno exhibits, each inlining the ~8-line Store comonad (from
`../economy/src/analysis/store.ts`) so they run alone:

- `thick_rd_conservation_test.ts` — reaction-diffusion mass conservation; the
  **thick** end (zero-pad boundary bug leaks 45%, pointwise-blind, caught only by
  the `extend` sweep). Discrete Stokes / boundary cohomology.
- `crdt_convergence_test.ts` — a CRDT that is **thin for convergence** (semilattice
  laws) and **thick for count fidelity** (merge-loop monodromy); one system, both
  regimes.

## Conventions

- Deno + TypeScript; no npm, no node_modules.
- The comonad is deliberately inlined per-file (not shared) to keep each exhibit a
  standalone, runnable demonstration. Keep it that way.
- The empirical conjecture is settled across five systems; the live work is the
  **theorem** (make `map`/`extend` the induced `H⁰ → H¹`; mechanisms 1 & 2 a
  splitting of `d`). See the PDF's final section.
