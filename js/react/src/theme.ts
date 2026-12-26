// First-class Manim / 3Blue1Brown, Paper Monograph, Studio, Light, and Dark design tokens for @vein/react.

export type VeinFlowTheme = "manim" | "manim-paper" | "studio" | "light" | "dark";

export type VeinBackgroundVariant = "dots" | "grid" | "numberplane" | "none";

export const VEIN_FLOW_THEMES = ["manim", "manim-paper", "studio", "light", "dark"] as const;
export const VEIN_BACKGROUND_VARIANTS = ["dots", "grid", "numberplane", "none"] as const;

export interface VeinThemeTokens {
  readonly id: VeinFlowTheme;
  readonly isLight: boolean;
  readonly bg: string;
  readonly bgRgb: readonly [number, number, number];
  readonly bgCenterRgb: readonly [number, number, number];
  readonly surface: string;
  readonly stroke: string;
  readonly text: string;
  readonly mutedText: string;
  readonly accentBlue: string;
  readonly accentGold: string;
  readonly accentGreen: string;
  readonly accentCoral: string;
  readonly accentPurple: string;
  readonly dotColor: string;
  readonly dotRgba: readonly [number, number, number, number];
  readonly majorDotColor: string;
  readonly majorDotRgba: readonly [number, number, number, number];
  readonly gridColor: string;
  readonly gridRgba: readonly [number, number, number, number];
  readonly axisColor: string;
  readonly axisRgba: readonly [number, number, number, number];
  readonly pillBg: string;
  readonly fontMath: string;
  readonly fontMono: string;
  readonly defaultFillRgba: number;
  readonly defaultBorderRgba: number;
  readonly selectedBorderRgba: number;
  readonly hoveredBorderRgba: number;
  readonly defaultEdgeRgba: number;
  readonly selectedEdgeRgba: number;
}

const FONT_MATH = '"STIX Two Text", "CMU Serif", Georgia, serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export const VEIN_THEMES: Readonly<Record<VeinFlowTheme, VeinThemeTokens>> = {
  manim: {
    id: "manim",
    isLight: false,
    bg: "#0A0D12",
    bgRgb: [0.039, 0.051, 0.071],
    bgCenterRgb: [0.055, 0.075, 0.106],
    surface: "#121721",
    stroke: "#58C4DD",
    text: "#ECEFF4",
    mutedText: "#8C98A9",
    accentBlue: "#58C4DD",
    accentGold: "#F0AC5F",
    accentGreen: "#83C167",
    accentCoral: "#FC6255",
    accentPurple: "#9A72AC",
    dotColor: "rgba(236, 239, 244, 0.22)",
    dotRgba: [0.925, 0.937, 0.957, 0.22],
    majorDotColor: "rgba(88, 196, 221, 0.44)",
    majorDotRgba: [0.345, 0.769, 0.867, 0.44],
    gridColor: "rgba(88, 196, 221, 0.085)",
    gridRgba: [0.345, 0.769, 0.867, 0.085],
    axisColor: "rgba(88, 196, 221, 0.28)",
    axisRgba: [0.345, 0.769, 0.867, 0.28],
    pillBg: "#0A0D12",
    fontMath: FONT_MATH,
    fontMono: FONT_MONO,
    defaultFillRgba: 0x1217_21ff,
    defaultBorderRgba: 0x58c4_ddff,
    selectedBorderRgba: 0xf0ac_5fff,
    hoveredBorderRgba: 0x83c1_67ff,
    defaultEdgeRgba: 0x58c4_ddb8,
    selectedEdgeRgba: 0xf0ac_5fff,
  },
  "manim-paper": {
    id: "manim-paper",
    isLight: true,
    bg: "#FAF8F3",
    bgRgb: [0.980, 0.973, 0.953],
    bgCenterRgb: [0.992, 0.988, 0.976],
    surface: "#FFFFFF",
    stroke: "#236B8E",
    text: "#181C24",
    mutedText: "#5B6472",
    accentBlue: "#58C4DD",
    accentGold: "#F0AC5F",
    accentGreen: "#83C167",
    accentCoral: "#FC6255",
    accentPurple: "#9A72AC",
    dotColor: "rgba(24, 28, 36, 0.20)",
    dotRgba: [0.094, 0.110, 0.141, 0.20],
    majorDotColor: "rgba(35, 107, 142, 0.42)",
    majorDotRgba: [0.137, 0.420, 0.557, 0.42],
    gridColor: "rgba(35, 107, 142, 0.095)",
    gridRgba: [0.137, 0.420, 0.557, 0.095],
    axisColor: "rgba(35, 107, 142, 0.30)",
    axisRgba: [0.137, 0.420, 0.557, 0.30],
    pillBg: "#FAF8F3",
    fontMath: FONT_MATH,
    fontMono: FONT_MONO,
    defaultFillRgba: 0xffff_ffff,
    defaultBorderRgba: 0x236b_8eff,
    selectedBorderRgba: 0xc97b_1eff,
    hoveredBorderRgba: 0x3b8c_3cff,
    defaultEdgeRgba: 0x236b_8ec0,
    selectedEdgeRgba: 0xc97b_1eff,
  },
  studio: {
    id: "studio",
    isLight: false,
    bg: "#09070A",
    bgRgb: [0.028, 0.025, 0.032],
    bgCenterRgb: [0.068, 0.032, 0.045],
    surface: "#16090E",
    stroke: "#DC1F3A",
    text: "#F4EFE4",
    mutedText: "#9B8E93",
    accentBlue: "#58C4DD",
    accentGold: "#F7B955",
    accentGreen: "#38D9C0",
    accentCoral: "#DC1F3A",
    accentPurple: "#9A72AC",
    dotColor: "rgba(220, 31, 58, 0.24)",
    dotRgba: [0.863, 0.122, 0.227, 0.24],
    majorDotColor: "rgba(244, 239, 228, 0.24)",
    majorDotRgba: [0.957, 0.937, 0.894, 0.24],
    gridColor: "rgba(220, 31, 58, 0.09)",
    gridRgba: [0.863, 0.122, 0.227, 0.09],
    axisColor: "rgba(247, 185, 85, 0.28)",
    axisRgba: [0.969, 0.725, 0.333, 0.28],
    pillBg: "#09070A",
    fontMath: FONT_MATH,
    fontMono: FONT_MONO,
    defaultFillRgba: 0x1609_0eff,
    defaultBorderRgba: 0xdc1f_3aff,
    selectedBorderRgba: 0xf7b9_55ff,
    hoveredBorderRgba: 0xff6b_57ff,
    defaultEdgeRgba: 0xc823_3ca8,
    selectedEdgeRgba: 0xf7b9_55ff,
  },
  light: {
    id: "light",
    isLight: true,
    bg: "#F7F8FA",
    bgRgb: [0.969, 0.973, 0.980],
    bgCenterRgb: [0.988, 0.990, 0.994],
    surface: "#FFFFFF",
    stroke: "#334155",
    text: "#0F172A",
    mutedText: "#64748B",
    accentBlue: "#2563EB",
    accentGold: "#D97706",
    accentGreen: "#16A34A",
    accentCoral: "#DC2626",
    accentPurple: "#7C3AED",
    dotColor: "rgba(15, 23, 42, 0.18)",
    dotRgba: [0.059, 0.090, 0.165, 0.18],
    majorDotColor: "rgba(37, 99, 235, 0.34)",
    majorDotRgba: [0.145, 0.388, 0.922, 0.34],
    gridColor: "rgba(15, 23, 42, 0.075)",
    gridRgba: [0.059, 0.090, 0.165, 0.075],
    axisColor: "rgba(37, 99, 235, 0.26)",
    axisRgba: [0.145, 0.388, 0.922, 0.26],
    pillBg: "#F7F8FA",
    fontMath: FONT_MATH,
    fontMono: FONT_MONO,
    defaultFillRgba: 0xffff_ffff,
    defaultBorderRgba: 0x3341_55ff,
    selectedBorderRgba: 0x2563_ebff,
    hoveredBorderRgba: 0x0ea5_e9ff,
    defaultEdgeRgba: 0x4755_69b8,
    selectedEdgeRgba: 0x2563_ebff,
  },
  dark: {
    id: "dark",
    isLight: false,
    bg: "#111318",
    bgRgb: [0.067, 0.075, 0.094],
    bgCenterRgb: [0.086, 0.098, 0.125],
    surface: "#1B1F27",
    stroke: "#64748B",
    text: "#F1F5F9",
    mutedText: "#94A3B8",
    accentBlue: "#58C4DD",
    accentGold: "#F0AC5F",
    accentGreen: "#83C167",
    accentCoral: "#FC6255",
    accentPurple: "#9A72AC",
    dotColor: "rgba(241, 245, 249, 0.20)",
    dotRgba: [0.945, 0.961, 0.976, 0.20],
    majorDotColor: "rgba(88, 196, 221, 0.38)",
    majorDotRgba: [0.345, 0.769, 0.867, 0.38],
    gridColor: "rgba(148, 163, 184, 0.09)",
    gridRgba: [0.580, 0.639, 0.722, 0.09],
    axisColor: "rgba(88, 196, 221, 0.25)",
    axisRgba: [0.345, 0.769, 0.867, 0.25],
    pillBg: "#111318",
    fontMath: FONT_MATH,
    fontMono: FONT_MONO,
    defaultFillRgba: 0x1b1f_27ff,
    defaultBorderRgba: 0x6474_8bff,
    selectedBorderRgba: 0x58c4_ddff,
    hoveredBorderRgba: 0xf0ac_5fff,
    defaultEdgeRgba: 0x94a3_b8b0,
    selectedEdgeRgba: 0x58c4_ddff,
  },
};

export function resolveVeinTheme(theme?: VeinFlowTheme): VeinThemeTokens {
  if (theme !== undefined && theme in VEIN_THEMES) {
    return VEIN_THEMES[theme];
  }
  return VEIN_THEMES.studio;
}

export function defaultBackgroundForTheme(_theme?: VeinFlowTheme): VeinBackgroundVariant {
  return "dots";
}

/**
 * Compute power-of-2 adaptive screen-space grid spacing so dots/grids stay crisp
 * without moire shimmering at any zoom level.
 */
export function computeAdaptiveGridStep(
  zoom: number,
  baseWorldStep = 28,
): { readonly worldStep: number; readonly screenStep: number; readonly majorScreenStep: number } {
  const safeZoom = Math.max(1e-6, Number.isFinite(zoom) ? zoom : 1);
  const rawScreen = baseWorldStep * safeZoom;
  const level = Math.floor(Math.log2(Math.max(1, 20 / Math.max(rawScreen, 1e-4))));
  const worldStep = baseWorldStep * Math.pow(2, Math.max(0, level));
  const screenStep = Math.max(12, Math.min(96, worldStep * safeZoom));
  return { worldStep, screenStep, majorScreenStep: screenStep * 4 };
}
