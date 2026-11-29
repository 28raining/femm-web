import type { ColormapId } from "../store/workspace-store";

type RGB = [number, number, number];

const STOPS: Record<ColormapId, Array<[number, RGB]>> = {
  turbo: [
    [0.0, [48, 18, 59]],
    [0.14, [69, 91, 205]],
    [0.28, [42, 168, 224]],
    [0.42, [34, 217, 152]],
    [0.57, [154, 235, 68]],
    [0.71, [242, 198, 54]],
    [0.85, [242, 102, 34]],
    [1.0, [122, 4, 3]],
  ],
  viridis: [
    [0.0, [68, 1, 84]],
    [0.25, [59, 82, 139]],
    [0.5, [33, 145, 140]],
    [0.75, [94, 201, 98]],
    [1.0, [253, 231, 37]],
  ],
  inferno: [
    [0.0, [0, 0, 4]],
    [0.2, [66, 10, 104]],
    [0.4, [147, 38, 103]],
    [0.6, [221, 81, 58]],
    [0.8, [252, 165, 10]],
    [1.0, [252, 255, 164]],
  ],
  femm: [
    [0.0, [30, 0, 140]],
    [0.2, [0, 75, 255]],
    [0.4, [0, 210, 210]],
    [0.55, [40, 220, 40]],
    [0.72, [240, 235, 20]],
    [0.88, [255, 95, 15]],
    [1.0, [235, 35, 210]],
  ],
  coolwarm: [
    [0.0, [59, 76, 192]],
    [0.25, [124, 159, 249]],
    [0.5, [221, 221, 221]],
    [0.75, [244, 154, 123]],
    [1.0, [180, 4, 38]],
  ],
};

export function buildColormapLUT(id: ColormapId): Uint8Array {
  const stops = STOPS[id] || STOPS.turbo;
  const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const span = Math.max(1e-6, s1[0] - s0[0]);
    const u = Math.max(0, Math.min(1, (t - s0[0]) / span));
    lut[i * 4] = Math.round(s0[1][0] + (s1[1][0] - s0[1][0]) * u);
    lut[i * 4 + 1] = Math.round(s0[1][1] + (s1[1][1] - s0[1][1]) * u);
    lut[i * 4 + 2] = Math.round(s0[1][2] + (s1[1][2] - s0[1][2]) * u);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

export function getColormapCssGradient(id: ColormapId): string {
  const stops = STOPS[id] || STOPS.turbo;
  const parts = stops.map(
    ([t, [r, g, b]]) => `rgb(${r},${g},${b}) ${(t * 100).toFixed(1)}%`
  );
  return `linear-gradient(to top, ${parts.join(", ")})`;
}
