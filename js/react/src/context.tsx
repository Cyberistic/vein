import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  VeinError,
  createVeinEngine,
  type VeinEngine,
  type VeinViewport,
  type VeinWasmSource,
} from "../../core/dist/index.js";

export interface VeinEngineState {
  readonly engine: VeinEngine | null;
  readonly loading: boolean;
  readonly error: Error | null;
}

export interface VeinViewportState {
  readonly viewport: VeinViewport;
  readonly setViewport: (next: VeinViewport | ((prev: VeinViewport) => VeinViewport)) => void;
}

export interface VeinSelectionState {
  readonly selectedIds: ReadonlySet<string>;
  readonly selectNode: (id: string, additive?: boolean) => void;
  readonly selectNodes: (ids: readonly string[], additive?: boolean) => void;
  readonly clearSelection: () => void;
  readonly hoveredId: string | null;
  readonly setHoveredId: (id: string | null) => void;
}

export interface VeinContextValue extends VeinEngineState, VeinViewportState, VeinSelectionState {}

export const DEFAULT_VIEWPORT: VeinViewport = {
  x: 0,
  y: 0,
  zoom: 1,
  width: 960,
  height: 600,
  dpr: 1,
};

const VeinContext = createContext<VeinContextValue | null>(null);

export interface VeinProviderProps {
  readonly wasmSource?: VeinWasmSource;
  readonly engine?: VeinEngine | null;
  readonly initialViewport?: Partial<VeinViewport>;
  readonly children: ReactNode;
}

export function useVeinStateController(options: {
  readonly wasmSource?: VeinWasmSource;
  readonly externalEngine?: VeinEngine | null;
  readonly initialViewport?: Partial<VeinViewport>;
}): VeinContextValue {
  const [loadedEngine, setLoadedEngine] = useState<VeinEngine | null>(null);
  const [loading, setLoading] = useState<boolean>(
    options.externalEngine == null && options.wasmSource !== undefined,
  );
  const [error, setError] = useState<Error | null>(null);

  const [viewport, setViewport] = useState<VeinViewport>(() => ({
    x: options.initialViewport?.x ?? DEFAULT_VIEWPORT.x,
    y: options.initialViewport?.y ?? DEFAULT_VIEWPORT.y,
    zoom: options.initialViewport?.zoom ?? DEFAULT_VIEWPORT.zoom,
    width: options.initialViewport?.width ?? DEFAULT_VIEWPORT.width,
    height: options.initialViewport?.height ?? DEFAULT_VIEWPORT.height,
    dpr: options.initialViewport?.dpr ?? 1,
  }));

  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    if (options.externalEngine != null || options.wasmSource === undefined) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let owned: VeinEngine | null = null;
    setLoading(true);
    setError(null);

    createVeinEngine(options.wasmSource)
      .then((eng) => {
        if (cancelled) {
          eng.dispose();
          return;
        }
        owned = eng;
        setLoadedEngine(eng);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setError(
          err instanceof Error
            ? err
            : new VeinError("LOAD_FAILED", `failed to initialize Vein engine: ${String(err)}`),
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
      if (owned !== null) {
        owned.dispose();
      }
      setLoadedEngine(null);
    };
  }, [options.externalEngine, options.wasmSource]);

  const selectNode = useCallback((id: string, additive = false) => {
    setSelectedIds((prev) => {
      if (!additive) {
        return new Set([id]);
      }
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectNodes = useCallback((ids: readonly string[], additive = false) => {
    setSelectedIds((prev) => {
      const next = additive ? new Set(prev) : new Set<string>();
      for (const id of ids) {
        next.add(id);
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  const engine = options.externalEngine ?? loadedEngine;

  return useMemo<VeinContextValue>(
    () => ({
      engine,
      loading,
      error,
      viewport,
      setViewport,
      selectedIds,
      selectNode,
      selectNodes,
      clearSelection,
      hoveredId,
      setHoveredId,
    }),
    [engine, loading, error, viewport, selectedIds, selectNode, selectNodes, clearSelection, hoveredId],
  );
}

/** Optional provider sharing one Blood WASM `VeinEngine`, viewport, and selection across hooks. */
export function VeinProvider({
  wasmSource,
  engine,
  initialViewport,
  children,
}: VeinProviderProps): ReactNode {
  const value = useVeinStateController({
    ...(wasmSource !== undefined ? { wasmSource } : {}),
    ...(engine !== undefined ? { externalEngine: engine } : {}),
    ...(initialViewport !== undefined ? { initialViewport } : {}),
  });
  return <VeinContext.Provider value={value}>{children}</VeinContext.Provider>;
}

export function useOptionalVeinContext(): VeinContextValue | null {
  return useContext(VeinContext);
}

export function VeinContextBridge({
  value,
  children,
}: {
  readonly value: VeinContextValue;
  readonly children: ReactNode;
}): ReactNode {
  return <VeinContext.Provider value={value}>{children}</VeinContext.Provider>;
}

function useRequiredVeinContext(hookName: string): VeinContextValue {
  const ctx = useContext(VeinContext);
  if (ctx === null) {
    throw new VeinError(
      "INVALID_ARG",
      `${hookName}() must be called inside <VeinProvider> or <VeinFlow>`,
    );
  }
  return ctx;
}

/** Access the active Blood WASM `VeinEngine` instance, loading status, and load error. */
export function useVeinEngine(): VeinEngineState {
  const { engine, loading, error } = useRequiredVeinContext("useVeinEngine");
  return { engine, loading, error };
}

/** Read and update the shared f64 pan/zoom camera viewport. */
export function useVeinViewport(): VeinViewportState {
  const { viewport, setViewport } = useRequiredVeinContext("useVeinViewport");
  return { viewport, setViewport };
}

/** Read and mutate selected and hovered node IDs. */
export function useVeinSelection(): VeinSelectionState {
  const { selectedIds, selectNode, selectNodes, clearSelection, hoveredId, setHoveredId } =
    useRequiredVeinContext("useVeinSelection");
  return { selectedIds, selectNode, selectNodes, clearSelection, hoveredId, setHoveredId };
}
