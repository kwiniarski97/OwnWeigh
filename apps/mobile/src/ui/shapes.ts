// Pure SVG path strings for the Skia shapes, so vitest can check them without a native runtime.

const f = (n: number): string => (Math.round(n * 100) / 100).toString();

/** Scalloped "cookie": `lobes` outer arcs that peak at rOuter, joined in valleys at rInner. */
export function scallopPath(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  lobes: number,
): string {
  const step = (2 * Math.PI) / lobes;
  const valley = (i: number) => {
    const a = -Math.PI / 2 + i * step;
    return [cx + rInner * Math.cos(a), cy + rInner * Math.sin(a)] as const;
  };
  const chord = 2 * rInner * Math.sin(step / 2);
  const sagitta = Math.max(rOuter - rInner * Math.cos(step / 2), 0.01);
  const arcR = (chord * chord) / 4 / (2 * sagitta) + sagitta / 2;
  const [x0, y0] = valley(0);
  let d = `M${f(x0)} ${f(y0)}`;
  for (let i = 1; i <= lobes; i++) {
    const [x, y] = i === lobes ? [x0, y0] : valley(i);
    d += ` A${f(arcR)} ${f(arcR)} 0 0 1 ${f(x)} ${f(y)}`;
  }
  return `${d} Z`;
}

/** Sine line from x = 0 to width * progress, centered vertically. At progress 0 it is only the start point. */
export function wavyPath(
  width: number,
  height: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  progress: number,
): string {
  const end = width * Math.min(Math.max(progress, 0), 1);
  const y = (x: number) =>
    height / 2 + amplitude * Math.sin((2 * Math.PI * x) / wavelength + phase);
  let d = `M0 ${f(y(0))}`;
  if (end <= 0) return d;
  const step = 2;
  for (let x = step; x < end; x += step) d += ` L${f(x)} ${f(y(x))}`;
  return `${d} L${f(end)} ${f(y(end))}`;
}

/** Check mark centered at (cx, cy), `size` wide. */
export function checkPath(cx: number, cy: number, size: number): string {
  const x0 = cx - size / 2;
  return `M${f(x0)} ${f(cy)} L${f(cx - size * 0.1)} ${f(cy + size * 0.3)} L${f(cx + size / 2)} ${f(cy - size * 0.3)}`;
}
