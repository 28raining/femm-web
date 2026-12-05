"use client";

import { useEffect, useLayoutEffect, useState } from "react";

export type ColorTheme = "dark" | "light";
export type TextScale = "normal" | "medium" | "max";

export const TEXT_SCALE_FACTORS: Record<TextScale, number> = {
  normal: 1,
  medium: 1.15,
  max: 1.3,
};

const THEME_STORAGE_KEY = "femm-theme";
const SCALE_STORAGE_KEY = "femm-text-scale";
const themeListeners = new Set<() => void>();
const scaleListeners = new Set<() => void>();

export function getTheme(): ColorTheme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function setTheme(theme: ColorTheme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode can reject storage; the class still switches for this visit.
  }
  themeListeners.forEach((listener) => listener());
}

export function toggleTheme() {
  setTheme(getTheme() === "dark" ? "light" : "dark");
}

function readStoredTheme(): ColorTheme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function normalizeTextScale(value: string | null): TextScale {
  if (value === "medium" || value === "max") return value;
  return "normal";
}

export function getTextScale(): TextScale {
  if (typeof document === "undefined") return "normal";
  return normalizeTextScale(document.documentElement.getAttribute("data-text-scale"));
}

export function setTextScale(scale: TextScale) {
  if (scale === "normal") {
    document.documentElement.removeAttribute("data-text-scale");
  } else {
    document.documentElement.setAttribute("data-text-scale", scale);
  }
  try {
    localStorage.setItem(SCALE_STORAGE_KEY, scale);
  } catch {
    // Private mode can reject storage; the attribute still switches for this visit.
  }
  scaleListeners.forEach((listener) => listener());
}

function readStoredTextScale(): TextScale {
  try {
    return normalizeTextScale(localStorage.getItem(SCALE_STORAGE_KEY));
  } catch {
    return "normal";
  }
}

/** Re-apply the stored theme and text scale after hydration. The root layout cannot know them at render time. */
export function ThemeBoot() {
  useLayoutEffect(() => {
    setTheme(readStoredTheme());
    setTextScale(readStoredTextScale());
  }, []);
  return null;
}

export function useTheme(): ColorTheme {
  const [theme, setThemeState] = useState<ColorTheme>("dark");
  useEffect(() => {
    const sync = () => setThemeState(getTheme());
    sync();
    themeListeners.add(sync);
    return () => {
      themeListeners.delete(sync);
    };
  }, []);
  return theme;
}

export function useTextScale(): TextScale {
  const [scale, setScaleState] = useState<TextScale>("normal");
  useEffect(() => {
    const sync = () => setScaleState(getTextScale());
    sync();
    scaleListeners.add(sync);
    return () => {
      scaleListeners.delete(sync);
    };
  }, []);
  return scale;
}
