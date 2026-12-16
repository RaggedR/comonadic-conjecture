// crdt_convergence_test.ts — the CRDT probe for the comonadic test-layer
// conjecture (see ./README.md). This is the experiment that could have BROKEN
// the conjecture, run adversarially.
//
// A CRDT merge is a semilattice join (idempotent, commutative, associative,
// monotone). The conjecture classes that as mechanism 2 — an algebraic law on
// the step operator — and predicts that CONVERGENCE is discharged by
// operator-law tests, making a trace-swept `extend` REDUNDANT (thin). The
// adversarial question: is there a CRDT invariant the merge algebra does NOT
// discharge, where `extend` is the sole guard?
//
// Yes — count fidelity. A NAIVE counter (single integer, merge = max) is a
// perfectly valid semilattice: idempotent/commutative/associative/monotone all
// hold, and it CONVERGES. Yet it silently loses concurrent increments — which is
// the entire reason real G-Counters keep a per-replica entry. We show:
//   - convergence is THIN for both: operator laws pass, replicas end equal, and
//     the per-step `extend` monotonicity sweep is redundant (it catches nothing
//     the operator-law test didn't);
//   - count fidelity is THICK: ΔsystemValue across a step must be +1 on an
//     increment and 0 on a gossip — a cross-cutting conservation law the merge
//     algebra never enforces. gCounter obeys it; the naive counter violates it,
//     and NO pointwise check and NO operator-law test sees the difference.
//
// Verdict: the conjecture did not break. It sharpened — thin vs thick is a
// property of (invariant, system), and one system hosts both.
//
// Run: deno test -A crdt_convergence_test.ts

import { assert, assertEquals } from "jsr:@std/assert@1";

// ── The Store comonad (inlined from economy/src/analysis/store.ts, as the
//    sibling exhibit does, so this file runs alone). ──────────────────────────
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

// ── Two counter CRDTs over a common interface ────────────────────────────────
// A replica's state is `R`. The system has N replicas; a World is their states.
type Spec<R> = {
  name: string;
  init: () => R;
  inc: (s: R, replica: number) => R; // local increment at `replica`
  merge: (a: R, b: R) => R; // the semilattice join
  value: (s: R) => number; // the count this replica believes
  eq: (a: R, b: R) => boolean;
};

const N = 3;

// The NAIVE counter: a single integer. merge = max. A valid semilattice — and
// lossy: two replicas that each increment from v both reach v+1, and max merges
// them back to v+1, losing one increment.
const naive: Spec<number> = {
  name: "naive-max-counter",
  init: () => 0,
  inc: (s, _r) => s + 1,
  merge: (a, b) => Math.max(a, b),
  value: (s) => s,
  eq: (a, b) => a === b,
};

// The G-Counter: one entry per replica. merge = elementwise max; value = sum.
// Concurrent increments live in different entries, so none is lost.
const gcounter: Spec<number[]> = {
  name: "g-counter",
  init: () => new Array(N).fill(0),
  inc: (s, r) => s.map((v, i) => (i === r ? v + 1 : v)),
  merge: (a, b) => a.map((v, i) => Math.max(v, b[i])),
  value: (s) => s.reduce((x, y) => x + y, 0),
  eq: (a, b) => a.every((v, i) => v === b[i]),
};

// ── A deterministic replication schedule with genuine concurrency ────────────
type Event = { tag: "inc"; r: number } | { tag: "gossip"; from: number; to: number };

// Two replicas increment before gossiping (concurrency), repeatedly, then a full
// gossip round to force convergence. Fixed — no RNG needed.
const SCRIPT: Event[] = [
  { tag: "inc", r: 0 },
  { tag: "inc", r: 1 }, // concurrent with the above: naive will lose one here
  { tag: "gossip", from: 0, to: 1 },
  { tag: "inc", r: 2 },
  { tag: "inc", r: 0 }, // concurrent with r2's increment
  { tag: "gossip", from: 1, to: 2 },
  { tag: "gossip", from: 2, to: 0 },
  { tag: "inc", r: 1 },
  { tag: "inc", r: 2 }, // concurrent
  // full gossip round: everyone merges everyone, twice, to converge.
  ...fullGossip(),
  ...fullGossip(),
];

function fullGossip(): Event[] {
  const es: Event[] = [];
  for (let from = 0; from < N; from++) {
    for (let to = 0; to < N; to++) if (from !== to) es.push({ tag: "gossip", from, to });
  }
  return es;
}

const INCS_ISSUED = SCRIPT.filter((e) => e.tag === "inc").length;

/** Run the script, returning the trace: world 0 is all-init, world t is the
 *  system state after event t. Deterministic ⇒ a lawful Store readout. */
function trace<R>(spec: Spec<R>): R[][] {
  const world: R[] = Array.from({ length: N }, () => spec.init());
  const frames: R[][] = [world.slice()];
  for (const e of SCRIPT) {
    if (e.tag === "inc") world[e.r] = spec.inc(world[e.r], e.r);
    else world[e.to] = spec.merge(world[e.to], world[e.from]);
    frames.push(world.slice());
  }
  return frames;
}

/** The system's authoritative value: merge ALL replicas, then read the count.
 *  This is what every replica converges to once gossip completes. */
function systemValue<R>(spec: Spec<R>, world: R[]): number {
  return spec.value(world.reduce((a, b) => spec.merge(a, b)));
}

// ── Operator-law layer (mechanism 2): tests on merge over sample states. ─────
function operatorLawsHold<R>(spec: Spec<R>, samples: R[]): boolean {
  const { merge, eq } = spec;
  for (const a of samples) {
    if (!eq(merge(a, a), a)) return false; // idempotent
    for (const b of samples) {
      if (!eq(merge(a, b), merge(b, a))) return false; // commutative
      if (!eq(merge(a, merge(b, a)), merge(merge(a, b), a))) return false; // assoc (sample)
      if (!eq(merge(merge(a, b), b), merge(a, b))) return false; // b ⊑ a⊔b (monotone/absorb)
    }
  }
  return true;
}

function samplesFor<R>(spec: Spec<R>): R[] {
  // a handful of reachable states from the trace
  const fr = trace(spec);
  return [fr[0][0], fr[3][1], fr[6][2], fr[fr.length - 1][0]];
}

Deno.test("THIN: both CRDTs pass operator laws, converge, and the extend monotonicity sweep is REDUNDANT", () => {
  for (const spec of [naive, gcounter] as Spec<unknown>[]) {
    // operator-law layer (mechanism 2) — discharges convergence
    assert(operatorLawsHold(spec, samplesFor(spec)), `${spec.name}: merge is not a semilattice`);

    const frames = trace(spec);

    // convergence: after the full gossip rounds, all replicas are equal
    const last = frames[frames.length - 1];
    assert(last.every((s) => spec.eq(s, last[0])), `${spec.name}: did not converge`);

    // the extend monotonicity sweep: each replica's value never decreases.
    // Passes for both — and this is the point: it is REDUNDANT, entailed by the
    // monotone operator law. The sweep adds nothing the law layer didn't give.
    const w: Store<number, unknown[]> = store<number, unknown[]>(
      (i: number) => frames[Math.max(0, Math.min(frames.length - 1, i))],
      0,
    );
    const nonDecreasing = (v: Store<number, unknown[]>): boolean => {
      const cur = extract(v), prev = peek(v.pos - 1, v);
      return cur.every((s, r) => spec.value(s as never) >= spec.value(prev[r] as never));
    };
    const idx = Array.from({ length: frames.length - 1 }, (_, k) => k + 1);
    assert(experiment((_s: number) => idx, extend(nonDecreasing, w)).every(Boolean), `${spec.name}: non-monotone`);
    console.log(`${spec.name}: operator laws ✓  converged ✓  monotonic ✓  (extend here is redundant — thin)`);
  }
});

Deno.test("THICK: ΔsystemValue conservation — extend catches the naive counter's lost increments; pointwise + operator laws are BLIND", () => {
  for (const spec of [naive, gcounter] as Spec<unknown>[]) {
    const frames = trace(spec);

    // The extend conservation sweep: systemValue must rise by exactly 1 on an
    // increment event and by exactly 0 on a gossip event. This is a cross-cutting
    // law (op-history vs system state), NOT a merge-operator property — so the
    // mechanism-2 layer cannot discharge it.
    const w: Store<number, unknown[]> = store<number, unknown[]>(
      (i: number) => frames[Math.max(0, Math.min(frames.length - 1, i))],
      0,
    );
    const dSystem = (v: Store<number, unknown[]>): number =>
      systemValue(spec, extract(v) as never) - systemValue(spec, peek(v.pos - 1, v) as never);
    const idx = Array.from({ length: frames.length - 1 }, (_, k) => k + 1);
    const deltas = experiment((_s: number) => idx, extend(dSystem, w));

    const expected = SCRIPT.map((e) => (e.tag === "inc" ? 1 : 0));
    const violations = deltas.filter((d, k) => d !== expected[k]).length;
    const converged = systemValue(spec, frames[frames.length - 1] as never);
    console.log(
      `${spec.name}: converged value=${converged}  issued increments=${INCS_ISSUED}  ` +
        `Δ-conservation violations=${violations}`,
    );

    if (spec.name === "g-counter") {
      assertEquals(violations, 0); // obeys the conservation law
      assertEquals(converged, INCS_ISSUED); // and counts correctly
    } else {
      assert(violations > 0, "expected the naive counter to violate ΔsystemValue conservation");
      assert(converged < INCS_ISSUED, "expected the naive counter to lose increments");
    }
  }
});
