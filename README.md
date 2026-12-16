# The comonadic test-layer conjecture

A test suite for a deterministic simulation splits into two kinds of assertion,
and the split is exactly **`map` vs `extend`** over the run's trace.

- **Pointwise** (`map`): read one state. *"This frame is a valid field."*
  *"The books balance."* It sees one point and nothing around it.
- **Transition** (`extend`): relate a state to its predecessor. *"Mass is
  conserved across this step."* *"Δcash = −amount."* A difference needs two
  adjacent points, so it is `extend` — which hands the kernel the whole trace
  refocused — and can never be `map`.

These are not two unrelated styles. The inner sim is the **State monad**
`World → (flows, World)`; the trace-sweep is the **Store comonad**
`(tick → Field) × tick`; they are the monad and comonad of the one adjunction
`(− × S) ⊣ (S → −)`. A "comonadic test harness" is the `extend`-shaped half:
build **one** deterministic trace, read a local kernel off **every** focus —
dual to xUnit's build-N-fixtures-observe-each-once. Determinism is the hinge:
`peek` is a function only if the same position always yields the same value, so
a nondeterministic sim (an LLM-agent trace) cannot host the layer at all.

## The conjecture

> A trace-swept `extend` test is irreducible **exactly when a transition
> invariant is cross-cutting** — emergent from several operators' interaction —
> so that it is discharged **neither** by (1) reifying + gating the delta, **nor**
> by (2) a provable algebraic law on the step operator. The gap between the
> `extend` layer and the `map` layer measures the residue of transition structure
> left undischarged by gate-or-algebra.

The original form was coarser — *"the `extend` layer's value is inversely
proportional to how tightly the pointwise **state** invariants pin the
dynamics."* **Starship falsified it** (loose fog-of-war state, yet no transition
layer needed — monotonicity is a semilattice law on the merge operator). The
discharge-mechanism form above is what survived.

## Evidence (four systems, range on both ends)

| system | transition law | discharged by | `extend`/`map` gap |
|---|---|---|---|
| `treasury` | debits = credits | **gate** — a `post` is a reified, balanced, gated delta | **0** (`map ≡ extend`) |
| `starship` | fog monotone; power ≤ 100 | **operator algebra** — `mergeFog` is a monotone semilattice join; power gated | **≈0** |
| `economy` | `ΔpublicNetWorth = −interest` | *nothing* — emergent from `pay`/`lend`/`repay` | **positive**, thin-but-sharp (names the permitted *cause* of change) |
| reaction-diffusion | ∑mass conserved (periodic diffusion) | *nothing* — a pure stencil property | **THICK** — the sole guard |
| CRDT — *convergence* | replicas end equal | **operator algebra** — merge is a semilattice join | **≈0** — `extend` redundant |
| CRDT — *count fidelity* | `ΔsystemValue = increments` | *nothing* — emergent op-history↔state law | **THICK** — the sole guard |

The last two rows are **one system, two invariants, opposite verdicts** — the
sharpest form of the result. Thin vs thick is a property of
*(invariant, system)*, not of the system. A CRDT is thin for the invariant it was
designed around (convergence, pushed into the merge's semilattice laws) and thick
for one the algebra was never built to enforce (fidelity to the operation
history). See `crdt_convergence_test.ts`: a naïve max-counter — a *valid*
semilattice that *converges* — reports a converged value of 2 after 6 increments
(a 67% loss), passing every operator-law and pointwise check, caught only by the
`extend` ΔsystemValue sweep. This is exactly why real G-Counters keep a
per-replica entry.

Mechanisms, in decreasing order of how completely they obviate a swept `extend`:
1. **Reify + gate the delta** (treasury double-entry): the delta is the datum and
   it is checked. Gap 0.
2. **Algebraic law on the step operator** (starship's monotone-semilattice fog
   merge, law-tested pointwise): monotonicity-over-any-trace is a free corollary.
   Gap ≈0.
3. **Neither** (economy's emergent net-worth law; a diffusion stencil's mass
   conservation): only a swept `extend` over the trace witnesses it. Gap positive.

## The thick exhibit

`thick_rd_conservation_test.ts` is mechanism 3 at the extreme. It reimplements
the diffusion core of `reaction-diffusion-playground`'s CPU Gray-Scott solver (a
5-point periodic Laplacian) and sweeps total mass across the run with `extend`:

```
correct periodic solver:  mass conserved to 6.2e-15 relative (float-exact); pointwise valid
zero-pad boundary bug:     every frame still a valid field in [0,1] (pointwise BLIND),
                           yet 44.8% of mass leaks over 300 steps;
                           worst step Δmass = 25.1  vs  1.3e-11 correct — 12 orders of magnitude
```

A ~half-the-substance leak, **invisible to every single-frame check**, caught
only by the comonadic sweep. `reaction-diffusion-playground` ships with zero
tests, so this guard is genuinely missing in the wild.

```bash
deno test -A thick_rd_conservation_test.ts
```

## The formal conjecture

`claude-conjecture.tex` → `claude-conjecture.pdf` states the mathematics: the two
test shapes are the degree-0 and degree-1 parts of the **cochain complex of the
trace**, `extend` *is* the coboundary `d: C⁰ → C¹`, and a conservation law is the
statement that the flux is exact. The robust core is a **cochain-degree
obstruction** (a `map` test lives in C⁰ and cannot evaluate a C¹ defect — Prop. 1,
topology-independent); nontrivial `H¹` of the trace (spatial torus, temporal /
merge loop) is a **sufficient** condition for the strongest thick case, where the
defect is a holonomy (RD = Stokes boundary term, CRDT = merge monodromy). Includes
the falsification that sharpened it (an on-torus decay bug is thick with *trivial*
topology) and the open theorem (make `map/extend` the induced `H⁰ → H¹`, and
mechanisms 1/2 a splitting of `d`).

## See also

- `../economy/comonadic-sweep-harness.tex` — the Store comonad as a parameter
  *tuning* harness (the same comonad, the other face of the adjunction).
- `../economy/src/bridge/conservation_test.ts` — the `extend` layer shipped into
  a real suite (economy, the thin-but-sharp data point).
- `../economy/src/analysis/store.ts` — the Store comonad this exhibit inlines.
- Bulletin-board note: *"A comonadic (transition) test layer pays in inverse
  proportion to how well the pointwise invariants already pin the dynamics"*
  (`~/.claude/tmp/notes/2026-12-16-comonadic-test-layer-thin-when-stock-pins-flow.md`).
