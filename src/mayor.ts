import type { Stead, Stock } from './stead';

/**
 * What the mayor says to somebody who has just come to the valley: one thing at
 * a time, each of them something to do, and none of them left behind before it
 * has been done. All of it takes about ten minutes, and can be skipped.
 */
export type Mark = 'tabs' | 'land' | 'book' | 'pot' | 'figure' | 'board' | { kit: string };
export interface Lesson {
  say: string;
  /** What is to be done now. Without it there is only a button to go on. */
  task?: string;
  done?: (t: Tour) => boolean;
  /** What a golden arrow points at. */
  mark?: Mark;
  /** The town has at least this much when it begins, so that nobody gets stuck. */
  least?: Stock;
  begin?: (t: Tour) => void;
}
/** What the mayor can see of the town. */
export interface Tour { books: Stead; seen: Set<string>; small: boolean; hurry(): void; tip(): void }

export const LESSONS: Lesson[] = [
  { say: 'Welcome to Hearthvale! I am Mayor Bramwell. So far it is one cottage, one fountain and me. Will you help me make a town of it?' },
  { say: 'The little buildings along the edge are yours to place. Under each is what it costs. The words below them, like Homes, Work and Money, turn to other shelves. Touch one with a finger.', mark: 'tabs' },
  { say: 'Everything is built with wood, so that comes first. Touch Work, pinch the Woodcutter’s, and let it go over the grass. Then hold a finger over it: a wizard’s hand makes the work go six times as fast.', task: 'Build a Woodcutter’s', done: (t) => t.books.ready('lodge') > 0, mark: { kit: 'lodge' }, least: { wood: 10 } },
  { say: 'Now something to eat. A Wheat field is on the shelf called Food. Set one down wherever you like.', task: 'Build a Wheat field', done: (t) => t.books.ready('field') > 0, mark: { kit: 'field' }, least: { wood: 12 } },
  { say: 'Look down the road! When there is a free bed and something to eat, a family moves in by itself. Each of them picks the work the town needs most. You never have to tell them.', task: 'Wait for the first family', done: (t) => t.books.folk.length > 0, begin: (t) => t.hurry() },
  { say: 'Now for money. Coins come from selling. Touch Money and build a Market stall: it sells the food we can spare, and always leaves us enough to eat.', task: 'Build a Market stall', done: (t) => t.books.ready('stall') > 0, mark: { kit: 'stall' }, least: { wood: 34 } },
  { say: 'The stall pays into our storehouse by itself. But customers leave tips, and they pile up over the counter. Touch the shining coins to pick them up.', task: 'Pick up the coins', done: (t) => t.seen.has('pot'), mark: 'pot', begin: (t) => t.tip() },
  { say: 'If you ever wonder what a building does, or why it has stopped, hold a finger over it. Its card tells you. It works on the shelves too.', task: 'Look at a card', done: (t) => t.seen.has('card') },
  { say: 'The board across the table is our storehouse. Green is coming in, red is going out. Keep an eye on the bread and the wheat.', mark: 'board' },
  { say: 'More people means more hands, and for that we need beds. Build a second cottage.', task: 'Build a Cottage', done: (t) => t.books.ready('cottage') > 1 || t.books.beds >= 8, mark: { kit: 'cottage' }, least: { wood: 26 } },
  { say: 'Now come down and meet everybody! Pick up the little ivory wizard beside the table, and stand it in a street.', task: 'Go down into the town', done: (t) => t.small, mark: 'figure' },
  { say: 'Here you are, at our size! Walk up to somebody and look at them. Ask if you can help. They pay for favours, and it makes you friends.', task: 'Talk to somebody', done: (t) => t.seen.has('talk') },
  { say: 'Two last things. When there are 6 of us and 50 coins in the storehouse, press the sign for more land beside the bell. And you are a wizard: rain on a field, or a blast at a quarry, doubles the work there for a while.' },
  { say: 'The rest is in the Town book: goals to pick from, every building, and how it all works. Hold both arms up to grow big again, and touch the words Town book at the edge of the table. Here is a little something to start with.', mark: 'book' },
];
export const GIFT: Stock = { coins: 30, wood: 30 };

/** Said once, the first time it is worth knowing. */
export interface Tip { id: string; when: (b: Stead, wrecked: number) => boolean; title: string; text: string }
const idle = (b: Stead) => b.folk.reduce((n, p) => n + (!p.child && !p.job ? 1 : 0), 0);
const empty = (b: Stead) => b.sites.some((s) => s.role.jobs && !s.hands && !s.down && s.level > 0);
export const TIPS: Tip[] = [
  { id: 'hungry', when: (b) => b.folk.length > 0 && b.larder < 3, title: 'The storehouse is out of food', text: 'Work is slow and nobody new will come. Build another wheat field' },
  { id: 'beds', when: (b) => b.folk.length > 3 && b.beds - b.folk.length < 2, title: 'Every bed is taken', text: 'Families only move in where there is a free bed. Build a home' },
  { id: 'land', when: (b) => b.canGrow(), title: 'You can have more land', text: 'Press the sign beside the bell. New buildings come with it' },
  { id: 'seal', when: (b) => b.spare > 0 && b.perks.length === 0, title: 'You have a seal to spend', text: 'Open the Town book and touch Bonuses. What you pick lasts for good' },
  { id: 'planks', when: (b) => b.ring >= 2 && !b.count('sawmill') && b.folk.length > 11, title: 'Buildings can be made bigger', text: 'It takes planks. A sawmill cuts them from wood' },
  { id: 'bigger', when: (b) => b.sites.some((s) => { const c = b.bigger(s); return !!c && b.has(c); }), title: 'You can make a building bigger', text: 'Hold a finger over one and touch the button on its card' },
  { id: 'food', when: (b) => b.folk.length > 9 && b.table < 2, title: 'More on the table', text: 'Eggs, milk and fish are eaten too. The more kinds there are, the sooner people come' },
  { id: 'broken', when: (_, w) => w > 0, title: 'Something is broken', text: 'Nothing is made there until it is mended. Hold Restore on it' },
  { id: 'idle', when: (b) => idle(b) > 2, title: 'Some of them have no work', text: 'Build more places to work: a field, a quarry, or a shop' },
  { id: 'hands', when: (b) => b.folk.length > 5 && empty(b) && idle(b) === 0, title: 'There are not enough hands', text: 'Some places stand empty. More homes bring more workers' },
  { id: 'full', when: (b) => b.goods.wood >= b.room - 1 || b.goods.stone >= b.room - 1 || b.goods.wheat >= b.room - 1, title: 'The storehouse is full', text: 'What does not fit is lost. Build a barn, or more shops to sell it' },
  { id: 'shop', when: (b) => b.ring >= 2 && !b.count('shop') && b.goods.wood > b.room * 0.6, title: 'More than you can use', text: 'A General store turns spare wood and stone into coins' },
  { id: 'bread', when: (b) => b.ring >= 2 && b.folk.length > 9 && !b.count('bakery'), title: 'Bread goes further than porridge', text: 'A windmill and a bakery feed twice as many from the same field' },
  { id: 'tools', when: (b) => b.ring >= 3 && !b.count('smithy'), title: 'Tools make everybody quicker', text: 'Build a mine for ore, and a smithy to make tools from it' },
  { id: 'caravan', when: (b) => b.ring >= 3 && !b.count('post'), title: 'Caravans pass this way now', text: 'A Trading post sells whatever you have most of, a load at a time' },
];
