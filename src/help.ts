/** The words of the guide: names, colours, and what they mean. */

/** What your body can do, whatever power is chosen. */
export const MOVES: [string, string, string][] = [
  ['Raise', '#9fe39a', 'With an element chosen, sweep both open hands up from your waist: a wall of it rises in front of you.'],
  ['Shove', '#9fe39a', 'Push both palms at that wall and it flies at whoever is behind it.'],
  ['Stomp', '#9fe39a', 'Jump and land, or throw both hands down hard. In the air it brings you down like a hammer.'],
  ['Dragon', '#c8b8ff', 'Once you have beaten the Storm Dragon: hold your right arm straight up. It flies where you look.'],
  ['Wave Rider', '#8fd8ff', 'A water power. Hold to surf where you point. Point up and the wave freezes into a ramp.'],
  ['Stone Rider', '#e0b070', 'An earth power. Hold to fly on a slab of rock, straight through houses. Let go to park it.'],
  ['Giant', '#ffd98a', 'Hurting enemies fills the gold bar under your health. When it is full, hold both arms up to the sky. For twenty seconds you are a giant made of your element.'],
  ['As a giant', '#ffd98a', 'Your fists and your feet do the work. You take a third of the damage and nothing you walk into stays up.'],
];

/** Shapes made with both hands. Each is a power by itself, whatever else is chosen. */
export const SIGNS: [string, string, string][] = [
  ['Orb', '#9fd0ff', 'Open hands around a ball of air: light gathers in it. Push it away for a starbeam that follows your hands. Controllers: close together, hold both triggers.'],
  ['Orb, torn open', '#9fd0ff', 'Pull your hands apart instead, and it bursts into shooting stars that hunt down whoever is near.'],
  ['Bow', '#ffe0a0', 'Left arm straight out. Pinch (or pull the trigger) beside that hand, draw back, let go. Fully drawn, it goes through three things.'],
  ['Arrows', '#ffe0a0', 'They are made of the element you have chosen: fire burns, ice freezes, stone smashes, wind flies three at a time.'],
  ['Ward', '#8fe4ff', 'Cross your forearms in front of you: a wall of light stops what is thrown. It lasts five seconds, then needs a rest.'],
  ['Ward, burst', '#8fe4ff', 'Throw your arms open and it goes off outward, harder for every blow it took.'],
  ['Thunderclap', '#cfe4ff', 'Swing your hands together from wide apart. Lightning jumps between up to four enemies. With controllers, stop short of touching.'],
  ['Wings', '#cfeee0', 'In the air, spread your open arms wide: you glide where you look. Look down to dive.'],
];

/** What beats what. */
export const FIGHT: [string, string, string][] = [
  ['Perfect counter', '#ffe07a', 'A ring closes on everything coming at you, and on fists about to land. Cut or hit it as the ring turns gold: time slows, they reel, and you do half again the damage for a while.'],
  ['Shockwaves', '#ffe07a', 'They roll along the ground. Fly over them, or break them.'],
  ['Armor', '#ffb070', 'Plates take most of the blow. Keep hitting one to break it, then aim for what it was covering.'],
  ['Limbs', '#ffb070', 'Cut an arm off and it can no longer throw. Tear a wing and the dragon falls.'],
  ['Wet + lightning', '#8fd8ff', 'Electrifies them, and jumps to everything wet nearby.'],
  ['Burning + wind', '#ff9a50', 'Becomes a firestorm.'],
  ['Wet + fire', '#e8e8f4', 'Scalds them in steam. Water also puts the Cinder King out.'],
  ['Frozen + a blow', '#b8ecff', 'Shatters: stone, a blade or a blast.'],
  ['Flight', '#8fdcff', 'In a battle you can fly for about eight seconds. Land anywhere, even on a roof, to get it back.'],
  ['Winded', '#9fe39a', 'After a long string of attacks a boss stops to breathe. That is your moment.'],
];

/** What to do, with bare hands and with controllers. */
export const CONTROLS: [string, string, string][] = [
  ['Walk', 'Pinch and hold your LEFT finger and thumb, aim the arc, let go to glide there.', 'Left stick walks, right stick turns. Or hold the left trigger, aim the arc, let go.'],
  ['Fly', 'Close BOTH fists, knuckles to the ground. Open your hands to hover. In battles, land to rest.', 'Squeeze BOTH grips, pointed at the ground. Let go to hover. In battles, land to rest.'],
  ['Steer', 'The fire pushes you the other way: aim it behind you to go forward, at the sky to come down.', 'The same: you always move away from your own flames.'],
  ['Cast', 'Pinch your RIGHT finger and thumb. Hold to charge, or hold and draw a line for cutting powers.', 'Right trigger. Hold to charge, or hold and draw.'],
  ['Powers', 'Close your LEFT fist alone. A wheel opens: move your fist to a power, open your hand.', 'Hold X: the wheel opens. Move to a power, let go. B steps to the next power.'],
  ['Draw', 'Point your RIGHT finger, fold the others, and draw a shape. See Spells you draw.', 'Hold B and draw a shape with the staff. See Spells you draw.'],
  ['Fire', 'Close your RIGHT fist. LEFT fist: punch it forward, or close it with your arm straight.', 'Squeeze a grip: that hand pours fire.'],
  ['Defend', 'Cut, hit, turn or catch what they throw. Do it as the closing ring turns gold and they reel.', 'The same. A perfect counter slows time and adds half again to your damage.'],
  ['Menu', 'Bottom slot of the power wheel.', 'Y, or the bottom slot of the wheel.'],
];
