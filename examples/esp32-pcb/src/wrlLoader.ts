// Zero-dependency KiCad VRML97 (.wrl) -> @vein/gl3d geometry & PBR material loader.
// Uses @vein/gl3d's `parseWrlGeometry` directly on official KiCad 8.0.8 `.wrl` packages,
// converts KiCad 0.1-inch Z-up coordinates (* 2.54 mm, -90 deg X) into Y-up millimeters,
// computes tight local AABBs for ray-box picking, and calibrates hardware PBR materials.

import {
  mat4ComposeTRS,
  parseWrlGeometry,
  transformGeometry,
  type GeometryData,
  type PbrMaterial,
  type Vec3,
  type WrlMaterial,
} from '../../../js/gl3d/dist/index.js';
import { MODEL_FILES, type ModelKey } from './esp32Board';

/** KiCad VRML97 unit scale: 1.0 WRL unit = 0.1 inch = 2.54 mm. */
const KICAD_WRL_TO_MM = 2.54;
const ROT_ZUP_TO_YUP = mat4ComposeTRS([0, 0, 0], [-Math.PI / 2, 0, 0]);

export interface LoadedWrlPart {
  readonly name: string;
  readonly rawMaterial: WrlMaterial;
  readonly geometry: GeometryData;
}

export interface LoadedModelAsset {
  readonly key: ModelKey;
  readonly parts: readonly LoadedWrlPart[];
  readonly triangles: number;
  readonly vertices: number;
  readonly min: Vec3;
  readonly max: Vec3;
}

const modelCache = new Map<ModelKey, Promise<LoadedModelAsset>>();

function hexToLinearVec3(hex: string): Vec3 {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const srgb = (v: number) => Math.pow(v / 255, 2.2);
  return [srgb((n >> 16) & 255), srgb((n >> 8) & 255), srgb(n & 255)];
}

/** Calibrate a KiCad WRL material for darkroom Apple-Keynote hardware studio PBR rendering. */
export function buildKiCadPbrMaterial(
  compId: string,
  partName: string,
  raw: WrlMaterial,
  ledOverride?: string,
): PbrMaterial {
  const upper = partName.toUpperCase();
  const [r, g, b] = raw.color;

  if (ledOverride && (upper.includes('GREEN') || upper.includes('LED') || upper.includes('LENS'))) {
    const col = hexToLinearVec3(ledOverride);
    return {
      color: col,
      emissive: col,
      emissiveIntensity: 1.55,
      metallic: 0.05,
      roughness: 0.18,
      opacity: 0.96,
      blend: 'alpha',
      doubleSided: true,
    };
  }

  let color: Vec3 = [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
  let metallic = raw.metallic;
  let roughness = Math.max(0.18, Math.min(0.82, raw.roughness));
  let emissive: Vec3 = [0, 0, 0];
  let emissiveIntensity = 0;

  if (upper.includes('PIN-02') || upper.includes('GOLD')) {
    color = [0.92, 0.62, 0.14];
    metallic = 0.94;
    roughness = 0.22;
    if (compId === 'J2' || compId === 'J3') {
      emissive = [0.34, 0.20, 0.03];
      emissiveIntensity = 0.30;
    }
  } else if (upper.includes('PIN-01') || upper.includes('SILVER') || upper.includes('TIN')) {
    color = [0.68, 0.72, 0.78];
    metallic = 0.90;
    roughness = 0.26;
  } else if (upper.includes('MET-COPPER')) {
    color = [0.80, 0.36, 0.10];
    metallic = 0.92;
    roughness = 0.24;
  } else if (upper.includes('MET-ALUMINUM') || upper.includes('MET-')) {
    color = [0.64, 0.68, 0.74];
    metallic = 0.90;
    roughness = 0.28;
  } else if (upper.includes('RED-BODY')) {
    color = [0.76, 0.025, 0.045];
    metallic = 0.06;
    roughness = 0.30;
  } else if (upper.includes('BOARD-BLACK') || upper.includes('IC-BODY') || upper.includes('EPOXY')) {
    color = [0.018, 0.020, 0.026];
    metallic = 0.08;
    roughness = 0.54;
  } else if (upper.includes('CAP-CERAMIC')) {
    color = [0.42, 0.24, 0.10];
    metallic = 0.10;
    roughness = 0.34;
  } else if (upper.includes('RES-SMD')) {
    color = [0.022, 0.024, 0.030];
    metallic = 0.12;
    roughness = 0.42;
  } else if (upper.includes('PLASTIC-WHITE')) {
    color = [0.58, 0.55, 0.50];
    metallic = 0.04;
    roughness = 0.48;
  }

  // Component-specific studio material refinement matching Wave 16 Round 2 (9.2/10):
  if (compId === 'U1') {
    if (r < 0.35 && g < 0.45 && b < 0.45 && !upper.includes('PIN') && !upper.includes('MET')) {
      // Unify KiCad module substrate to deep matte obsidian-black (zero cyan-teal washout)
      color = [0.012, 0.014, 0.019];
      metallic = 0.08;
      roughness = 0.58;
    } else if (metallic > 0.4 || (r > 0.5 && g > 0.5 && b > 0.5)) {
      color = [0.66, 0.70, 0.76];
      metallic = 0.90;
      roughness = 0.28;
    }
  } else if (compId === 'J1' && (metallic > 0.4 || r > 0.45)) {
    // Silky satin brushed stainless USB-C shell (prevents blown-out white bar)
    color = [0.58, 0.62, 0.68];
    metallic = 0.88;
    roughness = 0.32;
  } else if ((compId === 'D1' || compId === 'D2') && r > 0.65 && g > 0.65) {
    color = [0.50, 0.47, 0.42];
    roughness = 0.56;
  }

  return {
    color,
    metallic,
    roughness,
    emissive,
    emissiveIntensity,
    opacity: raw.opacity,
    blend: raw.opacity < 0.98 ? 'alpha' : 'opaque',
    doubleSided: true,
  };
}

export function parseKiCadWrl(wrlText: string, key: ModelKey): LoadedModelAsset {
  const rawParts = parseWrlGeometry(wrlText, KICAD_WRL_TO_MM);
  const parts: LoadedWrlPart[] = [];
  let triangles = 0;
  let vertices = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const p of rawParts) {
    const geom = transformGeometry(p.geometry, ROT_ZUP_TO_YUP);
    const v = geom.vertices;
    for (let i = 0; i < v.length; i += 8) {
      const px = v[i] ?? 0;
      const py = v[i + 1] ?? 0;
      const pz = v[i + 2] ?? 0;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }
    triangles += Math.floor(geom.indices.length / 3);
    vertices += Math.floor(v.length / 8);
    parts.push({ name: p.name, rawMaterial: p.material, geometry: geom });
  }

  if (!Number.isFinite(minX)) {
    minX = minY = minZ = -0.5;
    maxX = maxY = maxZ = 0.5;
  }

  return {
    key,
    parts,
    triangles,
    vertices,
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

export function loadKiCadModel(key: ModelKey): Promise<LoadedModelAsset> {
  const existing = modelCache.get(key);
  if (existing) return existing;

  const url = MODEL_FILES[key];
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`vein: failed to load KiCad model ${url} (${res.status})`);
      }
      return res.text();
    })
    .then((text) => parseKiCadWrl(text, key))
    .catch((err: unknown) => {
      if (modelCache.get(key) === promise) {
        modelCache.delete(key);
      }
      throw err;
    });

  modelCache.set(key, promise);
  return promise;
}
