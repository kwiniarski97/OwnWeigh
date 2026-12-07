// Pure path resampling so two different shapes can be morphed point by point with Skia's
// `interpolate`. Handles only the commands our shapes emit: M, L, A (circular or elliptical,
// no x-axis rotation) and Z. Kept free of Skia so vitest can run it.

export type SkPathLike = string;
type Pt = readonly [number, number];

const ARC_STEPS = 24;
const f = (n: number): string => (Math.round(n * 100) / 100).toString();

/** SVG endpoint arc -> centre parameterisation (SVG 1.1 F.6.5), flattened to `ARC_STEPS` points after `from`. */
function flattenArc(
  from: Pt,
  rxIn: number,
  ryIn: number,
  largeArc: boolean,
  sweep: boolean,
  to: Pt,
): Pt[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) return [to];
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  // Radii too small for the chord are scaled up until the arc is a half ellipse.
  const lambda = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx;
  const den = rx * rx * dy * dy + ry * ry * dx * dx;
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(num / den, 0));
  const cxp = (coef * rx * dy) / ry;
  const cyp = (-coef * ry * dx) / rx;
  const cx = cxp + (from[0] + to[0]) / 2;
  const cy = cyp + (from[1] + to[1]) / 2;
  const theta1 = Math.atan2((dy - cyp) / ry, (dx - cxp) / rx);
  const theta2 = Math.atan2((-dy - cyp) / ry, (-dx - cxp) / rx);
  let delta = theta2 - theta1;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 1; i < ARC_STEPS; i++) {
    const a = theta1 + (delta * i) / ARC_STEPS;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  out.push(to);
  return out;
}

/** Dense polyline of the path; Z adds the line back to the subpath start. */
function flatten(d: string): Pt[] {
  const tokens = d.match(/[MLAZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const pts: Pt[] = [];
  let i = 0;
  let cmd = '';
  let start: Pt = [0, 0];
  let cur: Pt = [0, 0];
  const num = () => Number(tokens[i++]);
  const push = (p: Pt) => {
    pts.push(p);
    cur = p;
  };
  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[MLAZ]$/i.test(tok)) {
      cmd = tok.toUpperCase();
      i++;
      if (cmd === 'Z') {
        if (pts.length > 0) push(start);
        continue;
      }
    }
    if (cmd === 'M') {
      const p: Pt = [num(), num()];
      start = p;
      push(p);
      cmd = 'L'; // extra pairs after M are implicit lineto
    } else if (cmd === 'L') {
      push([num(), num()]);
    } else if (cmd === 'A') {
      const rx = num();
      const ry = num();
      num(); // x-axis rotation: our shapes never rotate
      const large = num() !== 0;
      const sweep = num() !== 0;
      const to: Pt = [num(), num()];
      for (const p of flattenArc(cur, rx, ry, large, sweep, to)) push(p);
    } else {
      i++; // unsupported token, skip it rather than loop forever
    }
  }
  return pts;
}

/** `samples` points spread evenly by arc length, first and last point being the path's ends. */
function resample(pts: Pt[], samples: number): Pt[] {
  if (pts.length === 0) return Array.from({ length: samples }, () => [0, 0] as Pt);
  const cum = [0];
  for (let k = 1; k < pts.length; k++) {
    cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  }
  const total = cum[cum.length - 1];
  const out: Pt[] = [];
  let seg = 1;
  for (let s = 0; s < samples; s++) {
    if (total === 0 || pts.length === 1) {
      out.push(pts[0]);
      continue;
    }
    const target = samples === 1 ? 0 : (total * s) / (samples - 1);
    while (seg < pts.length - 1 && cum[seg] < target) seg++;
    const len = cum[seg] - cum[seg - 1];
    const u = len === 0 ? 0 : (target - cum[seg - 1]) / len;
    out.push([
      pts[seg - 1][0] + (pts[seg][0] - pts[seg - 1][0]) * u,
      pts[seg - 1][1] + (pts[seg][1] - pts[seg - 1][1]) * u,
    ]);
  }
  return out;
}

const toPath = (pts: Pt[]): string =>
  pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${f(p[0])} ${f(p[1])}`).join(' ');

/** Both paths as M + L polylines with the same number of points, so Skia can interpolate between them. */
export function resampleToCommonPath(
  a: SkPathLike,
  b: SkPathLike,
  samples = 64,
): [SkPathLike, SkPathLike] {
  const n = Math.max(2, Math.floor(samples));
  return [toPath(resample(flatten(a), n)), toPath(resample(flatten(b), n))];
}
