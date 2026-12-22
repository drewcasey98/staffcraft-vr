import * as THREE from 'three';
import type { Aim } from './spells';
import { MODES, DIFFICULTY, type Mode } from './game';

/**
 * Everything the player reads in the world: the menu that floats in front of
 * you, the big banners (wave start, victory...), and the red flash at the edge
 * of vision when hurt. All drawn on canvases, so it works the same in VR and
 * on a screen.
 */
export type MenuChoice = Mode | 'elements';
export interface MenuActions {
  start(choice: MenuChoice): void;
  rebuild(): void;
  toggleTurn(): boolean; // returns true when snap turning is now on
  /** Step a battle mode's difficulty to the next level. */
  difficulty(mode: Mode): void;
  /** Step what a row is about (which boss, which rival, which mission) to the next one. */
  pick(row: MenuChoice): void;
  /** Call the dragon (or hear why it does not come). */
  dragon(): void;
  /** Pay for the next level of something in town. */
  build(id: string): boolean;
  /** Change the weather. */
  sky(): void;
  /** Go somewhere else. */
  map(): void;
  /** Switch the powers used in battles between spells and elements. */
  powers(): void;
  /** Music on, soft or off. */
  music(): void;
  close(): void;
}
/** What the menu shows that the game decides. */
export interface MenuState { best: Record<string, number>; difficulty: Record<string, number>; powers: string; room: boolean; picks: Partial<Record<MenuChoice, Pick>>; works: { coins: number; rows: { id: string; name: string; color: string; level: number; max: number; note: string; cost: number }[] }; fighting: boolean; map: { name: string; note: string; color: string }; sky: { name: string; note: string; color: string }; music: string }
/** A row that has something to choose: what is chosen, a line about it, and the best score against it. */
export interface Pick { chip: string; note: string; color: string; best?: number }

interface Button { id: string; x: number; y: number; w: number; h: number; title: string; sub: string; color: string }

const W = 1024, H = 1040;
const PANEL_W = 1.7, PANEL_H = PANEL_W * (H / W);
const COLORS: Partial<Record<MenuChoice, string>> = { story: '#ffd98a', free: '#9fe39a', siege: '#ffb040', defend: '#7ae0c0', duel: '#c060ff', colossus: '#ff5a3a', trial: '#8fe0ff' };
const ROWS: { id: MenuChoice; name: string; blurb: string; color: string }[] = MODES.map((m) => ({ ...m, color: COLORS[m.id] ?? '#bfe8ff' }));
ROWS.splice(2, 0, { id: 'elements', name: 'The Elements', blurb: 'Bend fire, water, earth and air. Free play.', color: '#5fd0ff' });
/** Cards on the menu that always have something to choose. */
const PICKS: MenuChoice[] = ['story', 'defend', 'duel', 'colossus', 'trial'];

/** What your body can do, whatever power is chosen. */
const MOVES: [string, string, string][] = [
  ['Raise', '#9fe39a', 'With an element chosen, sweep both open hands up from your waist: a wall of it rises in front of you.'],
  ['Shove', '#9fe39a', 'Push both palms at that wall and it flies at whoever is behind it.'],
  ['Stomp', '#9fe39a', 'Jump and land, or throw both hands down hard. In the air it brings you down like a hammer.'],
  ['Dragon', '#c8b8ff', 'Once you have beaten the Storm Dragon: hold your right arm straight up. It flies where you look.'],
  ['Wave Rider', '#8fd8ff', 'A water power. Hold to surf where you point. Point up and the wave freezes into a ramp.'],
  ['Stone Rider', '#e0b070', 'An earth power. Hold to fly on a slab of rock, straight through houses. Let go to park it.'],
  ['Giant', '#ffd98a', 'Hurting enemies fills the gold bar under your health. When it is full, hold both arms up to the sky. For twenty seconds you are a giant made of your element.'],
  ['As a giant', '#ffd98a', 'Your fists and your feet do the work. You take a third of the damage and nothing you walk into stays up.'],
];

/** What beats what. */
const FIGHT: [string, string, string][] = [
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

export class UI {
  open = false;
  private panel: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private cursor: THREE.Mesh;
  private buttons: Button[] = [];
  private hover = '';
  private snap = false;
  private page: 'main' | 'help' | 'moves' | 'fight' | 'works' = 'main';
  /** Which column of the controls page to light up. */
  usingHands = false;
  private state: MenuState = { best: {}, difficulty: {}, powers: 'Spells', room: false, picks: {}, works: { coins: 0, rows: [] }, fighting: false, map: { name: 'Emberfall', note: '', color: '#ffd98a' }, sky: { name: 'Clear day', note: '', color: '#8fd0ff' }, music: 'on' };
  private banner: THREE.Mesh;
  private bannerCanvas = document.createElement('canvas');
  private bannerTex: THREE.CanvasTexture;
  private bannerLeft = 0;
  private bannerTotal = 1;
  private vignette: THREE.Mesh;
  private lastEye = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private inv = new THREE.Matrix4();

  constructor(scene: THREE.Scene, private camera: THREE.Camera, private actions: MenuActions) {
    this.canvas.width = W; this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.panel.renderOrder = 50;
    this.panel.visible = false;
    scene.add(this.panel);
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.cursor.renderOrder = 51;
    this.cursor.visible = false;
    this.panel.add(this.cursor);

    this.bannerCanvas.width = 1024; this.bannerCanvas.height = 256;
    this.bannerTex = new THREE.CanvasTexture(this.bannerCanvas);
    this.bannerTex.colorSpace = THREE.SRGBColorSpace;
    this.banner = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshBasicMaterial({ map: this.bannerTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.banner.renderOrder = 45;
    this.banner.visible = false;
    scene.add(this.banner);

    // the hurt flash rides on the camera so it stays at the edge of vision
    this.vignette = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: vignetteTexture(), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.vignette.position.z = -0.35;
    this.vignette.renderOrder = 60;
    this.vignette.visible = false;
    camera.add(this.vignette);

    this.layout();
    this.paint();
  }

  /** The game tells the menu what to show: best scores, difficulty levels, which powers, and whether this is the real-room mode. */
  setState(state: MenuState) {
    const relayout = state.room !== this.state.room;
    this.state = state;
    if (relayout) this.layout();
    if (this.open || relayout) this.paint();
  }

  private layout() {
    this.buttons = [];
    const b = (id: string, x: number, y: number, w: number, h: number, title: string, sub = '', color = '#bfe8ff') => this.buttons.push({ id, x, y, w, h, title, sub, color });
    if (this.page === 'works') {
      this.state.works.rows.forEach((w, i) => b(`build:${w.id}`, 50, 206 + i * 116, 924, 106, w.name, w.note, w.color));
      b('back', 50, 920, 924, 84, this.state.fighting ? 'Ready for the next wave' : 'Back', '', '#ffffff');
      return;
    }
    if (this.page !== 'main') {
      const tabs = ([['help', 'Controls', '#ffe07a'], ['moves', 'Body moves', '#9fe39a'], ['fight', 'Fighting', '#ffb070']] as const).filter(([id]) => id !== this.page);
      tabs.forEach(([id, title, color], i) => b(id, 90 + i * 290, 936, 270, 72, title, '', color));
      b('back', 670, 936, 264, 72, 'Back', '', '#ffffff');
      return;
    }
    if (this.state.room) {
      // in mixed reality the only place to play is the room you are standing in
      b('haunt', 62, 578, 900, 96, 'Golems in the House', 'They dig up through your floor and hide behind your furniture.', '#7affd0');
      b('diff:haunt', 62 + 900 - 196, 587, 180, 38, '');
      b('table', 62, 690, 900, 96, 'Tabletop', 'The village, alive and tiny, on your real table. Defend it with your hands.', '#ffd98a');
      b('diff:table', 62 + 900 - 196, 699, 180, 38, '');
      b('rebuild', 62, 470, 172, 84, 'Restore my room');
      b('powers', 244, 470, 172, 84, '');
      b('music', 426, 470, 172, 84, '');
      b('help', 608, 470, 172, 84, 'How to play', '', '#ffe07a');
      b('close', 790, 470, 172, 84, 'Close', '', '#ffffff');
      return;
    }
    // cards two abreast: the story and the map it all happens on come first, the weather last
    const cards = [ROWS[0], null, ...ROWS.slice(1), null], pitch = 644 / Math.ceil(cards.length / 2), w = 444, h = pitch - 12;
    cards.forEach((m, i) => {
      const x = 62 + (i % 2) * 456, y = 184 + Math.floor(i / 2) * pitch;
      if (!m) { b(i === 1 ? 'map' : 'sky', x, y, w, h, '', '-', '#bfe8ff'); return; }
      b(m.id, x, y, w, h, m.name, m.blurb, m.color);
      // battle modes carry their own difficulty switch at the right-hand end
      if (m.id in this.state.difficulty) b(`diff:${m.id}`, x + w - 156, y + 9, 144, 38, '');
      if (PICKS.includes(m.id)) b(`pick:${m.id}`, x + 14, y + 48, i ? 250 : 416, 38, '');
    });
    const small: [string, string, string][] = [['help', 'How to play', '#ffe07a'], ['powers', '', '#bfe8ff'], ['dragon', 'Dragon', '#c8b8ff'], ['rebuild', 'Rebuild', '#bfe8ff'], ['turn', '', '#bfe8ff'], ['music', '', '#bfe8ff'], ['close', 'Close', '#ffffff']];
    small.forEach(([id, title, color], i) => b(id, 62 + i * 129.5, 840, 123, 84, title, '', color));
  }

  private paint() {
    const g = this.canvas.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(12,14,24,0.93)';
    g.beginPath(); g.roundRect(6, 6, W - 12, H - 12, 44); g.fill();
    g.strokeStyle = '#d8a640'; g.lineWidth = 5; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const grad = g.createLinearGradient(0, 40, 0, 130);
    grad.addColorStop(0, '#fff3c4'); grad.addColorStop(1, '#e09a2a');
    g.fillStyle = grad;
    g.font = 'bold 92px Georgia, serif';
    g.fillText('STAFFCRAFT', W / 2, 90);
    g.fillStyle = '#b8bccc';
    g.font = 'italic 28px Georgia, serif';
    g.fillText(this.page === 'help' ? 'How to play' : this.page === 'moves' ? 'Use your whole body' : this.page === 'fight' ? 'How to win' : this.page === 'works' ? 'What the town can build' : this.state.room ? 'Your own room' : this.state.map.name, W / 2, 152);
    if (this.page === 'help') this.paintHelp(g);
    if (this.page === 'works') this.paintWorks(g);
    if (this.page === 'moves') this.paintRows(g, MOVES, 58);
    if (this.page === 'fight') this.paintRows(g, FIGHT, 43);
    if (this.page !== 'main') this.paintKeys(g);
    else if (this.state.room) {
      g.fillStyle = '#e4e6f0';
      g.font = '30px system-ui, sans-serif';
      const lines = [
        'Everything the headset knows about your room can be broken:',
        'walls, ceiling, tables, sofas. Cut it, blast it, pull it apart.',
        'The real things are still there. Where you have destroyed one,',
        'a red grid appears as you get close, so you do not walk into it.',
      ];
      lines.forEach((t, i) => g.fillText(t, W / 2, 232 + i * 46));
      g.fillStyle = '#8a90a4';
      g.font = '24px system-ui, sans-serif';
      g.fillText('To play the village and the battles, leave and choose Enter VR instead.', W / 2, 830);
    }
    for (const b of this.page === 'main' ? this.buttons : []) {
      const on = b.id === this.hover;
      if (b.id.startsWith('diff:')) {
        const lvl = DIFFICULTY[this.state.difficulty[b.id.slice(5)] ?? 1];
        g.fillStyle = on ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.35)';
        g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 14); g.fill();
        g.strokeStyle = lvl.color; g.lineWidth = on ? 4 : 2; g.stroke();
        g.fillStyle = lvl.color; g.font = 'bold 25px system-ui, sans-serif';
        g.fillText(`${lvl.name}  ›`, b.x + b.w / 2, b.y + b.h / 2 + 1);
        continue;
      }
      const pick = this.state.picks[(b.id.startsWith('pick:') ? b.id.slice(5) : b.id) as MenuChoice];
      if (b.id.startsWith('pick:')) {
        if (!pick) continue;
        g.fillStyle = on ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.35)';
        g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 14); g.fill();
        g.strokeStyle = pick.color; g.lineWidth = on ? 4 : 2; g.stroke();
        g.fillStyle = pick.color; g.font = 'bold 25px system-ui, sans-serif';
        g.fillText(`${pick.chip}  ›`, b.x + b.w / 2, b.y + b.h / 2 + 1, b.w - 20);
        continue;
      }
      g.fillStyle = on ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 20); g.fill();
      g.strokeStyle = b.color; g.lineWidth = on ? 6 : 2.5; g.stroke();
      const title = b.id === 'turn' ? `Turning: ${this.snap ? 'snap' : 'smooth'}` : b.id === 'powers' ? `Powers: ${this.state.powers}` : b.id === 'music' ? `Music: ${this.state.music}` : b.title;
      const sky = b.id === 'map' ? this.state.map : this.state.sky, place = b.id === 'sky' || b.id === 'map', sub = place ? sky.note : pick?.note ?? b.sub;
      if (sub) {
        const wide = b.w > 500;
        g.textAlign = 'left';
        g.fillStyle = place ? sky.color : b.color; g.font = `bold ${wide ? 38 : 31}px system-ui, sans-serif`;
        g.fillText(place ? `${b.id === 'sky' ? 'Weather' : 'Map'}: ${sky.name}  ›` : title, b.x + 18, b.y + 29, place ? b.w - 36 : wide ? 180 : 270);
        g.fillStyle = '#d0d4e0'; g.font = `${wide ? 24 : 20}px system-ui, sans-serif`;
        const best = pick ? pick.best : this.state.best[b.id === 'defend' ? 'town' : b.id];
        if (wide || pick) g.fillText(sub, b.x + 18, b.y + b.h - (wide ? 24 : 15), b.w - 36);
        else {
          // two lines beside the best score
          const words = sub.split(' '), room = b.w - (best ? 170 : 36);
          let line = '', y = b.y + 63;
          for (const word of words) { if (g.measureText(line + word).width > room && line) { g.fillText(line, b.x + 18, y); line = ''; y += 24; } line += word + ' '; }
          g.fillText(line, b.x + 18, y);
        }
        if (best) { g.textAlign = 'right'; g.fillStyle = '#ffe07a'; g.font = 'bold 22px system-ui, sans-serif'; g.fillText(`Best ${best}`, b.x + b.w - 14, b.y + 68); }
        g.textAlign = 'center';
      } else {
        g.fillStyle = b.color; g.font = `bold ${b.w < 250 ? 26 : 30}px system-ui, sans-serif`;
        g.fillText(title, b.x + b.w / 2, b.y + b.h / 2 + 1, b.w - 16);
      }
    }
    if (this.page !== 'main') { this.tex.needsUpdate = true; return; }
    g.fillStyle = '#8a90a4';
    g.font = '22px system-ui, sans-serif';
    g.fillText(this.state.room
      ? 'Point and pinch (or pull the trigger) to choose.'
      : 'Point and pinch (or pull the trigger) to choose. Your own room: Enter Mixed Reality on the start page.', W / 2, 946, W - 60);
    g.fillStyle = '#ffe07a';
    g.font = 'bold 25px system-ui, sans-serif';
    g.fillText('Power wheel: make a left fist (or hold X on the controller),', W / 2, 980);
    g.fillText('move to a power and let go. The bottom slot opens this menu.', W / 2, 1011);
    this.tex.needsUpdate = true;
  }

  /** The controls, side by side for bare hands and for controllers. */
  private paintHelp(g: CanvasRenderingContext2D) {
    const rows: [string, string, string][] = [
      ['Walk', 'Pinch and hold your LEFT finger and thumb, aim the arc, let go to glide there.', 'Left stick walks, right stick turns. Or hold the left trigger, aim the arc, let go.'],
      ['Fly', 'Close BOTH fists, knuckles to the ground. Open your hands to hover. In battles, land to rest.', 'Squeeze BOTH grips, pointed at the ground. Let go to hover. In battles, land to rest.'],
      ['Steer', 'The fire pushes you the other way: aim it behind you to go forward, at the sky to come down.', 'The same: you always move away from your own flames.'],
      ['Cast', 'Pinch your RIGHT finger and thumb. Hold to charge, or hold and draw a line for cutting powers.', 'Right trigger. Hold to charge, or hold and draw.'],
      ['Powers', 'Close your LEFT fist alone. A wheel opens: move your fist to a power, open your hand.', 'Hold X: the wheel opens. Move to a power, let go. B steps to the next power.'],
      ['Fire', 'Close your RIGHT fist. LEFT fist: punch it forward, or close it with your arm straight.', 'Squeeze a grip: that hand pours fire.'],
      ['Defend', 'Cut, hit, turn or catch what they throw. Do it as the closing ring turns gold and they reel.', 'The same. A perfect counter slows time and adds half again to your damage.'],
      ['Menu', 'Bottom slot of the power wheel.', 'Y, or the bottom slot of the wheel.'],
    ];
    const x0 = 44, cx = [x0 + 150, x0 + 150 + 396], cw = 384, top = 196;
    g.textBaseline = 'middle';
    const heads = ['BARE HANDS', 'CONTROLLERS'];
    heads.forEach((h, i) => {
      const mine = (i === 0) === this.usingHands;
      g.fillStyle = mine ? 'rgba(255,224,122,0.16)' : 'rgba(255,255,255,0.04)';
      g.beginPath(); g.roundRect(cx[i] - 8, top - 22, cw + 12, 630, 18); g.fill();
      if (mine) { g.strokeStyle = '#ffe07a'; g.lineWidth = 3; g.stroke(); }
      g.textAlign = 'center';
      g.fillStyle = mine ? '#ffe07a' : '#9aa0b4'; g.font = 'bold 28px system-ui, sans-serif';
      g.fillText(h + (mine ? '  (you, now)' : ''), cx[i] + cw / 2, top + 6);
    });
    const wrap = (text: string, x: number, y: number, w: number) => {
      const words = text.split(' ');
      let line = '', yy = y;
      for (const word of words) {
        if (g.measureText(line + word).width > w && line) { g.fillText(line.trim(), x, yy); line = ''; yy += 23; }
        line += word + ' ';
      }
      g.fillText(line.trim(), x, yy);
    };
    rows.forEach((r, i) => {
      const y = top + 50 + i * 73;
      g.textAlign = 'left';
      g.fillStyle = '#ffe07a'; g.font = 'bold 30px Georgia, serif';
      g.fillText(r[0], x0, y + 12);
      g.fillStyle = '#e8eaf2'; g.font = '20px system-ui, sans-serif';
      wrap(r[1], cx[0] + 4, y, cw - 8);
      wrap(r[2], cx[1] + 4, y, cw - 8);
    });
  }

  /** A page of names and what they mean, with `gap` between one and the next. */
  private paintRows(g: CanvasRenderingContext2D, rows: [string, string, string][], gap: number) {
    let y = 206;
    for (const [name, color, text] of rows) {
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = color; g.font = 'bold 28px Georgia, serif';
      g.fillText(name, 60, y + 4);
      g.fillStyle = '#e8eaf2'; g.font = '23px system-ui, sans-serif';
      let line = '';
      for (const word of text.split(' ')) {
        if (g.measureText(line + word).width > 640) { g.fillText(line, 316, y + 4); line = ''; y += 29; }
        line += word + ' ';
      }
      g.fillText(line, 316, y + 4);
      y += gap;
    }
  }

  /** Everything that can be built, how far along it is, and what the next step costs. */
  private paintWorks(g: CanvasRenderingContext2D) {
    const { coins, rows } = this.state.works;
    g.textAlign = 'right'; g.fillStyle = '#ffe07a'; g.font = 'bold 30px system-ui, sans-serif';
    g.fillText(`${coins} points`, 962, 152);
    for (const b of this.buttons) {
      const w = rows.find((o) => b.id === `build:${o.id}`);
      if (!w) continue;
      const on = b.id === this.hover, can = w.level < w.max && w.cost <= coins;
      g.fillStyle = on && can ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 20); g.fill();
      g.strokeStyle = can ? w.color : 'rgba(255,255,255,0.18)'; g.lineWidth = on && can ? 6 : 2.5; g.stroke();
      g.textAlign = 'left';
      g.fillStyle = w.color; g.font = 'bold 34px system-ui, sans-serif';
      g.fillText(w.name, b.x + 22, b.y + 34);
      for (let i = 0; i < w.max; i++) { g.beginPath(); g.arc(b.x + 330 + i * 34, b.y + 34, 11, 0, 7); g.fillStyle = i < w.level ? w.color : 'rgba(255,255,255,0.12)'; g.fill(); }
      g.fillStyle = '#d8dce8'; g.font = '25px system-ui, sans-serif';
      g.fillText(w.note, b.x + 22, b.y + 76, b.w - 230);
      g.textAlign = 'right';
      g.fillStyle = w.level >= w.max ? '#9fe39a' : can ? '#ffe07a' : '#7c8296'; g.font = 'bold 32px system-ui, sans-serif';
      g.fillText(w.level >= w.max ? 'Built' : can ? `Build  ${w.cost}` : `${w.cost}`, b.x + b.w - 22, b.y + b.h / 2);
    }
  }

  private paintKeys(g: CanvasRenderingContext2D) {
    g.textAlign = 'center';
    for (const b of this.buttons) {
      if (b.id.startsWith('build:')) continue;
      const on = b.id === this.hover;
      g.fillStyle = on ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 20); g.fill();
      g.strokeStyle = b.color; g.lineWidth = on ? 6 : 2.5; g.stroke();
      g.fillStyle = b.color; g.font = 'bold 30px system-ui, sans-serif';
      g.fillText(b.title, b.x + b.w / 2, b.y + b.h / 2 + 1);
    }
  }

  /** Opens the menu in front of the player (on the controls page when `help`). */
  show(page: boolean | 'works' = false) {
    this.open = true;
    this.hover = '';
    this.page = page === true ? 'help' : page || 'main';
    this.layout();
    this.paint();
    this.camera.getWorldPosition(this.tmp);
    this.camera.getWorldDirection(this.fwd).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    this.panel.position.copy(this.tmp).addScaledVector(this.fwd, 2.1 * this.big);
    this.panel.scale.setScalar(this.big);
    this.panel.position.y = this.tmp.y - 0.05 * this.big;
    this.panel.lookAt(this.tmp.x, this.panel.position.y, this.tmp.z);
    this.panel.visible = true;
  }

  hide() { this.open = false; this.panel.visible = false; this.cursor.visible = false; }

  /** Moves the menu cursor to where the hand is pointing. */
  point(aim: Aim | null) {
    if (!this.open) return;
    let id = '';
    this.cursor.visible = false;
    if (aim) {
      this.panel.updateMatrixWorld(true);
      this.inv.copy(this.panel.matrixWorld).invert();
      const o = this.tmp.copy(aim.origin).applyMatrix4(this.inv);
      const d = this.fwd.copy(aim.dir).transformDirection(this.inv);
      if (Math.abs(d.z) > 1e-4) {
        const t = -o.z / d.z;
        if (t > 0) {
          const x = o.x + d.x * t, y = o.y + d.y * t;
          if (Math.abs(x) < PANEL_W / 2 && Math.abs(y) < PANEL_H / 2) {
            this.cursor.visible = true;
            this.cursor.position.set(x, y, 0.002);
            const px = (x / PANEL_W + 0.5) * W, py = (0.5 - y / PANEL_H) * H;
            // later buttons sit on top of earlier ones (the difficulty switch inside a mode's row)
            for (const b of this.buttons) if (px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h) id = b.id;
          }
        }
      }
    }
    if (id !== this.hover) { this.hover = id; this.paint(); }
  }

  /** Presses whatever the cursor is on. Returns true if something was pressed. */
  click(): boolean {
    if (!this.open || !this.hover) return false;
    const id = this.hover;
    if (id.startsWith('build:')) return this.actions.build(id.slice(6));
    if (id === 'back' && this.page === 'works' && this.state.fighting) { this.hide(); return true; }
    if (id === 'pick:defend') { this.page = 'works'; this.hover = ''; this.layout(); this.paint(); return true; }
    if (id === 'help' || id === 'back' || id === 'moves' || id === 'fight') { this.page = id === 'back' ? 'main' : id; this.hover = ''; this.layout(); this.paint(); }
    else if (id === 'rebuild') this.actions.rebuild();
    else if (id === 'turn') { this.snap = this.actions.toggleTurn(); this.paint(); }
    else if (id === 'powers') this.actions.powers();
    else if (id === 'sky') this.actions.sky();
    else if (id === 'map') this.actions.map();
    else if (id === 'dragon') this.actions.dragon();
    else if (id.startsWith('pick:')) this.actions.pick(id.slice(5) as MenuChoice);
    else if (id === 'music') this.actions.music();
    else if (id.startsWith('diff:')) this.actions.difficulty(id.slice(5) as Mode);
    else if (id === 'close') this.actions.close();
    else this.actions.start(id as MenuChoice);
    return true;
  }

  /** Big text in front of the player for a few seconds. */
  say(title: string, sub: string, color: string, seconds: number) {
    const g = this.bannerCanvas.getContext('2d')!;
    g.clearRect(0, 0, 1024, 256);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.font = `bold ${title.length < 3 ? 210 : 118}px Georgia, serif`;
    g.strokeStyle = 'rgba(8,8,14,0.85)'; g.lineWidth = 16;
    g.strokeText(title, 512, sub ? 96 : 128, 1000);
    g.fillStyle = color;
    g.fillText(title, 512, sub ? 96 : 128, 1000);
    if (sub) {
      g.font = '42px system-ui, sans-serif';
      g.lineWidth = 9;
      // a longer line, such as what somebody says, goes on two
      const lines = [''];
      for (const word of sub.split(' ')) { if (lines.length < 2 && g.measureText(lines[lines.length - 1] + word).width > 940) lines.push(''); lines[lines.length - 1] += word + ' '; }
      lines.forEach((line, i) => {
        const y = lines.length > 1 ? 178 + i * 50 : 200;
        g.strokeText(line.trim(), 512, y, 1000);
        g.fillStyle = '#f0f0f6';
        g.fillText(line.trim(), 512, y, 1000);
      });
    }
    this.bannerTex.needsUpdate = true;
    this.bannerLeft = this.bannerTotal = seconds;
    this.banner.visible = true;
    this.placeBanner(1);
  }

  /** How big the player is: things in front of a giant have to be giant too. */
  private get big() { return this.camera.getWorldScale(new THREE.Vector3()).x; }

  private placeBanner(k: number) {
    this.camera.getWorldPosition(this.tmp);
    // it travels with you, so that nobody on a dragon flies through the words
    if (k < 1) this.banner.position.add(this.tmp).sub(this.lastEye);
    this.lastEye.copy(this.tmp);
    this.camera.getWorldDirection(this.fwd).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    const want = this.tmp.clone().addScaledVector(this.fwd, 5.5 * this.big);
    want.y = this.tmp.y + 0.9 * this.big;
    this.banner.position.lerp(want, k);
    this.banner.lookAt(this.tmp.x, this.banner.position.y - 0.6 * this.big, this.tmp.z);
  }

  /** `pain` 0..1 flashes the edge of vision red; `low` pulses it when health is nearly gone. */
  update(dt: number, pain: number, low: boolean, time: number) {
    if (this.banner.visible) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.visible = false;
      else {
        this.placeBanner(Math.min(1, dt * 2.5));
        const age = this.bannerTotal - this.bannerLeft;
        (this.banner.material as THREE.MeshBasicMaterial).opacity = Math.min(1, age / 0.25, this.bannerLeft / 0.5);
        this.banner.scale.setScalar(this.big * (1 + 0.25 * Math.max(0, 1 - age / 0.2)));
      }
    }
    const v = Math.max(pain, low ? 0.35 + 0.2 * Math.sin(time * 6) : 0);
    this.vignette.visible = v > 0.01;
    (this.vignette.material as THREE.MeshBasicMaterial).opacity = Math.min(1, v);
  }
}

function vignetteTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,20,10,0)');
  grad.addColorStop(0.55, 'rgba(255,20,10,0.12)');
  grad.addColorStop(1, 'rgba(200,0,0,0.85)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
