import type { Easing } from "./evaluation.js";
import type { Point } from "./geometry.js";

export const maxNoteLength = 100000;

export interface Asset {
  id: string;
  path: string;
  mime: string;
  bytes: number;
  sha256: string;
  fontFamily?: string;
  license?: string;
}
export interface Style {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fontSize?: number;
  fontId?: string;
  weight?: number;
  align?: "left" | "center" | "right";
}
export interface Transform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}
type Port = "center" | "left" | "right" | "top" | "bottom";
export interface Connection {
  from: string;
  to: string;
  fromPort?: Port;
  toPort?: Port;
  route: "straight" | "elbow" | "curve";
  bend?: number;
}
export interface Element extends Partial<Transform>, Style {
  id: string;
  kind: "rect" | "ellipse" | "line" | "image" | "text" | "group";
  parent?: string;
  space?: "world" | "screen";
  style?: string;
  template?: boolean;
  width?: number;
  height?: number;
  radius?: number;
  points?: Point[];
  connection?: Connection;
  text?: string;
  asset?: string;
}
export interface Animation {
  target: string;
  start: "click" | "with" | "after";
  delayMs?: number;
  durationMs: number;
  easing?: Easing;
  repeat?: number | "forever";
  cloneEveryMs?: number;
  to?: Partial<Transform>;
  keyframes?: { atMs: number; to: Partial<Transform> }[];
  path?: Point[];
}
export interface Scene {
  id: string;
  views?: { name: string; x: number; y: number; scale: number }[];
  camera?: Partial<Pick<Transform, "x" | "y" | "scale">>;
  objects: Element[];
  steps: { animations: Animation[]; name?: string }[];
  notes?: string;
  background?: string;
  layers?: { id: string; visible: boolean }[];
}
export interface Project {
  projectId: string;
  commonNotes?: string;
  viewport: { width: number; height: number };
  assets: Asset[];
  styles: (Style & { id: string })[];
  layers: { id: string; placement: "front" | "back"; visible?: boolean; objects: Element[] }[];
  scenes: Scene[];
}
export interface CompiledProject {
  definition: Project;
  hash: string;
}
