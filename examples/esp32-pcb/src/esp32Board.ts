// Unified Vein ESP32-S3 DevBoard graph: single source of truth shared by
// 2D Schematic, 2D FR-4 Copper PCB Layout, and 3D KiCad Component Board views.

export type ModelKey =
  | 'esp32-s3-wroom-1'
  | 'usb-c-receptacle'
  | 'qfn-28-cp2102n'
  | 'sot-223-ams1117'
  | 'sw-tact-smd'
  | 'pinheader-1x14'
  | 'r-0603'
  | 'c-0603'
  | 'led-0603';

export type SchematicKind =
  | 'mcu'
  | 'usbc'
  | 'ldo'
  | 'uart'
  | 'switch'
  | 'resistor'
  | 'capacitor'
  | 'led'
  | 'header';

export type CopperLayer = 'F.Cu' | 'B.Cu';

export interface PinDef {
  readonly num: string;
  readonly name: string;
  readonly net: string;
  /** Schematic pin attachment offset relative to component schematic origin (px). */
  readonly schDx: number;
  readonly schDy: number;
  readonly schSide: 'L' | 'R' | 'T' | 'B';
  /** PCB pad offset relative to component PCB center (mm, unrotated board frame). */
  readonly padDx: number;
  readonly padDy: number;
  readonly padW: number;
  readonly padH: number;
  readonly drillMm?: number;
}

export interface ComponentDef {
  readonly id: string;
  readonly value: string;
  readonly partName: string;
  readonly footprint: string;
  readonly modelKey: ModelKey;
  readonly kicadPath: string;
  readonly lcscId: string;
  readonly schKind: SchematicKind;
  /** Schematic canvas position (logical schematic units). */
  readonly schX: number;
  readonly schY: number;
  readonly schW: number;
  readonly schH: number;
  /** PCB placement center in mm (x in [0, 54], y in [0, 28]). */
  readonly pcbX: number;
  readonly pcbY: number;
  /** Body bounding size on PCB (mm) for silkscreen & DRC. */
  readonly bodyW: number;
  readonly bodyH: number;
  /** 3D Y-axis rotation in degrees (matches verified KiCad WRL orientation). */
  readonly rot3dDeg: number;
  /** Optional 3D model origin offset in board mm (e.g. PinHeader origin at Pin 1). */
  readonly modelOffsetX?: number;
  readonly modelOffsetY?: number;
  /** Emissive hex tint for active LED lenses. */
  readonly ledColor?: string;
  readonly pins: readonly PinDef[];
}

export interface SchematicWire {
  readonly net: string;
  readonly points: readonly (readonly [number, number])[];
}

export interface PcbTrace {
  readonly net: string;
  readonly layer: CopperLayer;
  readonly widthMm: number;
  readonly points: readonly (readonly [number, number])[];
}

export interface PcbVia {
  readonly net: string;
  readonly x: number;
  readonly y: number;
  readonly outerMm: number;
  readonly drillMm: number;
}

export interface NetDef {
  readonly name: string;
  readonly color: string;
  readonly category: 'power' | 'usb' | 'uart' | 'control' | 'gpio';
}

export interface DrcReport {
  readonly violations: readonly string[];
  readonly traceCount: number;
  readonly viaCount: number;
  readonly padCount: number;
}

export interface Esp32Board {
  readonly name: string;
  readonly revision: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly thicknessMm: number;
  readonly nets: readonly NetDef[];
  readonly components: readonly ComponentDef[];
  readonly schWires: readonly SchematicWire[];
  readonly traces: readonly PcbTrace[];
  readonly vias: readonly PcbVia[];
}

export const MODEL_FILES: Readonly<Record<ModelKey, string>> = {
  'esp32-s3-wroom-1': './models/esp32-s3-wroom-1.wrl',
  'usb-c-receptacle': './models/usb-c-receptacle.wrl',
  'qfn-28-cp2102n': './models/qfn-28-cp2102n.wrl',
  'sot-223-ams1117': './models/sot-223-ams1117.wrl',
  'sw-tact-smd': './models/sw-tact-smd.wrl',
  'pinheader-1x14': './models/pinheader-1x14.wrl',
  'r-0603': './models/r-0603.wrl',
  'c-0603': './models/c-0603.wrl',
  'led-0603': './models/led-0603.wrl',
};

const KICAD_BASE = 'KiCad 8.0.8 · ';

const NETS: readonly NetDef[] = [
  { name: 'VBUS_5V', color: '#f7091d', category: 'power' },
  { name: '3V3', color: '#ff5238', category: 'power' },
  { name: 'GND', color: '#7c8294', category: 'power' },
  { name: 'USB_DP', color: '#e8b948', category: 'usb' },
  { name: 'USB_DN', color: '#c48f2b', category: 'usb' },
  { name: 'CC1', color: '#9e6b43', category: 'usb' },
  { name: 'CC2', color: '#9e6b43', category: 'usb' },
  { name: 'UART_TX', color: '#4cb8ff', category: 'uart' },
  { name: 'UART_RX', color: '#388ae0', category: 'uart' },
  { name: 'EN', color: '#ff8a4c', category: 'control' },
  { name: 'IO0_BOOT', color: '#e85d99', category: 'control' },
  { name: 'IO48_LED', color: '#ff6a3d', category: 'gpio' },
  { name: 'PWR_LED_A', color: '#dc1f3a', category: 'power' },
  { name: 'GPIO4', color: '#6fd3a7', category: 'gpio' },
  { name: 'GPIO5', color: '#6fd3a7', category: 'gpio' },
  { name: 'GPIO6', color: '#6fd3a7', category: 'gpio' },
  { name: 'GPIO7', color: '#6fd3a7', category: 'gpio' },
  { name: 'GPIO15', color: '#5fb4d9', category: 'gpio' },
  { name: 'GPIO16', color: '#5fb4d9', category: 'gpio' },
  { name: 'GPIO17', color: '#5fb4d9', category: 'gpio' },
  { name: 'GPIO18', color: '#5fb4d9', category: 'gpio' },
];

const HEADER_TOP_NETS = [
  '3V3', '3V3', 'EN', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7',
  'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'IO48_LED', 'UART_TX', 'GND',
] as const;

const HEADER_BOT_NETS = [
  'VBUS_5V', 'GND', 'IO0_BOOT', 'UART_RX', 'USB_DN', 'USB_DP', 'GPIO4',
  'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', '3V3', 'GND',
] as const;

function makeHeaderPins(
  nets: readonly string[],
  schSide: 'L' | 'R',
): readonly PinDef[] {
  return nets.map((net, i) => ({
    num: String(i + 1),
    name: net,
    net,
    schDx: schSide === 'L' ? -52 : 52,
    schDy: -130 + i * 20,
    schSide,
    padDx: (i - 6.5) * 2.54,
    padDy: 0,
    padW: 1.7,
    padH: 1.7,
    drillMm: 1.0,
  }));
}

function make0603Pins(netA: string, netB: string, vertical = false): readonly PinDef[] {
  return [
    {
      num: '1',
      name: '1',
      net: netA,
      schDx: vertical ? 0 : -26,
      schDy: vertical ? -24 : 0,
      schSide: vertical ? 'T' : 'L',
      padDx: vertical ? 0 : -0.78,
      padDy: vertical ? -0.78 : 0,
      padW: vertical ? 0.85 : 0.72,
      padH: vertical ? 0.72 : 0.85,
    },
    {
      num: '2',
      name: '2',
      net: netB,
      schDx: vertical ? 0 : 26,
      schDy: vertical ? 24 : 0,
      schSide: vertical ? 'B' : 'R',
      padDx: vertical ? 0 : 0.78,
      padDy: vertical ? 0.78 : 0,
      padW: vertical ? 0.85 : 0.72,
      padH: vertical ? 0.72 : 0.85,
    },
  ];
}

const COMPONENTS: readonly ComponentDef[] = [
  {
    id: 'U1',
    value: 'ESP32-S3-WROOM-1',
    partName: 'Espressif Dual-Core LX7 Wi-Fi 2.4GHz / BLE 5 Module',
    footprint: 'ESP32-S3-WROOM-1 (18×25.5mm)',
    modelKey: 'esp32-s3-wroom-1',
    kicadPath: `${KICAD_BASE}RF_Module.3dshapes/ESP32-S3-WROOM-1.wrl`,
    lcscId: 'C2913202',
    schKind: 'mcu',
    schX: 640,
    schY: 310,
    schW: 196,
    schH: 268,
    pcbX: 41.2,
    pcbY: 14.0,
    bodyW: 25.5,
    bodyH: 18.0,
    rot3dDeg: -90,
    pins: [
      { num: '1', name: 'GND', net: 'GND', schDx: -98, schDy: -108, schSide: 'L', padDx: -12.4, padDy: -7.5, padW: 1.5, padH: 0.9 },
      { num: '2', name: '3V3', net: '3V3', schDx: -98, schDy: -84, schSide: 'L', padDx: -12.4, padDy: -6.2, padW: 1.5, padH: 0.9 },
      { num: '3', name: 'EN', net: 'EN', schDx: -98, schDy: -60, schSide: 'L', padDx: -12.4, padDy: -4.9, padW: 1.5, padH: 0.9 },
      { num: '27', name: 'IO0_BOOT', net: 'IO0_BOOT', schDx: -98, schDy: -36, schSide: 'L', padDx: -12.4, padDy: -2.3, padW: 1.5, padH: 0.9 },
      { num: '36', name: 'RXD0', net: 'UART_RX', schDx: -98, schDy: -12, schSide: 'L', padDx: -12.4, padDy: 0.3, padW: 1.5, padH: 0.9 },
      { num: '37', name: 'TXD0', net: 'UART_TX', schDx: -98, schDy: 12, schSide: 'L', padDx: -12.4, padDy: 1.6, padW: 1.5, padH: 0.9 },
      { num: '13', name: 'USB_D-', net: 'USB_DN', schDx: -98, schDy: 48, schSide: 'L', padDx: -12.4, padDy: 4.2, padW: 1.5, padH: 0.9 },
      { num: '14', name: 'USB_D+', net: 'USB_DP', schDx: -98, schDy: 72, schSide: 'L', padDx: -12.4, padDy: 5.5, padW: 1.5, padH: 0.9 },
      { num: '4', name: 'GPIO4', net: 'GPIO4', schDx: 98, schDy: -108, schSide: 'R', padDx: -9.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '5', name: 'GPIO5', net: 'GPIO5', schDx: 98, schDy: -84, schSide: 'R', padDx: -7.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '6', name: 'GPIO6', net: 'GPIO6', schDx: 98, schDy: -60, schSide: 'R', padDx: -5.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '7', name: 'GPIO7', net: 'GPIO7', schDx: 98, schDy: -36, schSide: 'R', padDx: -3.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '8', name: 'GPIO15', net: 'GPIO15', schDx: 98, schDy: -12, schSide: 'R', padDx: -1.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '9', name: 'GPIO16', net: 'GPIO16', schDx: 98, schDy: 12, schSide: 'R', padDx: 0.5, padDy: -8.6, padW: 0.9, padH: 1.5 },
      { num: '10', name: 'GPIO17', net: 'GPIO17', schDx: 98, schDy: 36, schSide: 'R', padDx: -7.5, padDy: 8.6, padW: 0.9, padH: 1.5 },
      { num: '11', name: 'GPIO18', net: 'GPIO18', schDx: 98, schDy: 60, schSide: 'R', padDx: -5.5, padDy: 8.6, padW: 0.9, padH: 1.5 },
      { num: '25', name: 'IO48_LED', net: 'IO48_LED', schDx: 98, schDy: 96, schSide: 'R', padDx: -12.4, padDy: 2.9, padW: 1.5, padH: 0.9 },
    ],
  },
  {
    id: 'J1',
    value: 'USB-C 16P',
    partName: 'GCT USB4105 16-Pin USB Type-C Receptacle',
    footprint: 'USB_C_Receptacle_GCT_USB4105',
    modelKey: 'usb-c-receptacle',
    kicadPath: `${KICAD_BASE}Connector_USB.3dshapes/USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal.wrl`,
    lcscId: 'C2765186',
    schKind: 'usbc',
    schX: 112,
    schY: 310,
    schW: 96,
    schH: 152,
    pcbX: 3.8,
    pcbY: 14.0,
    bodyW: 7.8,
    bodyH: 8.94,
    rot3dDeg: -90,
    pins: [
      { num: 'A4', name: 'VBUS', net: 'VBUS_5V', schDx: 48, schDy: -52, schSide: 'R', padDx: 3.6, padDy: -2.6, padW: 1.2, padH: 0.7 },
      { num: 'A6', name: 'D+', net: 'USB_DP', schDx: 48, schDy: -26, schSide: 'R', padDx: 3.6, padDy: -0.6, padW: 1.2, padH: 0.6 },
      { num: 'A7', name: 'D-', net: 'USB_DN', schDx: 48, schDy: 0, schSide: 'R', padDx: 3.6, padDy: 0.6, padW: 1.2, padH: 0.6 },
      { num: 'A5', name: 'CC1', net: 'CC1', schDx: 48, schDy: 26, schSide: 'R', padDx: 3.6, padDy: -1.6, padW: 1.2, padH: 0.6 },
      { num: 'B5', name: 'CC2', net: 'CC2', schDx: 48, schDy: 46, schSide: 'R', padDx: 3.6, padDy: 1.6, padW: 1.2, padH: 0.6 },
      { num: 'A1', name: 'GND', net: 'GND', schDx: 48, schDy: 64, schSide: 'R', padDx: 3.6, padDy: 2.8, padW: 1.2, padH: 0.8 },
    ],
  },
  {
    id: 'U2',
    value: 'AMS1117-3.3',
    partName: '1A Low-Dropout 3.3V Voltage Regulator (SOT-223)',
    footprint: 'SOT-223-3_TabPin2',
    modelKey: 'sot-223-ams1117',
    kicadPath: `${KICAD_BASE}Package_TO_SOT_SMD.3dshapes/SOT-223.wrl`,
    lcscId: 'C6186',
    schKind: 'ldo',
    schX: 350,
    schY: 112,
    schW: 116,
    schH: 76,
    pcbX: 13.2,
    pcbY: 7.8,
    bodyW: 7.0,
    bodyH: 6.5,
    rot3dDeg: 0,
    pins: [
      { num: '3', name: 'VIN', net: 'VBUS_5V', schDx: -58, schDy: -14, schSide: 'L', padDx: -2.3, padDy: 2.9, padW: 1.2, padH: 1.8 },
      { num: '2', name: 'VOUT', net: '3V3', schDx: 58, schDy: -14, schSide: 'R', padDx: 0.0, padDy: -2.9, padW: 3.6, padH: 1.8 },
      { num: '1', name: 'GND', net: 'GND', schDx: 0, schDy: 38, schSide: 'B', padDx: 2.3, padDy: 2.9, padW: 1.2, padH: 1.8 },
    ],
  },
  {
    id: 'U3',
    value: 'CP2102N',
    partName: 'Silicon Labs USB-to-UART Bridge (QFN-28)',
    footprint: 'QFN-28-1EP_5×5mm_P0.5mm',
    modelKey: 'qfn-28-cp2102n',
    kicadPath: `${KICAD_BASE}Package_DFN_QFN.3dshapes/QFN-28-1EP_5x5mm_P0.5mm_EP3.35x3.35mm.wrl`,
    lcscId: 'C6568',
    schKind: 'uart',
    schX: 350,
    schY: 324,
    schW: 124,
    schH: 136,
    pcbX: 13.6,
    pcbY: 19.6,
    bodyW: 5.0,
    bodyH: 5.0,
    rot3dDeg: 0,
    pins: [
      { num: '4', name: 'D+', net: 'USB_DP', schDx: -62, schDy: -38, schSide: 'L', padDx: -2.4, padDy: -1.0, padW: 0.85, padH: 0.35 },
      { num: '5', name: 'D-', net: 'USB_DN', schDx: -62, schDy: -12, schSide: 'L', padDx: -2.4, padDy: 0.0, padW: 0.85, padH: 0.35 },
      { num: '8', name: 'VBUS', net: 'VBUS_5V', schDx: -62, schDy: 22, schSide: 'L', padDx: -2.4, padDy: 1.5, padW: 0.85, padH: 0.35 },
      { num: '3', name: 'GND', net: 'GND', schDx: -62, schDy: 48, schSide: 'L', padDx: 0.0, padDy: 0.0, padW: 3.1, padH: 3.1 },
      { num: '26', name: 'TXD', net: 'UART_RX', schDx: 62, schDy: -24, schSide: 'R', padDx: 2.4, padDy: -1.0, padW: 0.85, padH: 0.35 },
      { num: '25', name: 'RXD', net: 'UART_TX', schDx: 62, schDy: 0, schSide: 'R', padDx: 2.4, padDy: 0.0, padW: 0.85, padH: 0.35 },
      { num: '6', name: 'VDD', net: '3V3', schDx: 62, schDy: 34, schSide: 'R', padDx: 0.0, padDy: -2.4, padW: 0.35, padH: 0.85 },
    ],
  },
  {
    id: 'SW1',
    value: 'EN (RST)',
    partName: 'C&K SMD Tactile Reset Pushbutton',
    footprint: 'SW_SPST_CK_RS282G05A3',
    modelKey: 'sw-tact-smd',
    kicadPath: `${KICAD_BASE}Button_Switch_SMD.3dshapes/SW_SPST_CK_RS282G05A3.wrl`,
    lcscId: 'C318884',
    schKind: 'switch',
    schX: 468,
    schY: 204,
    schW: 64,
    schH: 34,
    pcbX: 22.6,
    pcbY: 7.0,
    bodyW: 8.0,
    bodyH: 3.5,
    rot3dDeg: 0,
    pins: [
      { num: '1', name: 'A', net: 'EN', schDx: -32, schDy: 0, schSide: 'L', padDx: -3.5, padDy: 0, padW: 1.4, padH: 2.2 },
      { num: '2', name: 'B', net: 'GND', schDx: 32, schDy: 0, schSide: 'R', padDx: 3.5, padDy: 0, padW: 1.4, padH: 2.2 },
    ],
  },
  {
    id: 'SW2',
    value: 'BOOT (IO0)',
    partName: 'C&K SMD Tactile Bootloader Pushbutton',
    footprint: 'SW_SPST_CK_RS282G05A3',
    modelKey: 'sw-tact-smd',
    kicadPath: `${KICAD_BASE}Button_Switch_SMD.3dshapes/SW_SPST_CK_RS282G05A3.wrl`,
    lcscId: 'C318884',
    schKind: 'switch',
    schX: 468,
    schY: 468,
    schW: 64,
    schH: 34,
    pcbX: 22.6,
    pcbY: 21.0,
    bodyW: 8.0,
    bodyH: 3.5,
    rot3dDeg: 0,
    pins: [
      { num: '1', name: 'A', net: 'IO0_BOOT', schDx: -32, schDy: 0, schSide: 'L', padDx: -3.5, padDy: 0, padW: 1.4, padH: 2.2 },
      { num: '2', name: 'B', net: 'GND', schDx: 32, schDy: 0, schSide: 'R', padDx: 3.5, padDy: 0, padW: 1.4, padH: 2.2 },
    ],
  },
  {
    id: 'J2',
    value: 'GPIO TOP 1×14',
    partName: '2.54mm Pitch 1×14 Vertical Pin Header (North)',
    footprint: 'PinHeader_1x14_P2.54mm_Vertical',
    modelKey: 'pinheader-1x14',
    kicadPath: `${KICAD_BASE}Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x14_P2.54mm_Vertical.wrl`,
    lcscId: 'C124375',
    schKind: 'header',
    schX: 904,
    schY: 228,
    schW: 104,
    schH: 288,
    pcbX: 27.01,
    pcbY: 2.0,
    bodyW: 35.56,
    bodyH: 2.54,
    rot3dDeg: 90,
    modelOffsetX: -16.51,
    modelOffsetY: 0,
    pins: makeHeaderPins(HEADER_TOP_NETS, 'L'),
  },
  {
    id: 'J3',
    value: 'GPIO BOT 1×14',
    partName: '2.54mm Pitch 1×14 Vertical Pin Header (South)',
    footprint: 'PinHeader_1x14_P2.54mm_Vertical',
    modelKey: 'pinheader-1x14',
    kicadPath: `${KICAD_BASE}Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x14_P2.54mm_Vertical.wrl`,
    lcscId: 'C124375',
    schKind: 'header',
    schX: 904,
    schY: 544,
    schW: 104,
    schH: 288,
    pcbX: 27.01,
    pcbY: 26.0,
    bodyW: 35.56,
    bodyH: 2.54,
    rot3dDeg: 90,
    modelOffsetX: -16.51,
    modelOffsetY: 0,
    pins: makeHeaderPins(HEADER_BOT_NETS, 'L'),
  },
  {
    id: 'R1',
    value: '5.1kΩ',
    partName: 'USB-C CC1 Pull-Down Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C23186',
    schKind: 'resistor',
    schX: 214,
    schY: 368,
    schW: 52,
    schH: 20,
    pcbX: 9.4,
    pcbY: 12.6,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('CC1', 'GND'),
  },
  {
    id: 'R2',
    value: '5.1kΩ',
    partName: 'USB-C CC2 Pull-Down Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C23186',
    schKind: 'resistor',
    schX: 214,
    schY: 408,
    schW: 52,
    schH: 20,
    pcbX: 9.4,
    pcbY: 15.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('CC2', 'GND'),
  },
  {
    id: 'R3',
    value: '10kΩ',
    partName: 'EN Reset Pull-Up Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C25804',
    schKind: 'resistor',
    schX: 468,
    schY: 146,
    schW: 52,
    schH: 20,
    pcbX: 25.4,
    pcbY: 11.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('3V3', 'EN'),
  },
  {
    id: 'R4',
    value: '10kΩ',
    partName: 'IO0 Boot Pull-Up Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C25804',
    schKind: 'resistor',
    schX: 468,
    schY: 422,
    schW: 52,
    schH: 20,
    pcbX: 25.4,
    pcbY: 16.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('3V3', 'IO0_BOOT'),
  },
  {
    id: 'R5',
    value: '1kΩ',
    partName: 'Power LED Current-Limit Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C21190',
    schKind: 'resistor',
    schX: 590,
    schY: 98,
    schW: 52,
    schH: 20,
    pcbX: 12.6,
    pcbY: 13.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('3V3', 'PWR_LED_A'),
  },
  {
    id: 'R6',
    value: '1kΩ',
    partName: 'IO48 Status LED Limit Resistor (0603)',
    footprint: 'R_0603_1608Metric',
    modelKey: 'r-0603',
    kicadPath: `${KICAD_BASE}Resistor_SMD.3dshapes/R_0603_1608Metric.wrl`,
    lcscId: 'C21190',
    schKind: 'resistor',
    schX: 660,
    schY: 500,
    schW: 52,
    schH: 20,
    pcbX: 21.2,
    pcbY: 14.0,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('IO48_LED', 'GND'),
  },
  {
    id: 'C1',
    value: '10µF',
    partName: 'VBUS 5V Input Bulk Capacitor (0603)',
    footprint: 'C_0603_1608Metric',
    modelKey: 'c-0603',
    kicadPath: `${KICAD_BASE}Capacitor_SMD.3dshapes/C_0603_1608Metric.wrl`,
    lcscId: 'C15849',
    schKind: 'capacitor',
    schX: 238,
    schY: 158,
    schW: 24,
    schH: 48,
    pcbX: 5.2,
    pcbY: 6.4,
    bodyW: 0.8,
    bodyH: 1.6,
    rot3dDeg: 90,
    pins: make0603Pins('VBUS_5V', 'GND', true),
  },
  {
    id: 'C2',
    value: '10µF',
    partName: '3V3 Output Decoupling Capacitor (0603)',
    footprint: 'C_0603_1608Metric',
    modelKey: 'c-0603',
    kicadPath: `${KICAD_BASE}Capacitor_SMD.3dshapes/C_0603_1608Metric.wrl`,
    lcscId: 'C15849',
    schKind: 'capacitor',
    schX: 468,
    schY: 78,
    schW: 24,
    schH: 48,
    pcbX: 18.6,
    pcbY: 11.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('3V3', 'GND'),
  },
  {
    id: 'C3',
    value: '100nF',
    partName: 'CP2102N 3V3 Bypass Capacitor (0603)',
    footprint: 'C_0603_1608Metric',
    modelKey: 'c-0603',
    kicadPath: `${KICAD_BASE}Capacitor_SMD.3dshapes/C_0603_1608Metric.wrl`,
    lcscId: 'C15849',
    schKind: 'capacitor',
    schX: 350,
    schY: 468,
    schW: 24,
    schH: 48,
    pcbX: 18.6,
    pcbY: 16.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('3V3', 'GND'),
  },
  {
    id: 'C4',
    value: '100nF',
    partName: 'EN Power-On Reset RC Delay Capacitor (0603)',
    footprint: 'C_0603_1608Metric',
    modelKey: 'c-0603',
    kicadPath: `${KICAD_BASE}Capacitor_SMD.3dshapes/C_0603_1608Metric.wrl`,
    lcscId: 'C15849',
    schKind: 'capacitor',
    schX: 492,
    schY: 274,
    schW: 24,
    schH: 48,
    pcbX: 22.6,
    pcbY: 11.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    pins: make0603Pins('EN', 'GND'),
  },
  {
    id: 'D1',
    value: 'PWR CRIMSON',
    partName: '3V3 Power Indicator LED — Arterial Red (0603)',
    footprint: 'LED_0603_1608Metric',
    modelKey: 'led-0603',
    kicadPath: `${KICAD_BASE}LED_SMD.3dshapes/LED_0603_1608Metric.wrl`,
    lcscId: 'C2286',
    schKind: 'led',
    schX: 684,
    schY: 98,
    schW: 48,
    schH: 24,
    pcbX: 15.6,
    pcbY: 13.4,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    ledColor: '#f7091d',
    pins: make0603Pins('PWR_LED_A', 'GND'),
  },
  {
    id: 'D2',
    value: 'IO48 EMBER',
    partName: 'User Programmable GPIO48 LED — Ember (0603)',
    footprint: 'LED_0603_1608Metric',
    modelKey: 'led-0603',
    kicadPath: `${KICAD_BASE}LED_SMD.3dshapes/LED_0603_1608Metric.wrl`,
    lcscId: 'C2286',
    schKind: 'led',
    schX: 744,
    schY: 500,
    schW: 48,
    schH: 24,
    pcbX: 24.8,
    pcbY: 14.0,
    bodyW: 1.6,
    bodyH: 0.8,
    rot3dDeg: 0,
    ledColor: '#ff5533',
    pins: make0603Pins('IO48_LED', 'GND'),
  },
];

// Clean orthogonal schematic wires connecting the exact pin positions above.
const SCH_WIRES: readonly SchematicWire[] = [
  // VBUS_5V from USB-C -> C1 -> AMS1117 VIN & CP2102N VBUS
  { net: 'VBUS_5V', points: [[160, 258], [238, 258], [238, 98], [292, 98]] },
  { net: 'VBUS_5V', points: [[238, 134], [238, 98]] },
  { net: 'VBUS_5V', points: [[238, 258], [238, 346], [288, 346]] },
  // 3V3 rail from AMS1117 VOUT -> C2 -> R3 -> R5 -> ESP32 3V3 -> J2
  { net: '3V3', points: [[408, 98], [468, 98], [564, 98]] },
  { net: '3V3', points: [[468, 98], [468, 54]] },
  { net: '3V3', points: [[432, 98], [432, 146], [442, 146]] },
  { net: '3V3', points: [[432, 146], [432, 226], [542, 226]] },
  { net: '3V3', points: [[432, 226], [432, 358], [412, 358]] },
  { net: '3V3', points: [[432, 358], [432, 422], [442, 422]] },
  // USB differential pair D+/D- -> CP2102N & ESP32 native USB
  { net: 'USB_DP', points: [[160, 284], [288, 284]] },
  { net: 'USB_DP', points: [[262, 284], [262, 382], [542, 382]] },
  { net: 'USB_DN', points: [[160, 310], [288, 310]] },
  { net: 'USB_DN', points: [[250, 310], [250, 358], [542, 358]] },
  // USB-C CC1 / CC2 pull-downs
  { net: 'CC1', points: [[160, 336], [176, 336], [176, 368], [188, 368]] },
  { net: 'CC2', points: [[160, 356], [168, 356], [168, 408], [188, 408]] },
  // UART TX / RX between CP2102N and ESP32-S3
  { net: 'UART_RX', points: [[412, 300], [542, 300]] },
  { net: 'UART_TX', points: [[412, 324], [542, 324]] },
  // EN reset circuit: R3 -> SW1 -> C4 -> ESP32 EN
  { net: 'EN', points: [[494, 146], [512, 146], [512, 250], [542, 250]] },
  { net: 'EN', points: [[436, 204], [512, 204]] },
  { net: 'EN', points: [[492, 250], [492, 204]] },
  { net: '3V3', points: [[350, 444], [350, 422], [432, 422]] },
  // IO0_BOOT circuit: R4 -> SW2 -> ESP32 IO0
  { net: 'IO0_BOOT', points: [[494, 422], [512, 422], [512, 274], [542, 274]] },
  { net: 'IO0_BOOT', points: [[436, 468], [512, 468], [512, 422]] },
  // PWR_LED_A & IO48_LED
  { net: 'PWR_LED_A', points: [[616, 98], [660, 98]] },
  { net: 'IO48_LED', points: [[738, 406], [768, 406], [768, 456], [622, 456], [622, 500], [634, 500]] },
  { net: 'IO48_LED', points: [[686, 500], [720, 500]] },
  // GPIOs from ESP32 right side to J2 Top Header
  { net: 'GPIO4', points: [[738, 202], [790, 202], [790, 158], [852, 158]] },
  { net: 'GPIO5', points: [[738, 226], [802, 226], [802, 178], [852, 178]] },
  { net: 'GPIO6', points: [[738, 250], [814, 250], [814, 198], [852, 198]] },
  { net: 'GPIO7', points: [[738, 274], [826, 274], [826, 218], [852, 218]] },
  { net: 'GPIO15', points: [[738, 298], [836, 298], [836, 238], [852, 238]] },
  { net: 'GPIO16', points: [[738, 322], [842, 322], [842, 258], [852, 258]] },
  { net: 'GPIO17', points: [[738, 346], [826, 346], [826, 278], [852, 278]] },
  { net: 'GPIO18', points: [[738, 370], [836, 370], [836, 298], [852, 298]] },
];

// 45-degree chamfered real millimeter F.Cu and B.Cu PCB traces.
const TRACES: readonly PcbTrace[] = [
  // Power rails (0.50 mm wide F.Cu)
  { net: 'VBUS_5V', layer: 'F.Cu', widthMm: 0.5, points: [[7.4, 11.4], [7.4, 8.6], [5.2, 6.4], [5.2, 5.6]] },
  { net: 'VBUS_5V', layer: 'F.Cu', widthMm: 0.5, points: [[5.2, 6.4], [8.5, 6.4], [10.9, 8.8], [10.9, 10.7]] },
  { net: 'VBUS_5V', layer: 'B.Cu', widthMm: 0.45, points: [[7.4, 11.4], [8.8, 12.8], [8.8, 19.2], [10.5, 20.9], [10.5, 26.0]] },
  { net: '3V3', layer: 'F.Cu', widthMm: 0.5, points: [[13.2, 4.9], [10.5, 4.9], [10.5, 2.0]] },
  { net: '3V3', layer: 'F.Cu', widthMm: 0.5, points: [[13.2, 4.9], [16.8, 4.9], [17.8, 5.9], [17.8, 11.4]] },
  { net: '3V3', layer: 'F.Cu', widthMm: 0.45, points: [[17.8, 11.4], [16.5, 11.4], [14.5, 13.4], [11.8, 13.4]] },
  { net: '3V3', layer: 'F.Cu', widthMm: 0.45, points: [[17.8, 11.4], [24.6, 11.4], [27.4, 8.6], [28.8, 7.8]] },
  { net: '3V3', layer: 'B.Cu', widthMm: 0.4, points: [[17.8, 11.4], [17.8, 16.4], [15.4, 16.4], [13.6, 17.2]] },
  // USB D+/D- differential pair (0.25 mm matched pair)
  { net: 'USB_DP', layer: 'F.Cu', widthMm: 0.25, points: [[7.4, 13.4], [8.4, 13.4], [10.2, 15.2], [10.2, 17.6], [11.2, 18.6]] },
  { net: 'USB_DN', layer: 'F.Cu', widthMm: 0.25, points: [[7.4, 14.6], [8.0, 14.6], [9.6, 16.2], [9.6, 18.0], [11.2, 19.6]] },
  { net: 'USB_DP', layer: 'B.Cu', widthMm: 0.25, points: [[11.2, 18.6], [12.4, 19.8], [26.6, 19.8], [28.8, 19.5]] },
  { net: 'USB_DN', layer: 'B.Cu', widthMm: 0.25, points: [[11.2, 19.6], [12.2, 20.6], [26.4, 20.6], [28.8, 18.2]] },
  // USB-C CC1 / CC2
  { net: 'CC1', layer: 'F.Cu', widthMm: 0.25, points: [[7.4, 12.4], [8.4, 12.4], [8.6, 12.6]] },
  { net: 'CC2', layer: 'F.Cu', widthMm: 0.25, points: [[7.4, 15.6], [8.4, 15.6], [8.6, 15.4]] },
  // UART TX / RX from CP2102N to ESP32-S3
  { net: 'UART_RX', layer: 'F.Cu', widthMm: 0.25, points: [[16.0, 18.6], [20.4, 18.6], [24.2, 14.8], [28.8, 14.3]] },
  { net: 'UART_TX', layer: 'F.Cu', widthMm: 0.25, points: [[16.0, 19.6], [21.0, 19.6], [25.0, 15.6], [28.8, 15.6]] },
  // EN & IO0_BOOT control nets
  { net: 'EN', layer: 'F.Cu', widthMm: 0.25, points: [[19.1, 7.0], [19.1, 9.6], [20.8, 11.4], [21.8, 11.4]] },
  { net: 'EN', layer: 'F.Cu', widthMm: 0.25, points: [[26.2, 11.4], [27.4, 10.2], [28.8, 9.1]] },
  { net: 'EN', layer: 'B.Cu', widthMm: 0.25, points: [[19.1, 7.0], [15.6, 3.5], [15.58, 2.0]] },
  { net: 'IO0_BOOT', layer: 'F.Cu', widthMm: 0.25, points: [[19.1, 21.0], [20.4, 19.7], [26.2, 16.4], [28.8, 11.7]] },
  { net: 'IO0_BOOT', layer: 'B.Cu', widthMm: 0.25, points: [[19.1, 21.0], [19.1, 22.5], [15.58, 26.0]] },
  // LEDs
  { net: 'PWR_LED_A', layer: 'F.Cu', widthMm: 0.25, points: [[13.4, 13.4], [14.8, 13.4]] },
  { net: 'IO48_LED', layer: 'F.Cu', widthMm: 0.25, points: [[28.8, 16.9], [27.4, 16.9], [25.6, 15.1], [25.6, 14.0]] },
  { net: 'IO48_LED', layer: 'F.Cu', widthMm: 0.25, points: [[24.0, 14.0], [22.0, 14.0]] },
  // GPIO fanout from ESP32-S3 to J2 North & J3 South headers
  { net: 'GPIO4', layer: 'F.Cu', widthMm: 0.25, points: [[31.7, 5.4], [30.1, 3.8], [18.12, 3.8], [18.12, 2.0]] },
  { net: 'GPIO5', layer: 'F.Cu', widthMm: 0.25, points: [[33.7, 5.4], [32.3, 4.0], [20.66, 4.0], [20.66, 2.0]] },
  { net: 'GPIO6', layer: 'F.Cu', widthMm: 0.25, points: [[35.7, 5.4], [34.5, 4.2], [23.20, 4.2], [23.20, 2.0]] },
  { net: 'GPIO7', layer: 'F.Cu', widthMm: 0.25, points: [[37.7, 5.4], [36.5, 4.2], [25.74, 4.2], [25.74, 2.0]] },
  { net: 'GPIO15', layer: 'F.Cu', widthMm: 0.25, points: [[39.7, 5.4], [38.3, 4.0], [28.28, 4.0], [28.28, 2.0]] },
  { net: 'GPIO16', layer: 'F.Cu', widthMm: 0.25, points: [[41.7, 5.4], [40.1, 3.8], [30.82, 3.8], [30.82, 2.0]] },
  { net: 'GPIO17', layer: 'B.Cu', widthMm: 0.25, points: [[33.7, 22.6], [33.7, 23.6], [33.36, 24.0], [33.36, 2.0]] },
  { net: 'GPIO18', layer: 'B.Cu', widthMm: 0.25, points: [[35.7, 22.6], [35.7, 23.6], [35.90, 23.8], [35.90, 2.0]] },
  // GND return bus
  { net: 'GND', layer: 'B.Cu', widthMm: 0.55, points: [[7.4, 16.8], [13.6, 19.6], [26.1, 21.0], [28.8, 6.5], [43.52, 2.0]] },
  { net: 'GND', layer: 'B.Cu', widthMm: 0.55, points: [[13.6, 19.6], [13.04, 26.0], [43.52, 26.0]] },
];

const VIAS: readonly PcbVia[] = [
  { net: 'VBUS_5V', x: 7.4, y: 11.4, outerMm: 0.9, drillMm: 0.45 },
  { net: '3V3', x: 17.8, y: 11.4, outerMm: 0.9, drillMm: 0.45 },
  { net: 'USB_DP', x: 11.2, y: 18.6, outerMm: 0.75, drillMm: 0.35 },
  { net: 'USB_DN', x: 11.2, y: 19.6, outerMm: 0.75, drillMm: 0.35 },
  { net: 'EN', x: 19.1, y: 7.0, outerMm: 0.8, drillMm: 0.4 },
  { net: 'IO0_BOOT', x: 19.1, y: 21.0, outerMm: 0.8, drillMm: 0.4 },
  { net: 'GPIO17', x: 33.7, y: 22.6, outerMm: 0.75, drillMm: 0.35 },
  { net: 'GPIO18', x: 35.7, y: 22.6, outerMm: 0.75, drillMm: 0.35 },
  { net: 'GND', x: 10.2, y: 12.6, outerMm: 0.85, drillMm: 0.4 },
  { net: 'GND', x: 16.4, y: 13.4, outerMm: 0.85, drillMm: 0.4 },
  { net: 'GND', x: 26.1, y: 7.0, outerMm: 0.85, drillMm: 0.4 },
  { net: 'GND', x: 26.1, y: 21.0, outerMm: 0.85, drillMm: 0.4 },
];

export const ESP32_BOARD: Esp32Board = {
  name: 'VEIN ESP32-S3 DevBoard',
  revision: 'REV 1.0 · KiCad 8.0.8 3D',
  widthMm: 54.0,
  heightMm: 28.0,
  thicknessMm: 1.6,
  nets: NETS,
  components: COMPONENTS,
  schWires: SCH_WIRES,
  traces: TRACES,
  vias: VIAS,
};

export function getNetColor(netName: string): string {
  const found = NETS.find((n) => n.name === netName);
  return found ? found.color : '#a6adc8';
}

export function getComponentNets(comp: ComponentDef): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of comp.pins) {
    if (p.net && !seen.has(p.net)) {
      seen.add(p.net);
      out.push(p.net);
    }
  }
  return out;
}

/** Real geometric Design Rule Check (board boundary, trace width, component courtyard overlap). */
export function runDrc(board: Esp32Board): DrcReport {
  const violations: string[] = [];
  let padCount = 0;

  for (const c of board.components) {
    padCount += c.pins.length;
    const x0 = c.pcbX - c.bodyW * 0.5;
    const x1 = c.pcbX + c.bodyW * 0.5;
    const y0 = c.pcbY - c.bodyH * 0.5;
    const y1 = c.pcbY + c.bodyH * 0.5;
    if (x0 < -0.5 || x1 > board.widthMm + 0.5 || y0 < -0.5 || y1 > board.heightMm + 0.5) {
      violations.push(`${c.id} exceeds FR-4 board outline`);
    }
  }

  for (let i = 0; i < board.components.length; i++) {
    const a = board.components[i];
    if (!a) continue;
    for (let j = i + 1; j < board.components.length; j++) {
      const b = board.components[j];
      if (!b) continue;
      const dx = Math.abs(a.pcbX - b.pcbX);
      const dy = Math.abs(a.pcbY - b.pcbY);
      if (dx < (a.bodyW + b.bodyW) * 0.5 - 0.05 && dy < (a.bodyH + b.bodyH) * 0.5 - 0.05) {
        violations.push(`Courtyard overlap: ${a.id} vs ${b.id}`);
      }
    }
  }

  for (const t of board.traces) {
    if (t.widthMm < 0.15) {
      violations.push(`Trace ${t.net} width ${t.widthMm}mm < 0.15mm min`);
    }
    for (const [px, py] of t.points) {
      if (px < 0 || px > board.widthMm || py < 0 || py > board.heightMm) {
        violations.push(`Trace ${t.net} vertex (${px}, ${py}) out of bounds`);
      }
    }
  }

  return {
    violations,
    traceCount: board.traces.length,
    viaCount: board.vias.length,
    padCount,
  };
}
