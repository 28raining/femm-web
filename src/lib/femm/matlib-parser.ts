import type {
  AnyMaterial,
  BHPoint,
  CurrMaterial,
  ElecMaterial,
  HeatMaterial,
  MagMaterial,
  PhysicsType,
  TKPoint,
} from "./types";

export interface MaterialLibraryItem {
  folderPath: string[];
  material: AnyMaterial;
}

function unquote(val: string): string {
  const trimmed = val.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseMaterialLibraryDat(
  physics: PhysicsType,
  text: string
): MaterialLibraryItem[] {
  const lines = text.split(/\r?\n/);
  const items: MaterialLibraryItem[] = [];
  const folderStack: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line === "<BeginFolder>") {
      let name = "Folder";
      if (i + 1 < lines.length && lines[i + 1].trim().startsWith("<FolderName>")) {
        const eq = lines[i + 1].indexOf("=");
        if (eq >= 0) name = unquote(lines[i + 1].slice(eq + 1));
        i += 2;
      } else {
        i += 1;
      }
      folderStack.push(name);
      continue;
    }
    if (line === "<EndFolder>") {
      folderStack.pop();
      i += 1;
      continue;
    }
    if (line === "<BeginBlock>") {
      i += 1;
      const props: Record<string, string> = {};
      const curvePts: Array<[number, number]> = [];
      let expectedPts = 0;

      while (i < lines.length && lines[i].trim() !== "<EndBlock>") {
        const l = lines[i].trim();
        if (expectedPts > 0 && !l.startsWith("<")) {
          const parts = l.split(/\s+/).map(Number);
          if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
            curvePts.push([parts[0], parts[1]]);
          }
          expectedPts -= 1;
          i += 1;
          continue;
        }
        const eq = l.indexOf("=");
        if (eq > 0 && l.startsWith("<")) {
          const key = l.slice(0, eq).trim();
          const val = l.slice(eq + 1).trim();
          props[key] = val;
          if (key === "<BHPoints>" || key === "<TKPoints>") {
            expectedPts = parseInt(val, 10) || 0;
          }
        }
        i += 1;
      }

      const name = unquote(props["<BlockName>"] || "Unnamed Material");
      const num = (k: string, def = 0) => {
        const v = parseFloat(props[k]);
        return Number.isFinite(v) ? v : def;
      };

      let material: AnyMaterial;
      if (physics === 0) {
        const bhCurve: BHPoint[] = curvePts.map(([b, h]) => ({ b, h }));
        const m: MagMaterial = {
          name,
          muX: num("<Mu_x>", 1),
          muY: num("<Mu_y>", 1),
          hc: num("<H_c>", 0),
          jRe: num("<J_re>", 0),
          jIm: num("<J_im>", 0),
          sigma: num("<Sigma>", 0),
          lamD: num("<d_lam>", 0),
          phiH: num("<Phi_h>", 0),
          phiHx: num("<Phi_hx>", 0),
          phiHy: num("<Phi_hy>", 0),
          lamType: Math.round(num("<LamType>", 0)),
          lamFill: num("<LamFill>", 1),
          nStrands: Math.round(num("<NStrands>", 0)),
          wireD: num("<WireD>", 0),
          bhCurve,
        };
        material = m;
      } else if (physics === 1) {
        const m: ElecMaterial = {
          name,
          ex: num("<ex>", 1),
          ey: num("<ey>", 1),
          qv: num("<qv>", 0),
        };
        material = m;
      } else if (physics === 2) {
        const tkCurve: TKPoint[] = curvePts.map(([t, k]) => ({ t, k }));
        const m: HeatMaterial = {
          name,
          kx: num("<Kx>", 1),
          ky: num("<Ky>", 1),
          kt: num("<Kt>", 0),
          qv: num("<qv>", 0),
          tkCurve,
        };
        material = m;
      } else {
        const m: CurrMaterial = {
          name,
          ox: num("<ox>", 0),
          oy: num("<oy>", 0),
          ex: num("<ex>", 1),
          ey: num("<ey>", 1),
          ltx: num("<ltx>", 0),
          lty: num("<lty>", 0),
        };
        material = m;
      }

      items.push({
        folderPath: [...folderStack],
        material,
      });
    }
    i += 1;
  }

  return items;
}
