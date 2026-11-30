"use client";

import { useEffect, useLayoutEffect, useState } from "react";

export type ColorTheme = "dark" | "light";

const STORAGE_KEY = "femm-theme";
const listeners = new Set<() => void>();

export function getTheme(): ColorTheme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function setTheme(theme: ColorTheme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Private mode can reject storage; the class still switches for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function toggleTheme() {
  setTheme(getTheme() === "dark" ? "light" : "dark");
}

function readStoredTheme(): ColorTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/** Re-apply the stored theme after hydration. The root layout cannot know it at render time. */
export function ThemeBoot() {
  useLayoutEffect(() => {
    setTheme(readStoredTheme());
  }, []);
  return null;
}

export function useTheme(): ColorTheme {
  const [theme, setThemeState] = useState<ColorTheme>("dark");
  useEffect(() => {
    const sync = () => setThemeState(getTheme());
    sync();
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return theme;
}
