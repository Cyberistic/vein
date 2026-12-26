// Zoom-synchronized crisp SVG background layer ("dots" | "grid" | "numberplane" | "none").

import { useId, type ReactNode } from "react";
import type { VeinViewport } from "../../core/dist/index.js";
import {
  computeAdaptiveGridStep,
  type VeinBackgroundVariant,
  type VeinThemeTokens,
} from "./theme.ts";

export interface BackgroundLayerProps {
  readonly variant: VeinBackgroundVariant;
  readonly viewport: VeinViewport;
  readonly theme: VeinThemeTokens;
}

/**
 * Renders a zoom-synchronized SVG pattern backdrop inside an outer `<svg>` element:
 * - `"dots"`: React Flow / Figma precision dotted grid with subtle 4x4 major dot cadence.
 * - `"grid"`: Architectural hairline minor + major square grid.
 * - `"numberplane"`: Manim coordinate plane with faint origin axes at world (0, 0).
 * - `"none"`: Clean matte blackboard / paper surface.
 */
export function BackgroundLayer({ variant, viewport, theme }: BackgroundLayerProps): ReactNode {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const minorId = `vein-bg-minor-${uid}`;
  const majorId = `vein-bg-major-${uid}`;

  if (variant === "none") {
    return <rect width="100%" height="100%" fill={theme.bg} data-vein-bg="none" />;
  }

  const { screenStep, majorScreenStep } = computeAdaptiveGridStep(viewport.zoom, 28);
  const minorOffX = ((viewport.x % screenStep) + screenStep) % screenStep;
  const minorOffY = ((viewport.y % screenStep) + screenStep) % screenStep;
  const majorOffX = ((viewport.x % majorScreenStep) + majorScreenStep) % majorScreenStep;
  const majorOffY = ((viewport.y % majorScreenStep) + majorScreenStep) % majorScreenStep;

  return (
    <g data-vein-bg={variant}>
      <defs>
        {variant === "dots" ? (
          <>
            <pattern
              id={minorId}
              width={screenStep}
              height={screenStep}
              patternUnits="userSpaceOnUse"
              x={minorOffX}
              y={minorOffY}
            >
              <circle cx={1} cy={1} r={1.05} fill={theme.dotColor} />
            </pattern>
            <pattern
              id={majorId}
              width={majorScreenStep}
              height={majorScreenStep}
              patternUnits="userSpaceOnUse"
              x={majorOffX}
              y={majorOffY}
            >
              <circle cx={1} cy={1} r={1.65} fill={theme.majorDotColor} />
            </pattern>
          </>
        ) : (
          <>
            <pattern
              id={minorId}
              width={screenStep}
              height={screenStep}
              patternUnits="userSpaceOnUse"
              x={minorOffX}
              y={minorOffY}
            >
              <path
                d={`M ${screenStep} 0 L 0 0 0 ${screenStep}`}
                fill="none"
                stroke={theme.gridColor}
                strokeWidth={1}
              />
            </pattern>
            <pattern
              id={majorId}
              width={majorScreenStep}
              height={majorScreenStep}
              patternUnits="userSpaceOnUse"
              x={majorOffX}
              y={majorOffY}
            >
              <path
                d={`M ${majorScreenStep} 0 L 0 0 0 ${majorScreenStep}`}
                fill="none"
                stroke={theme.majorDotColor}
                strokeOpacity={0.35}
                strokeWidth={1}
              />
            </pattern>
          </>
        )}
      </defs>

      <rect width="100%" height="100%" fill={theme.bg} />
      <rect width="100%" height="100%" fill={`url(#${minorId})`} />
      <rect width="100%" height="100%" fill={`url(#${majorId})`} />

      {variant === "numberplane" && (
        <g pointerEvents="none">
          <line
            x1={0}
            y1={viewport.y}
            x2={viewport.width}
            y2={viewport.y}
            stroke={theme.axisColor}
            strokeWidth={1.25}
          />
          <line
            x1={viewport.x}
            y1={0}
            x2={viewport.x}
            y2={viewport.height}
            stroke={theme.axisColor}
            strokeWidth={1.25}
          />
          <circle
            cx={viewport.x}
            cy={viewport.y}
            r={3}
            fill={theme.bg}
            stroke={theme.axisColor}
            strokeWidth={1.25}
          />
        </g>
      )}
    </g>
  );
}
