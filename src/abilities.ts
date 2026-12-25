import { SPELLS } from './spells';
import { MOVES, ELEMENT_INFO, type Element, type Move } from './elements';

/** The picture style used when a power is announced in the middle of your view. */
export type Glyph = 'fire' | 'force' | 'grasp' | 'cut' | 'storm' | 'beam' | 'void' | 'meteor' | 'ice' | 'time' | 'water' | 'earth' | 'air' | 'mend';

/** One thing the player can have equipped: either a wizard spell or an element move. */
export interface Ability { name: string; color: string; hint: string; glyph: Glyph; spell?: number; move?: Move }
/** A set of abilities that share the ring: all the spells, or one element. */
export interface Group { name: string; color: string; hint: string; glyph: Glyph; items: Ability[] }
export interface Loadout { id: 'spells' | 'elements'; name: string; groups: Group[] }

const SPELL_GLYPHS: Glyph[] = ['fire', 'force', 'grasp', 'cut', 'storm', 'beam', 'void', 'meteor', 'ice', 'time', 'mend'];
const jet = MOVES.find((m) => m.id === 'jet')!;

/** The wizard's spells, plus the flamethrower that lets you fly. */
export const WIZARD: Loadout = {
  id: 'spells',
  name: 'Spells',
  groups: [{
    name: 'Spells', color: '#ffd27a', hint: 'The wizard\'s powers', glyph: 'force',
    items: [
      ...SPELLS.map((s, i): Ability => ({ name: s.name, color: s.color, hint: s.hint, glyph: SPELL_GLYPHS[i] ?? 'force', spell: i })),
      { name: jet.name, color: '#ff7a2a', hint: jet.hint, glyph: 'fire', move: jet },
    ],
  }],
};

/** The four elements, ten moves each. */
export const ELEMENTS: Loadout = {
  id: 'elements',
  name: 'Elements',
  groups: (['fire', 'water', 'earth', 'air'] as Element[]).map((el): Group => ({
    name: ELEMENT_INFO[el].name,
    color: ELEMENT_INFO[el].color,
    hint: ELEMENT_INFO[el].hint,
    glyph: el,
    items: MOVES.filter((m) => m.element === el).map((m): Ability => ({ name: m.name, color: ELEMENT_INFO[el].color, hint: m.hint, glyph: el, move: m })),
  })),
};
