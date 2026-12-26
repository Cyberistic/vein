// React hook driving smooth rAF graph transitions with mid-flight interruption continuity.

import { useEffect, useRef, useState } from "react";
import type { VeinNode } from "../../../core/dist/index.js";
import { interpolateNodes } from "./morph.ts";
import type { TransitionedNode, VeinTransitionConfig } from "./types.ts";

/**
 * Smoothly interpolates `nodes` over `config.durationMs` using `requestAnimationFrame`.
 * Snaps instantaneously with zero overhead when disabled, `durationMs <= 0`, or in Node/SSR.
 */
export function useGraphTransition<TData>(
  nodes: readonly VeinNode<TData>[],
  config?: VeinTransitionConfig,
): readonly TransitionedNode<TData>[] {
  const durationMs = config?.enabled === false ? 0 : (config?.durationMs ?? 0);
  const rateFunc = config?.rateFunc ?? "manim-smooth";
  const stagger = config?.stagger ?? 0.25;
  const ranks = config?.ranks;

  const [displayNodes, setDisplayNodes] = useState<readonly TransitionedNode<TData>[]>(nodes);
  const currentRef = useRef<readonly TransitionedNode<TData>[]>(nodes);
  const prevInputRef = useRef<readonly VeinNode<TData>[]>(nodes);

  useEffect(() => {
    if (prevInputRef.current === nodes) {
      return;
    }
    const fromSnapshot = currentRef.current;
    prevInputRef.current = nodes;

    if (durationMs <= 0 || typeof requestAnimationFrame === "undefined") {
      currentRef.current = nodes;
      setDisplayNodes(nodes);
      return;
    }

    let rafId = 0;
    const startMs = performance.now();
    const opts = {
      rateFunc,
      stagger,
      ...(ranks !== undefined ? { ranks } : {}),
    };

    const tick = (now: number): void => {
      const t = Math.min(1, Math.max(0, (now - startMs) / durationMs));
      const frame = interpolateNodes(fromSnapshot, nodes, t, opts);
      currentRef.current = frame;
      setDisplayNodes(frame);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [nodes, durationMs, rateFunc, stagger, ranks]);

  return durationMs <= 0 ? nodes : displayNodes;
}
