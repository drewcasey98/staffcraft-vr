import type { Village } from './village';
import type { Physics } from './pieces';
import type { Plaza, Road } from './terrain';

/**
 * What makes one map different from another: the shape of its land, what fills
 * its hollows, its colours, what grows there, and who can be fought where.
 * `land.now` is the map being played; the maps themselves are in realms.ts.
 */
export type RealmId = 'emberfall' | 'cinder' | 'frost' | 'isles' | 'city' | 'own' | 'stead';
type RGB = [number, number, number];

export interface Paint {
  /** The ground's own colour, and broad drifts of others laid over it. */
  base: string; drifts: RGB[];
  /** Short strokes over everything, light and dark. */
  stroke: [RGB, RGB];
  shore: RGB;
  worn: RGB;
  /** Packed earth: underneath, on top, pebbles. */
  road: [RGB, RGB, RGB];
  /** Cobbles as hue, saturation, lightness, and the mortar between them. */
  cobble: RGB; mortar: RGB;
  /** What the ground turns into toward the edge of the map (linear colour). */
  edge: RGB;
  /** Bare rock on steep ground (linear colour), and how much of it shows. */
  rock: RGB; steep: number;
  /** The layers under the turf, from the top (linear colours). */
  under: [RGB, RGB, RGB, RGB];
  /** The hills beyond: near, further, deep, and high up. */
  hills: [string, string, string, string];
  /** Colour of the grass, multiplied in. */
  grass: RGB;
}

export type TreeKind = 'oak' | 'pine' | 'birch' | 'blossom' | 'charred' | 'snowpine' | 'bare' | 'gold' | 'azure';
export interface Growth {
  /** Four kinds of tree, and how likely each is in the middle of the map and in the ring around it. */
  kinds: [TreeKind, TreeKind, TreeKind, TreeKind]; inner: number[]; outer: number[];
  count: number;
  /** Trees somebody planted: where each stands, whatever else grows or is paved there. */
  planted?: [number, number][];
  /** Share of all trees that stand in the middle. */
  mid: number;
  bushes: number; bush: [string, string]; bushTint: [number, number, number];
  rocks: number; rock: [string, string];
  reeds: boolean;
  /** Woods on the hills out of reach: how many, and from dark to light. */
  far: number; farLeaf: number; farLow: string; farHigh: string;
}

/** Mountains all round. Null where there are none. */
export interface Peaks { forest: string; meadow: string; rock: string; dark: string; snow: string; haze: string; snowLine: number; treeLine: number; tall: number }

/** Parts of the sky that differ from the usual, on a clear day; other weathers lean toward it. */
export type Air = Partial<{ top: string; mid: string; bottom: string; fog: string; near: number; far: number; sun: string; sunK: number; fill: string; ground: string; fillK: number; cloud: string; glow: string; stars: number; rise: number; cover: number; heavy: number }>;

export interface Realm {
  id: RealmId;
  name: string;
  note: string;
  color: string;
  /** What is said on arriving. */
  arrive: string;
  /** The player built what stands here, and may build more. */
  made?: boolean;
  /** Where the player first stands: x, z and the way they face. */
  spawn: [number, number, number];
  /** Where a siege begins. */
  stand: [number, number, number];
  /** Height of the land, distance to the water's (or the lava's) edge, and height of the hills beyond. */
  shape(x: number, z: number): number;
  shore(x: number, z: number): number;
  hill(x: number, z: number): number;
  roads: Road[];
  plazas: Plaza[];
  build(ph: Physics): Village;
  liquid: 'water' | 'lava' | 'none';
  /** The land is all snow: there is always water to be had. */
  snow: boolean;
  /** Solid ground ends: beyond it is nothing but air. */
  isles: boolean;
  /** Streets, pavements and a park, drawn along the lines in terrain.ts (GRIDLINES). */
  city?: boolean;
  /** Where the ground is ice from the start. */
  ice?(x: number, z: number): number;
  /** How much of the grass grows here, 0 to 1. */
  meadow(x: number, z: number): number;
  paint: Paint;
  /** Anything else to draw on the ground. `X` turns metres into pixels. */
  daub?(g: CanvasRenderingContext2D, X: (m: number) => number, px: number, r: () => number): void;
  growth: Growth;
  peaks: Peaks | null;
  air: Air;
  /** What drifts down out of a clear sky. */
  fall: 'snow' | 'ash' | null;
  /** The old town's fountain and well are here. */
  fountain: boolean;
  /** Where each boss and rival is met here: them, then you. Those that are missing are met at home. */
  /** The piece of it that fits on a table: where, how far across (half), where its people gather, and how it is turned to begin with. */
  table: { x: number; z: number; r: number; heart: [number, number]; turn?: number };
  fights: Record<string, { at: [number, number]; you: [number, number, number] }>;
}

/** The map being played. Set before anything is built. */
export const land = { now: null as unknown as Realm };
