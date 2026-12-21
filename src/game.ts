import * as THREE from 'three';
import type { Stage } from './stage';
import type { Enemy, Horde } from './enemies';

export type Mode = 'free' | 'siege' | 'duel' | 'colossus';

export const MODES: { id: Mode; name: string; blurb: string }[] = [
  { id: 'free', name: 'Free Play', blurb: 'The village is yours. Nothing fights back.' },
  { id: 'siege', name: 'Golem Siege', blurb: 'Waves of stone golems. How long can you last?' },
  { id: 'duel', name: 'Rival Duel', blurb: 'Three rounds against another mage.' },
  { id: 'colossus', name: 'Colossus', blurb: 'One enemy. It is taller than the chapel.' },
];

export interface GameHooks {
  /** Big text in front of the player for a few seconds. */
  banner(title: string, sub: string, color: string, seconds: number): void;
  /** Rebuild the village and clear every spell in flight. */
  rebuild(): void;
  /** Put the player at a spot, facing a direction (radians, 0 = north). */
  place(x: number, z: number, yaw: number): void;
  /** The round is over and the player is back in free play: show the menu. */
  finished(): void;
}

const MAX_HP = 100;

/** Rules: health, score, waves, rounds, winning and losing. */
export class Game {
  mode: Mode = 'free';
  hp = MAX_HP;
  score = 0;
  wave = 0;
  round = 0;
  /** 0..1, how hard the screen edge should flash red right now. */
  pain = 0;
  best: Record<string, number> = {};
  private state: 'idle' | 'fight' | 'pause' | 'over' = 'idle';
  private timer = 0;
  private sinceHurt = 99;
  private toSpawn: { kind: 'golem' | 'brute' | 'colossus'; at: number }[] = [];
  private clock = 0;
  private addTimer = 0;
  private boss: Enemy | null = null;

  constructor(private stage: Stage, private horde: Horde, private hooks: GameHooks) {
    try { this.best = JSON.parse(localStorage.getItem('staffcraft.best') ?? '{}'); } catch { this.best = {}; }
    horde.onKill = (e) => this.killed(e);
    horde.announce = (text, color) => hooks.banner(text, '', color, 2.2);
    stage.onHurt = (amount, from) => this.hurt(amount, from);
  }

  get playing() { return this.mode !== 'free'; }

  /** One line for the wrist display. */
  get hud(): string {
    if (this.mode === 'free') return '';
    const hp = `♥ ${Math.max(0, Math.ceil(this.hp))}`;
    if (this.mode === 'siege') return `${hp}   Wave ${this.wave}   ${this.score}`;
    if (this.mode === 'duel') return `${hp}   Round ${this.round} of 3`;
    return `${hp}   ${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`;
  }

  start(mode: Mode) {
    this.horde.clear();
    this.stage.clearTimers();
    this.hooks.rebuild();
    this.mode = mode;
    this.hp = MAX_HP;
    this.score = 0;
    this.wave = 0;
    this.round = 0;
    this.clock = 0;
    this.pain = 0;
    this.toSpawn.length = 0;
    this.boss = null;
    this.state = mode === 'free' ? 'idle' : 'pause';
    this.timer = 2.4;
    const fx = this.stage.fx;
    if (mode === 'free') { this.hooks.place(0, 40, 0); return; }
    fx.sfx.fanfare(true);
    if (mode === 'siege') { this.hooks.place(0, 12, 0); this.hooks.banner('Golem Siege', 'They are coming out of the ground', '#ffb040', 2.6); }
    if (mode === 'duel') { this.hooks.place(0, 14, 0); this.hooks.banner('Rival Duel', 'Best the other mage three times', '#c060ff', 2.6); }
    if (mode === 'colossus') { this.hooks.place(0, 22, 0); this.hooks.banner('Colossus', 'Something is waking beyond the chapel', '#ff5a3a', 2.8); }
  }

  /** Back to free play, keeping whatever is left of the village. */
  private finish() {
    this.horde.clear();
    this.mode = 'free';
    this.state = 'idle';
    this.hp = MAX_HP;
    this.pain = 0;
    this.hooks.finished();
  }

  private record() {
    if (this.score > (this.best[this.mode] ?? 0)) {
      this.best[this.mode] = this.score;
      try { localStorage.setItem('staffcraft.best', JSON.stringify(this.best)); } catch { /* private browsing */ }
      return true;
    }
    return false;
  }

  hurt(amount: number, from: THREE.Vector3) {
    if (!this.playing || this.state === 'over' || amount <= 0) return;
    // a moment of grace after each hit, so a crowd can't land everything at once
    if (this.sinceHurt < 0.45) return;
    this.hp -= amount;
    this.sinceHurt = 0;
    this.pain = Math.min(1, this.pain + 0.35 + amount / 60);
    this.stage.fx.sfx.hurt();
    this.stage.onHaptic(Math.min(1, 0.5 + amount / 40), 180);
    void from;
    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'over';
      this.timer = 4.5;
      this.stage.slowMo(0.3, 1.5);
      this.stage.fx.sfx.fanfare(false);
      const best = this.record();
      const sub = this.mode === 'siege' ? `You reached wave ${this.wave} with ${this.score} points${best ? '. A new best' : ''}` : this.mode === 'duel' ? `The Rival wins round ${this.round}` : 'The Colossus stands';
      this.hooks.banner('Defeated', sub, '#ff5a4a', 4.2);
    }
  }

  private killed(e: Enemy) {
    if (!this.playing || this.state === 'over') return;
    this.score += e.points;
    if (e === this.boss) this.boss = null;
  }

  private spawnPoint(minFromPlayer: number, rMin = 26, rMax = 40): [number, number] {
    const f = this.stage.feet;
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - f.x, z - f.z) > minFromPlayer) return [x, z];
    }
    return [-f.x * 0.8, -f.z * 0.8];
  }

  private nextWave() {
    this.wave++;
    const n = Math.min(9, 2 + this.wave);
    let at = 0;
    for (let i = 0; i < n; i++) { this.toSpawn.push({ kind: 'golem', at }); at += 0.7; }
    if (this.wave % 3 === 0) this.toSpawn.push({ kind: 'brute', at: at + 0.5 });
    if (this.wave % 5 === 0) this.toSpawn.push({ kind: 'colossus', at: at + 2 });
    this.hooks.banner(`Wave ${this.wave}`, this.wave % 5 === 0 ? 'The ground is shaking' : this.wave % 3 === 0 ? 'Something bigger is with them' : '', '#ffb040', 2.2);
    this.stage.fx.sfx.warn();
    this.clock = 0;
  }

  private nextRound() {
    this.round++;
    this.hp = MAX_HP;
    const [x, z] = this.spawnPoint(14, 14, 22);
    this.boss = this.horde.spawn('rival', x, z, 280 + 90 * this.round, 0.85 + this.round * 0.15);
    this.hooks.banner(`Round ${this.round}`, this.round === 3 ? 'The Rival is done holding back' : '', '#c060ff', 2);
    this.stage.fx.sfx.warn();
  }

  update(dt: number, realDt: number) {
    this.pain = Math.max(0, this.pain - realDt * 1.6);
    if (!this.playing) return;
    this.sinceHurt += dt;
    if (this.state !== 'over' && this.sinceHurt > 4 && this.hp < MAX_HP) this.hp = Math.min(MAX_HP, this.hp + 9 * dt);

    if (this.state === 'over') {
      this.timer -= realDt;
      if (this.timer <= 0) this.finish();
      return;
    }
    if (this.state === 'pause') {
      this.timer -= dt;
      if (this.timer > 0) return;
      this.state = 'fight';
      if (this.mode === 'siege') this.nextWave();
      else if (this.mode === 'duel') this.nextRound();
      else {
        this.boss = this.horde.spawn('colossus', 0, -42, 4200);
        this.addTimer = 22;
      }
      return;
    }

    this.clock += dt;
    // enemies queued for this wave appear one after another
    for (let i = this.toSpawn.length - 1; i >= 0; i--) {
      const s = this.toSpawn[i];
      if (s.at > this.clock) continue;
      this.toSpawn.splice(i, 1);
      const [x, z] = s.kind === 'colossus' ? this.spawnPoint(30, 38, 44) : this.spawnPoint(13);
      const e = this.horde.spawn(s.kind, x, z, s.kind === 'colossus' ? 1800 : undefined);
      if (s.kind === 'colossus') this.boss = e;
    }

    if (this.mode === 'siege') {
      if (this.toSpawn.length === 0 && this.horde.alive === 0) {
        this.score += this.wave * 50;
        this.hp = Math.min(MAX_HP, this.hp + 30);
        this.record();
        this.state = 'pause';
        this.timer = 3.2;
        this.hooks.banner(`Wave ${this.wave} cleared`, `${this.score} points`, '#9fe39a', 2.4);
        this.stage.fx.sfx.fanfare(true);
      }
    } else if (this.mode === 'duel') {
      if (!this.boss) {
        // any golems the rival summoned crumble with it
        for (const e of [...this.horde.list]) e.die();
        if (this.round >= 3) this.win('Victory', 'The Rival yields', 3000 + Math.ceil(this.hp) * 10);
        else { this.state = 'pause'; this.timer = 3; this.hooks.banner(`Round ${this.round} is yours`, '', '#9fe39a', 2.4); this.stage.fx.sfx.fanfare(true); }
      }
    } else if (this.mode === 'colossus') {
      if (!this.boss) {
        for (const e of [...this.horde.list]) e.die();
        this.win('The Colossus falls', `In ${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`, Math.max(500, 6000 - Math.floor(this.clock) * 12));
      } else {
        this.addTimer -= dt;
        if (this.addTimer <= 0 && this.horde.alive < 4) {
          this.addTimer = 20;
          for (let i = 0; i < 2; i++) { const [x, z] = this.spawnPoint(12); this.horde.spawn('golem', x, z); }
        }
      }
    }
  }

  private win(title: string, sub: string, bonus: number) {
    this.score += bonus;
    const best = this.record();
    this.state = 'over';
    this.timer = 5.5;
    this.stage.slowMo(0.5, 1);
    this.stage.fx.sfx.fanfare(true);
    this.hooks.banner(title, `${sub}. ${this.score} points${best ? ', a new best' : ''}`, '#ffe07a', 5);
  }
}
