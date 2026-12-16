// thick_rd_conservation_test.ts — the THICK data point for the comonadic
// test-layer conjecture (see ./README.md).
//
// A test suite for a deterministic sim splits into two kinds of assertion, and
// the split is exactly `map` vs `extend` over the run's trace:
//   - POINTWISE (`map`): read one state. "This frame is a valid field in [0,1]."
//   - TRANSITION (`extend`): relate a state to its predecessor. "Mass is
//     conserved across this step." A difference needs two adjacent points, so it
//     is `extend` (which hands the kernel the whole trace refocused), never `map`
//     (which sees one point).
//
// Conjecture: a trace-swept `extend` test is irreducible exactly when a
// transition invariant is CROSS-CUTTING — emergent from several operators'
// interaction — so that it is discharged NEITHER by (1) reifying+gating the delta
// (treasury double-entry) NOR by (2) an algebraic law on the step operator
// (starship's monotone-semilattice fog merge). This file is the thick end: a
// Gray-Scott diffusion core whose mass-conservation law is a pure stencil
// property, discharged by nothing — so the `extend` sweep is the SOLE guard.
//
// It reimplements the diffusion core of reaction-diffusion-playground's CPU
// Gray-Scott solver (batch_experiment.mjs:134-148) — a 5-point periodic
// Laplacian. Under periodic boundaries that stencil conserves total mass
// EXACTLY; the shipped full step does not (reaction terms are deliberate
// sources/sinks and `clamp` injects mass), so the conservation law lives in the
// diffusion sub-operator, which is the honest unit to test. That repo ships with
// zero tests, so this guard is genuinely absent in the wild.
//
// Run: deno test -A thick_rd_conservation_test.ts

import { assert } from "jsr:@std/assert@1";

// ── The Store comonad ────────────────────────────────────────────────────────
// Verbatim from the economy showpiece's analysis/store.ts (harness-worker-
// orchestration/economy/src/analysis/store.ts), inlined so this exhibit is
// self-contained. `extract` reads at the focus; `peek` reads elsewhere without
// moving it; `extend` recomputes a focus-aware kernel at every position; a sweep
// is `experiment` over a shape of positions. The laws hold because the readout
// is a deterministic function — the layer's existence condition.
type Store<S, A> = { readonly peek: (s: S) => A; readonly pos: S };
const store = <S, A>(peek: (s: S) => A, pos: S): Store<S, A> => ({ peek, pos });
const extract = <S, A>(w: Store<S, A>): A => w.peek(w.pos);
const peek = <S, A>(s: S, w: Store<S, A>): A => w.peek(s);
const extend = <S, A, B>(k: (w: Store<S, A>) => B, w: Store<S, A>): Store<S, B> => ({
  peek: (s) => k({ peek: w.peek, pos: s }),
  pos: w.pos,
});
const experiment = <S, A>(shape: (s: S) => readonly S[], w: Store<S, A>): A[] =>
  shape(w.pos).map((s) => w.peek(s));

// ── The Gray-Scott diffusion core ────────────────────────────────────────────
const S = 64; // grid side
const D = 0.2; // diffusion coefficient; <= 0.25 keeps the explicit step range-preserving
const STEPS = 300;
type Field = Float64Array;

// Deterministic seed — mulberry32, as in the source — so the readout is a
// function and the comonad laws hold.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedField(): Field {
  const rng = mulberry32(42);
  const f = new Float64Array(S * S);
  for (let i = 0; i < f.length; i++) f[i] = rng() * 0.5 + 0.25; // in [0.25, 0.75]
  return f;
}

/** One explicit diffusion step. `wrap=true` is the correct periodic boundary
 *  (source behaviour); `wrap=false` is the zero-pad bug: off-grid neighbours are
 *  treated as 0, a Dirichlet-zero sink that leaks mass out of the edges. */
function diffuse(src: Field, wrap: boolean): Field {
  const dst = new Float64Array(S * S);
  const at = (y: number, x: number): number => {
    if (wrap) {
      const wy = ((y % S) + S) % S;
      const wx = ((x % S) + S) % S;
      return src[wy * S + wx];
    }
    if (y < 0 || y >= S || x < 0 || x >= S) return 0; // the bug
    return src[y * S + x];
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const c = src[y * S + x];
      const lap = at(y, x + 1) + at(y, x - 1) + at(y + 1, x) + at(y - 1, x) - 4 * c;
      dst[y * S + x] = c + D * lap;
    }
  }
  return dst;
}

function totalMass(f: Field): number {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i];
  return s;
}

/** The full trace of a run: frame 0 is the seed, frame t the field after t
 *  diffusion steps. Deterministic, so it is a lawful Store readout. */
function trace(wrap: boolean): Field[] {
  const frames: Field[] = [seedField()];
  for (let t = 0; t < STEPS; t++) frames.push(diffuse(frames[frames.length - 1], wrap));
  return frames;
}

// ── POINTWISE layer (`map`-shaped): read one frame, no neighbour. ────────────
// The kind of check a sim's existing suite has. Blind to mass leaking per step.
function pointwiseValid(f: Field): boolean {
  for (let i = 0; i < f.length; i++) {
    if (!Number.isFinite(f[i]) || f[i] < -1e-9 || f[i] > 1 + 1e-9) return false;
  }
  return true;
}

// ── TRANSITION layer (`extend`-shaped): Δmass across a step, needs TWO frames.
// The kernel reads the focused frame and peeks one back — the forward difference.
function sweepMassDeltas(frames: Field[]): number[] {
  const w: Store<number, Field> = store<number, Field>(
    (i: number) => frames[Math.max(0, Math.min(frames.length - 1, i))],
    0,
  );
  const delta = (v: Store<number, Field>): number =>
    totalMass(extract(v)) - totalMass(peek(v.pos - 1, v));
  const idx = Array.from({ length: frames.length - 1 }, (_, k) => k + 1);
  return experiment((_s: number) => idx, extend(delta, w));
}

Deno.test("thin check passes both ways; the correct periodic solver conserves mass to float-exact", () => {
  const frames = trace(true);
  assert(frames.every(pointwiseValid), "a frame left [0,1]");
  const deltas = sweepMassDeltas(frames);
  const m0 = totalMass(frames[0]);
  const worst = Math.max(...deltas.map(Math.abs));
  console.log(`correct: m0=${m0.toFixed(2)}  worst |Δmass/step|=${worst.toExponential(2)}  relative=${(worst / m0).toExponential(2)}`);
  assert(worst / m0 < 1e-9, `mass not conserved: worst relative Δ = ${worst / m0}`);
});

Deno.test("THICK GAP: the zero-pad bug is pointwise-invisible, and only the `extend` sweep catches it", () => {
  const frames = trace(false);
  // (1) the pointwise layer is BLIND: every frame is still a valid field in [0,1].
  const pointwisePasses = frames.every(pointwiseValid);
  console.log(`buggy: pointwise valid every frame? ${pointwisePasses}  (the map-layer sees nothing)`);
  assert(pointwisePasses, "expected the bug to be pointwise-invisible");

  // (2) the extend layer BITES: mass leaks out the edges every step.
  const deltas = sweepMassDeltas(frames);
  const m0 = totalMass(frames[0]);
  const mEnd = totalMass(frames[frames.length - 1]);
  const worst = Math.max(...deltas.map(Math.abs));
  console.log(`buggy: m0=${m0.toFixed(2)} -> mEnd=${mEnd.toFixed(2)}  lost ${((1 - mEnd / m0) * 100).toFixed(1)}%  worst |Δmass/step|=${worst.toExponential(2)}`);
  const conservationHolds = worst / m0 < 1e-9;
  assert(!conservationHolds, "the extend sweep should have caught the leak");
});
