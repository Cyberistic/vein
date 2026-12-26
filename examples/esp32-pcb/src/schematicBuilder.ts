// Pure KiCad-style interactive node schematic builder engine for Vein PCB Studio.
// Powers component placement, pin-to-pin orthogonal wiring, net merging, live ERC,
// automatic PCB footprint layout, and real KiCad 8 (.kicad_sch) S-expression export.

import {
  ESP32_BOARD,
  type ComponentDef,
  type Esp32Board,
  type ModelKey,
  type NetDef,
  type PinDef,
  type SchematicKind,
  type SchematicWire,
} from './esp32Board';

export interface PinRef {
  readonly compId: string;
  readonly pinNum: string;
}

export interface CatalogPart {
  readonly key: string;
  readonly label: string;
  readonly category: 'IC' | 'Passives' | 'IO' | 'Opto';
  readonly refPrefix: string;
  readonly defaultValue: string;
  readonly partName: string;
  readonly footprint: string;
  readonly modelKey: ModelKey;
  readonly kicadPath: string;
  readonly lcscId: string;
  readonly schKind: SchematicKind;
  readonly schW: number;
  readonly schH: number;
  readonly bodyW: number;
  readonly bodyH: number;
  readonly rot3dDeg: number;
  readonly ledColor?: string;
  readonly pins: readonly PinDef[];
}

export interface ErcIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
  readonly compId?: string;
  readonly net?: string;
}

export interface ErcReport {
  readonly errors: number;
  readonly warnings: number;
  readonly issues: readonly ErcIssue[];
}

export type StarterTemplateId = 'esp32-devkit' | 'led-blinker' | 'blank';

const NET_PALETTE = [
  '#58C4DD',
  '#83C167',
  '#F8C854',
  '#F0AC5F',
  '#9A72AC',
  '#FC6255',
  '#4ECDC4',
  '#E07A5F',
];

export const PART_CATALOG: readonly CatalogPart[] = [
  {
    key: 'resistor',
    label: 'Resistor',
    category: 'Passives',
    refPrefix: 'R',
    defaultValue: '10kΩ',
    partName: 'Chip Resistor 0603',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: 'Resistor_SMD.3dshapes/R_0603_1608Metric.wrl',
    lcscId: 'C25804',
    schKind: 'resistor',
    schW: 54,
    schH: 22,
    bodyW: 1.6,
    bodyH: 0.85,
    rot3dDeg: 0,
    pins: [
      { num: '1', name: '1', net: '', schDx: -27, schDy: 0, schSide: 'L', padDx: -0.78, padDy: 0, padW: 0.85, padH: 0.95 },
      { num: '2', name: '2', net: '', schDx: 27, schDy: 0, schSide: 'R', padDx: 0.78, padDy: 0, padW: 0.85, padH: 0.95 },
    ],
  },
  {
    key: 'capacitor',
    label: 'Capacitor',
    category: 'Passives',
    refPrefix: 'C',
    defaultValue: '100nF',
    partName: 'MLCC Capacitor 0603',
    footprint: 'C_0603_1608Metric',
    modelKey: 'c-0603',
    kicadPath: 'Capacitor_SMD.3dshapes/C_0603_1608Metric.wrl',
    lcscId: 'C14663',
    schKind: 'capacitor',
    schW: 44,
    schH: 28,
    bodyW: 1.6,
    bodyH: 0.85,
    rot3dDeg: 0,
    pins: [
      { num: '1', name: '1', net: '', schDx: -22, schDy: 0, schSide: 'L', padDx: -0.78, padDy: 0, padW: 0.85, padH: 0.95 },
      { num: '2', name: '2', net: '', schDx: 22, schDy: 0, schSide: 'R', padDx: 0.78, padDy: 0, padW: 0.85, padH: 0.95 },
    ],
  },
  {
    key: 'led',
    label: 'LED 0603',
    category: 'Opto',
    refPrefix: 'D',
    defaultValue: 'Red LED',
    partName: 'SMD Status LED 0603',
    footprint: 'LED_0603_1608Metric',
    modelKey: 'led-0603',
    kicadPath: 'LED_SMD.3dshapes/LED_0603_1608Metric.wrl',
    lcscId: 'C2286',
    schKind: 'led',
    schW: 48,
    schH: 26,
    bodyW: 1.6,
    bodyH: 0.85,
    rot3dDeg: 0,
    ledColor: '#F43F5E',
    pins: [
      { num: '1', name: 'A', net: '', schDx: -24, schDy: 0, schSide: 'L', padDx: -0.78, padDy: 0, padW: 0.85, padH: 0.95 },
      { num: '2', name: 'K', net: '', schDx: 24, schDy: 0, schSide: 'R', padDx: 0.78, padDy: 0, padW: 0.85, padH: 0.95 },
    ],
  },
  {
    key: 'switch',
    label: 'Tact Switch',
    category: 'IO',
    refPrefix: 'SW',
    defaultValue: 'BTN',
    partName: 'SMD Tactile Switch',
    footprint: 'SW_SPST_PTS645',
    modelKey: 'sw-tact-smd',
    kicadPath: 'Button_Switch_SMD.3dshapes/SW_SPST_PTS645.wrl',
    lcscId: 'C318884',
    schKind: 'switch',
    schW: 54,
    schH: 28,
    bodyW: 4.5,
    bodyH: 3.4,
    rot3dDeg: 0,
    pins: [
      { num: '1', name: 'A', net: '', schDx: -27, schDy: 0, schSide: 'L', padDx: -2.1, padDy: 0, padW: 1.1, padH: 1.1 },
      { num: '2', name: 'B', net: '', schDx: 27, schDy: 0, schSide: 'R', padDx: 2.1, padDy: 0, padW: 1.1, padH: 1.1 },
    ],
  },
  {
    key: 'ldo',
    label: '3.3V LDO',
    category: 'IC',
    refPrefix: 'U',
    defaultValue: 'AMS1117-3.3',
    partName: '3.3V 1A LDO Regulator',
    footprint: 'SOT-223-3_TabPin2',
    modelKey: 'sot-223-ams1117',
    kicadPath: 'Package_TO_SOT_SMD.3dshapes/SOT-223-3_TabPin2.wrl',
    lcscId: 'C6186',
    schKind: 'ldo',
    schW: 112,
    schH: 74,
    bodyW: 6.5,
    bodyH: 3.5,
    rot3dDeg: 0,
    pins: [
      { num: '3', name: 'VIN', net: '', schDx: -56, schDy: -14, schSide: 'L', padDx: -2.3, padDy: 1.9, padW: 1.1, padH: 1.6 },
      { num: '2', name: 'VOUT', net: '', schDx: 56, schDy: -14, schSide: 'R', padDx: 0, padDy: -1.9, padW: 3.2, padH: 1.6 },
      { num: '1', name: 'GND', net: '', schDx: 0, schDy: 37, schSide: 'B', padDx: 2.3, padDy: 1.9, padW: 1.1, padH: 1.6 },
    ],
  },
  {
    key: 'usbc',
    label: 'USB-C Port',
    category: 'IO',
    refPrefix: 'J',
    defaultValue: 'USB-C 16P',
    partName: 'USB Type-C Receptacle',
    footprint: 'USB_C_Receptacle_GCT_USB4105',
    modelKey: 'usb-c-receptacle',
    kicadPath: 'Connector_USB.3dshapes/USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal.wrl',
    lcscId: 'C2765186',
    schKind: 'usbc',
    schW: 108,
    schH: 124,
    bodyW: 7.4,
    bodyH: 8.9,
    rot3dDeg: 90,
    pins: [
      { num: '1', name: 'VBUS', net: '', schDx: 54, schDy: -38, schSide: 'R', padDx: 2.5, padDy: -2.8, padW: 1.1, padH: 0.7 },
      { num: '3', name: 'D+', net: '', schDx: 54, schDy: -12, schSide: 'R', padDx: 2.5, padDy: -0.9, padW: 1.1, padH: 0.5 },
      { num: '4', name: 'D−', net: '', schDx: 54, schDy: 12, schSide: 'R', padDx: 2.5, padDy: 0.9, padW: 1.1, padH: 0.5 },
      { num: '2', name: 'GND', net: '', schDx: 54, schDy: 38, schSide: 'R', padDx: 2.5, padDy: 2.8, padW: 1.1, padH: 0.7 },
    ],
  },
  {
    key: 'mcu',
    label: 'ESP32-S3',
    category: 'IC',
    refPrefix: 'U',
    defaultValue: 'ESP32-S3-WROOM-1',
    partName: 'Dual-Core Wi-Fi/BLE MCU',
    footprint: 'ESP32-S3-WROOM-1',
    modelKey: 'esp32-s3-wroom-1',
    kicadPath: 'RF_Module.3dshapes/ESP32-S3-WROOM-1.wrl',
    lcscId: 'C2913202',
    schKind: 'mcu',
    schW: 164,
    schH: 184,
    bodyW: 18.0,
    bodyH: 25.5,
    rot3dDeg: 90,
    pins: [
      { num: '2', name: '3V3', net: '', schDx: -82, schDy: -64, schSide: 'L', padDx: -6.5, padDy: -6.0, padW: 1.2, padH: 0.8 },
      { num: '3', name: 'EN', net: '', schDx: -82, schDy: -38, schSide: 'L', padDx: -6.5, padDy: -3.5, padW: 1.2, padH: 0.8 },
      { num: '13', name: 'USB_D−', net: '', schDx: -82, schDy: -12, schSide: 'L', padDx: -6.5, padDy: -1.0, padW: 1.2, padH: 0.8 },
      { num: '14', name: 'USB_D+', net: '', schDx: -82, schDy: 14, schSide: 'L', padDx: -6.5, padDy: 1.5, padW: 1.2, padH: 0.8 },
      { num: '1', name: 'GND', net: '', schDx: -82, schDy: 64, schSide: 'L', padDx: -6.5, padDy: 6.0, padW: 1.2, padH: 0.8 },
      { num: '4', name: 'GPIO4', net: '', schDx: 82, schDy: -52, schSide: 'R', padDx: 4.5, padDy: -5.5, padW: 1.2, padH: 0.8 },
      { num: '5', name: 'GPIO5', net: '', schDx: 82, schDy: -26, schSide: 'R', padDx: 4.5, padDy: -2.5, padW: 1.2, padH: 0.8 },
      { num: '6', name: 'GPIO6', net: '', schDx: 82, schDy: 0, schSide: 'R', padDx: 4.5, padDy: 0.5, padW: 1.2, padH: 0.8 },
      { num: '38', name: 'IO48', net: '', schDx: 82, schDy: 26, schSide: 'R', padDx: 4.5, padDy: 3.5, padW: 1.2, padH: 0.8 },
      { num: '27', name: 'IO0', net: '', schDx: 82, schDy: 52, schSide: 'R', padDx: 4.5, padDy: 6.0, padW: 1.2, padH: 0.8 },
    ],
  },
  {
    key: 'uart',
    label: 'CP2102N',
    category: 'IC',
    refPrefix: 'U',
    defaultValue: 'CP2102N-QFN28',
    partName: 'USB-to-UART Bridge',
    footprint: 'QFN-28-1EP_5x5mm',
    modelKey: 'qfn-28-cp2102n',
    kicadPath: 'Package_DFN_QFN.3dshapes/QFN-28-1EP_5x5mm_P0.5mm_EP3.35x3.35mm.wrl',
    lcscId: 'C6568',
    schKind: 'uart',
    schW: 118,
    schH: 96,
    bodyW: 5.0,
    bodyH: 5.0,
    rot3dDeg: 0,
    pins: [
      { num: '4', name: 'D+', net: '', schDx: -59, schDy: -22, schSide: 'L', padDx: -2.2, padDy: -1.0, padW: 0.8, padH: 0.4 },
      { num: '5', name: 'D−', net: '', schDx: -59, schDy: 0, schSide: 'L', padDx: -2.2, padDy: 0.5, padW: 0.8, padH: 0.4 },
      { num: '3', name: 'GND', net: '', schDx: -59, schDy: 24, schSide: 'L', padDx: -2.2, padDy: 1.8, padW: 0.8, padH: 0.4 },
      { num: '26', name: 'TXD', net: '', schDx: 59, schDy: -14, schSide: 'R', padDx: 2.2, padDy: -1.0, padW: 0.8, padH: 0.4 },
      { num: '25', name: 'RXD', net: '', schDx: 59, schDy: 14, schSide: 'R', padDx: 2.2, padDy: 1.0, padW: 0.8, padH: 0.4 },
    ],
  },
  {
    key: 'header',
    label: '1×14 Header',
    category: 'IO',
    refPrefix: 'J',
    defaultValue: 'Conn_1x14',
    partName: '2.54mm GPIO Pin Header',
    footprint: 'PinHeader_1x14_P2.54mm',
    modelKey: 'pinheader-1x14',
    kicadPath: 'Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x14_P2.54mm_Vertical.wrl',
    lcscId: 'C124375',
    schKind: 'header',
    schW: 92,
    schH: 116,
    bodyW: 35.6,
    bodyH: 2.54,
    rot3dDeg: 90,
    pins: [
      { num: '1', name: 'P1', net: '', schDx: -46, schDy: -36, schSide: 'L', padDx: -16.51, padDy: 0, padW: 1.7, padH: 1.7, drillMm: 1.0 },
      { num: '2', name: 'P2', net: '', schDx: -46, schDy: -12, schSide: 'L', padDx: -13.97, padDy: 0, padW: 1.7, padH: 1.7, drillMm: 1.0 },
      { num: '3', name: 'P3', net: '', schDx: -46, schDy: 12, schSide: 'L', padDx: -11.43, padDy: 0, padW: 1.7, padH: 1.7, drillMm: 1.0 },
      { num: '4', name: 'P4', net: '', schDx: -46, schDy: 36, schSide: 'L', padDx: -8.89, padDy: 0, padW: 1.7, padH: 1.7, drillMm: 1.0 },
    ],
  },
];

export function snapGrid(v: number, step = 10): number {
  return Math.round(v / step) * step;
}

export function pinAnchor(c: ComponentDef, p: PinDef): readonly [number, number] {
  return [c.schX + p.schDx, c.schY + p.schDy];
}

function nextRefDes(board: Esp32Board, prefix: string): string {
  const used = new Set(board.components.map((c) => c.id));
  for (let i = 1; i < 999; i += 1) {
    const id = `${prefix}${i}`;
    if (!used.has(id)) return id;
  }
  return `${prefix}${board.components.length + 1}`;
}

function findFreePcbSpot(board: Esp32Board, bw: number, bh: number): readonly [number, number] {
  const marginX = Math.max(3.5, bw * 0.5 + 1.5);
  const marginY = Math.max(3.5, bh * 0.5 + 1.5);
  for (let y = marginY; y <= board.heightMm - marginY; y += 2.5) {
    for (let x = marginX; x <= board.widthMm - marginX; x += 3.0) {
      const collides = board.components.some(
        (c) =>
          Math.abs(x - c.pcbX) < (bw + c.bodyW) * 0.5 + 1.2 &&
          Math.abs(y - c.pcbY) < (bh + c.bodyH) * 0.5 + 1.2,
      );
      if (!collides) return [Number(x.toFixed(1)), Number(y.toFixed(1))];
    }
  }
  return [
    Number(Math.min(board.widthMm - marginX, Math.max(marginX, board.widthMm * 0.5)).toFixed(1)),
    Number(Math.min(board.heightMm - marginY, Math.max(marginY, board.heightMm * 0.5)).toFixed(1)),
  ];
}

function ensureNetDef(nets: readonly NetDef[], name: string): readonly NetDef[] {
  if (!name || nets.some((n) => n.name === name)) return nets;
  const color =
    name === 'VBUS_5V'
      ? '#FC6255'
      : name === '3V3'
        ? '#F0AC5F'
        : name === 'GND'
          ? '#8B95A7'
          : name === 'USB_DP' || name === 'USB_DN'
            ? '#F8C854'
            : NET_PALETTE[nets.length % NET_PALETTE.length]!;
  const category: NetDef['category'] =
    name === 'VBUS_5V' || name === '3V3' || name === 'GND'
      ? 'power'
      : name.startsWith('USB_')
        ? 'usb'
        : name.startsWith('UART_')
          ? 'uart'
          : 'gpio';
  return [...nets, { name, color, category }];
}

/** Orthogonal Manhattan L/Z polyline between two schematic pins. */
export function buildOrthogonalWire(
  a: readonly [number, number],
  b: readonly [number, number],
  flipBend = false,
): readonly (readonly [number, number])[] {
  const [x0, y0] = a;
  const [x1, y1] = b;
  if (Math.abs(x0 - x1) < 1 || Math.abs(y0 - y1) < 1) {
    return [
      [x0, y0],
      [x1, y1],
    ];
  }
  if (flipBend) {
    const midY = snapGrid((y0 + y1) * 0.5, 10);
    return [
      [x0, y0],
      [x0, midY],
      [x1, midY],
      [x1, y1],
    ];
  }
  const midX = snapGrid((x0 + x1) * 0.5, 10);
  return [
    [x0, y0],
    [midX, y0],
    [midX, y1],
    [x1, y1],
  ];
}

/** Rebuild clean orthogonal Manhattan schematic wires from current pin net assignments (MST per net). */
export function rebuildSchematicWiresFromNets(components: readonly ComponentDef[]): readonly SchematicWire[] {
  const pinsByNet = new Map<string, (readonly [number, number])[]>();
  for (const c of components) {
    for (const p of c.pins) {
      if (!p.net || p.net === 'NC') continue;
      const pt = pinAnchor(c, p);
      const list = pinsByNet.get(p.net);
      if (list) list.push(pt);
      else pinsByNet.set(p.net, [pt]);
    }
  }

  const wires: SchematicWire[] = [];
  for (const [net, pts] of pinsByNet) {
    if (pts.length < 2) continue;
    // Prim's MST in Manhattan distance -> clean, minimal KiCad-style wire tree with T-junctions!
    const used = new Set<number>([0]);
    while (used.size < pts.length) {
      let bestU = 0;
      let bestV = 1;
      let bestD = Infinity;
      for (const u of used) {
        const pu = pts[u]!;
        for (let v = 0; v < pts.length; v += 1) {
          if (used.has(v)) continue;
          const pv = pts[v]!;
          const d = Math.abs(pu[0] - pv[0]) + Math.abs(pu[1] - pv[1]);
          if (d < bestD) {
            bestD = d;
            bestU = u;
            bestV = v;
          }
        }
      }
      used.add(bestV);
      wires.push({
        net,
        points: buildOrthogonalWire(pts[bestU]!, pts[bestV]!),
      });
    }
  }
  return wires;
}

export function createStarterBoard(template: StarterTemplateId): Esp32Board {
  if (template === 'esp32-devkit') {
    return {
      ...ESP32_BOARD,
      nets: [...ESP32_BOARD.nets],
      components: ESP32_BOARD.components.map((c) => ({ ...c, pins: c.pins.map((p) => ({ ...p })) })),
      schWires: ESP32_BOARD.schWires.map((w) => ({ ...w, points: w.points.map((pt) => [pt[0], pt[1]] as const) })),
      traces: [...ESP32_BOARD.traces],
      vias: [...ESP32_BOARD.vias],
    };
  }
  if (template === 'blank') {
    return {
      name: 'Custom Schematic',
      revision: 'REV 1.0',
      widthMm: 54,
      heightMm: 28,
      thicknessMm: 1.6,
      nets: [
        { name: 'VBUS_5V', color: '#FC6255', category: 'power' },
        { name: '3V3', color: '#F0AC5F', category: 'power' },
        { name: 'GND', color: '#8B95A7', category: 'power' },
      ],
      components: [],
      schWires: [],
      traces: [],
      vias: [],
    };
  }

  // 'led-blinker': clean 5-part editable starter circuit (USB-C -> 3.3V LDO -> SW1 -> R1 330Ω -> LED1 -> GND)
  const byKey = (k: string) => PART_CATALOG.find((p) => p.key === k)!;
  const make = (
    key: string,
    id: string,
    value: string,
    schX: number,
    schY: number,
    pcbX: number,
    pcbY: number,
    pinNets: Record<string, string>,
  ): ComponentDef => {
    const cat = byKey(key);
    return {
      id,
      value,
      partName: cat.partName,
      footprint: cat.footprint,
      modelKey: cat.modelKey,
      kicadPath: cat.kicadPath,
      lcscId: cat.lcscId,
      schKind: cat.schKind,
      schX,
      schY,
      schW: cat.schW,
      schH: cat.schH,
      pcbX,
      pcbY,
      bodyW: cat.bodyW,
      bodyH: cat.bodyH,
      rot3dDeg: cat.rot3dDeg,
      ...(cat.ledColor ? { ledColor: cat.ledColor } : {}),
      pins: cat.pins.map((p) => ({ ...p, net: pinNets[p.num] ?? '' })),
    };
  };

  const components: ComponentDef[] = [
    make('usbc', 'J1', 'USB-C 5V', 160, 280, 6.0, 14.0, { '1': 'VBUS_5V', '2': 'GND' }),
    make('ldo', 'U1', 'AMS1117-3.3', 360, 240, 18.0, 11.0, { '3': 'VBUS_5V', '2': '3V3', '1': 'GND' }),
    make('switch', 'SW1', 'ENABLE', 540, 230, 28.0, 18.0, { '1': '3V3', '2': 'SW_OUT' }),
    make('resistor', 'R1', '330Ω', 680, 230, 35.0, 11.0, { '1': 'SW_OUT', '2': 'LED_A' }),
    make('led', 'D1', 'Red LED', 810, 230, 44.0, 14.0, { '1': 'LED_A', '2': 'GND' }),
    make('capacitor', 'C1', '10µF', 360, 380, 18.0, 21.0, { '1': '3V3', '2': 'GND' }),
  ];

  return {
    name: 'USB-C LED Circuit',
    revision: 'REV 1.0',
    widthMm: 54,
    heightMm: 28,
    thicknessMm: 1.6,
    nets: [
      { name: 'VBUS_5V', color: '#FC6255', category: 'power' },
      { name: '3V3', color: '#F0AC5F', category: 'power' },
      { name: 'SW_OUT', color: '#58C4DD', category: 'control' },
      { name: 'LED_A', color: '#83C167', category: 'gpio' },
      { name: 'GND', color: '#8B95A7', category: 'power' },
    ],
    components,
    schWires: rebuildSchematicWiresFromNets(components),
    traces: [],
    vias: [],
  };
}

export function addComponentToBoard(
  board: Esp32Board,
  catalogKey: string,
  schX?: number,
  schY?: number,
): { readonly board: Esp32Board; readonly compId: string } {
  const cat = PART_CATALOG.find((p) => p.key === catalogKey);
  if (!cat) return { board, compId: '' };
  const compId = nextRefDes(board, cat.refPrefix);
  const idx = board.components.length;
  const sx = snapGrid(schX ?? 260 + (idx % 5) * 140, 10);
  const sy = snapGrid(schY ?? 180 + Math.floor(idx / 5) * 120, 10);
  const [pcbX, pcbY] = findFreePcbSpot(board, cat.bodyW, cat.bodyH);

  const comp: ComponentDef = {
    id: compId,
    value: cat.defaultValue,
    partName: cat.partName,
    footprint: cat.footprint,
    modelKey: cat.modelKey,
    kicadPath: cat.kicadPath,
    lcscId: cat.lcscId,
    schKind: cat.schKind,
    schX: sx,
    schY: sy,
    schW: cat.schW,
    schH: cat.schH,
    pcbX,
    pcbY,
    bodyW: cat.bodyW,
    bodyH: cat.bodyH,
    rot3dDeg: cat.rot3dDeg,
    ...(cat.ledColor ? { ledColor: cat.ledColor } : {}),
    pins: cat.pins.map((p) => ({ ...p })),
  };
  return {
    compId,
    board: {
      ...board,
      components: [...board.components, comp],
    },
  };
}

export function moveSchematicNode(board: Esp32Board, compId: string, schX: number, schY: number): Esp32Board {
  const sx = snapGrid(schX, 10);
  const sy = snapGrid(schY, 10);
  const components = board.components.map((c) => (c.id === compId ? { ...c, schX: sx, schY: sy } : c));
  return {
    ...board,
    components,
    schWires: rebuildSchematicWiresFromNets(components),
  };
}

export function movePcbComponent(
  board: Esp32Board,
  compId: string,
  pcbX: number,
  pcbY: number,
  rot3dDeg?: number,
): Esp32Board {
  const components = board.components.map((c) => {
    if (c.id !== compId) return c;
    const x = Number(Math.max(2, Math.min(board.widthMm - 2, Math.round(pcbX * 2) / 2)).toFixed(1));
    const y = Number(Math.max(2, Math.min(board.heightMm - 2, Math.round(pcbY * 2) / 2)).toFixed(1));
    return {
      ...c,
      pcbX: x,
      pcbY: y,
      ...(rot3dDeg !== undefined ? { rot3dDeg: ((rot3dDeg % 360) + 360) % 360 } : {}),
    };
  });
  return { ...board, components };
}

export function rotateComponentNode(board: Esp32Board, compId: string): Esp32Board {
  const rotateSide = (s: PinDef['schSide']): PinDef['schSide'] =>
    s === 'L' ? 'T' : s === 'T' ? 'R' : s === 'R' ? 'B' : 'L';
  const components = board.components.map((c) => {
    if (c.id !== compId) return c;
    return {
      ...c,
      schW: c.schH,
      schH: c.schW,
      bodyW: c.bodyH,
      bodyH: c.bodyW,
      rot3dDeg: (c.rot3dDeg + 90) % 360,
      pins: c.pins.map((p) => ({
        ...p,
        schDx: -p.schDy,
        schDy: p.schDx,
        schSide: rotateSide(p.schSide),
        padDx: -p.padDy,
        padDy: p.padDx,
        padW: p.padH,
        padH: p.padW,
      })),
    };
  });
  return {
    ...board,
    components,
    schWires: rebuildSchematicWiresFromNets(components),
  };
}

export function updateComponentMeta(
  board: Esp32Board,
  compId: string,
  patch: { readonly id?: string; readonly value?: string; readonly ledColor?: string },
): { readonly board: Esp32Board; readonly nextId: string } {
  const nextId = patch.id && patch.id.trim().length > 0 ? patch.id.trim().toUpperCase() : compId;
  if (nextId !== compId && board.components.some((c) => c.id === nextId)) {
    return { board, nextId: compId };
  }
  const components = board.components.map((c) =>
    c.id === compId
      ? {
          ...c,
          id: nextId,
          value: patch.value !== undefined ? patch.value : c.value,
          ...(patch.ledColor !== undefined ? { ledColor: patch.ledColor } : {}),
        }
      : c,
  );
  return { board: { ...board, components }, nextId };
}

export function setPinNetLabel(board: Esp32Board, compId: string, pinNum: string, rawNet: string): Esp32Board {
  const net = rawNet.trim().toUpperCase();
  const components = board.components.map((c) =>
    c.id === compId
      ? {
          ...c,
          pins: c.pins.map((p) => (p.num === pinNum ? { ...p, net } : p)),
        }
      : c,
  );
  const nets = ensureNetDef(board.nets, net);
  return {
    ...board,
    nets,
    components,
    schWires: rebuildSchematicWiresFromNets(components),
  };
}

function chooseMergedNetName(a: string, b: string, existingNets: readonly NetDef[]): string {
  const priority = ['GND', 'VBUS_5V', '3V3', 'USB_DP', 'USB_DN'];
  for (const p of priority) {
    if (a === p || b === p) return p;
  }
  if (a && a !== 'NC') return a;
  if (b && b !== 'NC') return b;
  const used = new Set(existingNets.map((n) => n.name));
  for (let i = 1; i < 999; i += 1) {
    const candidate = `NET_${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `NET_${existingNets.length + 1}`;
}

export function connectPinsWithWire(
  board: Esp32Board,
  from: PinRef,
  to: PinRef,
  flipBend = false,
): { readonly board: Esp32Board; readonly net: string } {
  if (from.compId === to.compId && from.pinNum === to.pinNum) {
    return { board, net: '' };
  }
  const cA = board.components.find((c) => c.id === from.compId);
  const cB = board.components.find((c) => c.id === to.compId);
  const pA = cA?.pins.find((p) => p.num === from.pinNum);
  const pB = cB?.pins.find((p) => p.num === to.pinNum);
  if (!cA || !cB || !pA || !pB) return { board, net: '' };

  const targetNet = chooseMergedNetName(pA.net, pB.net, board.nets);
  const mergeFromA = pA.net && pA.net !== targetNet ? pA.net : null;
  const mergeFromB = pB.net && pB.net !== targetNet ? pB.net : null;

  const components = board.components.map((c) => ({
    ...c,
    pins: c.pins.map((p) => {
      const isEndpoint =
        (c.id === from.compId && p.num === from.pinNum) ||
        (c.id === to.compId && p.num === to.pinNum);
      if (isEndpoint) return { ...p, net: targetNet };
      if ((mergeFromA && p.net === mergeFromA) || (mergeFromB && p.net === mergeFromB)) {
        return { ...p, net: targetNet };
      }
      return p;
    }),
  }));

  const nets = ensureNetDef(board.nets, targetNet);
  const explicitWire: SchematicWire = {
    net: targetNet,
    points: buildOrthogonalWire(pinAnchor(cA, pA), pinAnchor(cB, pB), flipBend),
  };
  const baseWires = rebuildSchematicWiresFromNets(components);
  // Keep exact user-drawn bend orientation for the new connection while syncing all nets cleanly
  const deduped = baseWires.filter((w) => {
    const w0 = w.points[0];
    const w1 = w.points[w.points.length - 1];
    const e0 = explicitWire.points[0]!;
    const e1 = explicitWire.points[explicitWire.points.length - 1]!;
    if (!w0 || !w1) return true;
    const sameFwd = Math.hypot(w0[0] - e0[0], w0[1] - e0[1]) < 1 && Math.hypot(w1[0] - e1[0], w1[1] - e1[1]) < 1;
    const sameRev = Math.hypot(w0[0] - e1[0], w0[1] - e1[1]) < 1 && Math.hypot(w1[0] - e0[0], w1[1] - e0[1]) < 1;
    return !(sameFwd || sameRev);
  });

  return {
    net: targetNet,
    board: {
      ...board,
      nets,
      components,
      schWires: [...deduped, explicitWire],
    },
  };
}

export function deleteComponentFromBoard(board: Esp32Board, compId: string): Esp32Board {
  const components = board.components.filter((c) => c.id !== compId);
  return {
    ...board,
    components,
    schWires: rebuildSchematicWiresFromNets(components),
  };
}

export function disconnectNet(board: Esp32Board, netName: string): Esp32Board {
  const components = board.components.map((c) => ({
    ...c,
    pins: c.pins.map((p) => (p.net === netName ? { ...p, net: '' } : p)),
  }));
  return {
    ...board,
    components,
    schWires: rebuildSchematicWiresFromNets(components),
  };
}

/** Deterministic KiCad-style Electrical Rules Check (ERC) over the live schematic graph. */
export function runErc(board: Esp32Board): ErcReport {
  const issues: ErcIssue[] = [];
  const pinCountByNet = new Map<string, number>();

  for (const c of board.components) {
    let unconnected = 0;
    const pinNets = new Set<string>();
    for (const p of c.pins) {
      if (!p.net || p.net === 'NC') {
        unconnected += 1;
      } else {
        pinCountByNet.set(p.net, (pinCountByNet.get(p.net) ?? 0) + 1);
        pinNets.add(p.net);
      }
    }
    if (unconnected > 0) {
      issues.push({
        severity: 'warning',
        code: 'ERC_UNCONNECTED',
        compId: c.id,
        message: `${c.id} has ${unconnected} unconnected pin${unconnected > 1 ? 's' : ''}`,
      });
    }
    // Direct LED across power rails without current-limiting resistor!
    if (c.schKind === 'led') {
      const hasPwr = pinNets.has('3V3') || pinNets.has('VBUS_5V');
      const hasGnd = pinNets.has('GND');
      if (hasPwr && hasGnd) {
        issues.push({
          severity: 'error',
          code: 'ERC_LED_NO_RESISTOR',
          compId: c.id,
          message: `${c.id} connects power rail directly to GND without a series resistor`,
        });
      }
    }
    // Check power/GND short on a single component (same net on power and GND pins)
    const gndPin = c.pins.find((p) => p.name === 'GND');
    const pwrPin = c.pins.find((p) => p.name === '3V3' || p.name === 'VBUS' || p.name === 'VIN' || p.name === 'VOUT');
    if (gndPin && pwrPin && gndPin.net && gndPin.net === pwrPin.net) {
      issues.push({
        severity: 'error',
        code: 'ERC_POWER_SHORT',
        compId: c.id,
        net: gndPin.net,
        message: `Power short on ${c.id}: ${pwrPin.name} and GND share net ${gndPin.net}`,
      });
    }
  }

  for (const [net, count] of pinCountByNet) {
    if (count === 1) {
      issues.push({
        severity: 'warning',
        code: 'ERC_SINGLE_PIN_NET',
        net,
        message: `Net ${net} connects to only 1 pin (dangling net)`,
      });
    }
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  return { errors, warnings, issues };
}

/** Generate a real KiCad 8 S-expression `.kicad_sch` schematic file from the live node graph. */
export function exportKicadSch(board: Esp32Board): string {
  const lines: string[] = [
    '(kicad_sch',
    '  (version 20231120)',
    '  (generator "vein")',
    '  (generator_version "0.1.0")',
    '  (paper "A4")',
    `  (title_block (title "${board.name}") (rev "${board.revision}"))`,
  ];

  for (const c of board.components) {
    const xMm = (c.schX * 0.254).toFixed(2);
    const yMm = (c.schY * 0.254).toFixed(2);
    lines.push(
      `  (symbol (lib_id "vein:${c.schKind}") (at ${xMm} ${yMm} ${c.rot3dDeg})`,
      `    (property "Reference" "${c.id}" (at ${xMm} ${(Number(yMm) - 3).toFixed(2)} 0))`,
      `    (property "Value" "${c.value}" (at ${xMm} ${(Number(yMm) + 3).toFixed(2)} 0))`,
      `    (property "Footprint" "${c.footprint}" (at ${xMm} ${yMm} 0))`,
      `    (property "LCSC" "${c.lcscId}" (at ${xMm} ${yMm} 0))`,
    );
    for (const p of c.pins) {
      lines.push(`    (pin "${p.num}" (name "${p.name}") (net "${p.net || 'NC'}"))`);
    }
    lines.push('  )');
  }

  for (const w of board.schWires) {
    for (let i = 0; i < w.points.length - 1; i += 1) {
      const a = w.points[i]!;
      const b = w.points[i + 1]!;
      lines.push(
        `  (wire (pts (xy ${(a[0] * 0.254).toFixed(2)} ${(a[1] * 0.254).toFixed(2)}) (xy ${(b[0] * 0.254).toFixed(2)} ${(b[1] * 0.254).toFixed(2)})))`,
      );
    }
  }

  lines.push(')');
  return `${lines.join('\n')}\n`;
}
