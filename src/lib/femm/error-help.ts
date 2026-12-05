import type { PhysicsType } from "./types";

export const FEMM_DOCS_URLS = {
  documentation: "https://www.femm.info/doku/doku.php?id=documentation",
  faq: "https://www.femm.info/doku/doku.php?id=faq",
  openBoundary: "https://www.femm.info/doku/doku.php?id=openboundaryexample",
  magneticsTutorial: "https://www.femm.info/doku/doku.php?id=magneticstutorial",
  electrostaticsTutorial: "https://www.femm.info/doku/doku.php?id=electrostaticstutorial",
  heatFlowTutorial: "https://www.femm.info/doku/doku.php?id=heatflowtutorial",
} as const;

export interface ErrorHelpInfo {
  label: string;
  url: string;
  hint?: string;
}

/**
 * Maps a FEMM solver / mesher / preprocessor error message to the most relevant
 * official femm.info documentation page and an optional concise inline tip.
 */
export function getErrorHelp(message: string, physics: PhysicsType): ErrorHelpInfo {
  const lower = message.toLowerCase();

  if (
    lower.includes("material properties have not been defined") ||
    lower.includes("block label")
  ) {
    const tutorialUrl =
      physics === 0
        ? FEMM_DOCS_URLS.magneticsTutorial
        : physics === 1
          ? FEMM_DOCS_URLS.electrostaticsTutorial
          : physics === 2
            ? FEMM_DOCS_URLS.heatFlowTutorial
            : FEMM_DOCS_URLS.documentation;
    return {
      label: "FEMM Block Labels Help",
      url: tutorialUrl,
      hint: "Place a Block Label (B) with a material in every enclosed region.",
    };
  }

  if (
    lower.includes("open boundary") ||
    lower.includes("makeabc") ||
    lower.includes("iabc")
  ) {
    return {
      label: "FEMM Open Boundary Guide",
      url: FEMM_DOCS_URLS.openBoundary,
    };
  }

  if (
    lower.includes("mesh") ||
    lower.includes("triangle") ||
    lower.includes("tangle") ||
    lower.includes("pslg") ||
    lower.includes("intersect") ||
    lower.includes("singular") ||
    lower.includes("converg") ||
    lower.includes("boundary") ||
    lower.includes("solver")
  ) {
    return {
      label: "FEMM FAQ & Troubleshooting",
      url: FEMM_DOCS_URLS.faq,
    };
  }

  return {
    label: "FEMM Docs",
    url: FEMM_DOCS_URLS.documentation,
  };
}
