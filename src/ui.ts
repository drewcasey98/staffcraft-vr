import * as THREE from 'three';
import type { Aim } from './spells';
import { Menu, type MenuActions, type MenuState, type Page } from './menu';
import type { Report } from './tally';
import { TEXT, TITLE } from './glass';

/**
 * Everything the player reads in the world: the menu (see menu.ts), the big
 * banners (wave start, victory...), and the red flash at the edge of vision
 * when hurt. All drawn on canvases, so it works the same in VR and on a screen.
 */
export class UI {
  readonly menu: Menu;
  private banner: THREE.Mesh;
  private bannerCanvas = document.createElement('canvas');
  private bannerTex: THREE.CanvasTexture;
  private bannerLeft = 0;
  private bannerTotal = 1;
  private vignette: THREE.Mesh;
  private lastEye = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor(scene: THREE.Scene, private camera: THREE.Camera, actions: MenuActions) {
    this.menu = new Menu(scene, camera, actions);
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
  }

  get open() { return this.menu.open; }
  /** The button under the pointer (tests press things by name). */
  get hover() { return this.menu.hover; }
  set hover(id: string) { this.menu.hover = id; }
  /** Which column of the controls page to light up. */
  set usingHands(on: boolean) { this.menu.usingHands = on; }

  get board(): THREE.Object3D { return this.banner; }
  setState(state: MenuState) { this.menu.setState(state); }
  /** Opens the menu in front of the player. */
  show(page: Page = 'play') { this.menu.show(page, this.big); }
  /** The battle is over: how it went. */
  results(r: Report) { this.menu.results(r, this.big, this.album); this.banner.visible = false; }
  /** Where the pictures of the battle are. */
  album: ReadonlyMap<string, THREE.WebGLRenderTarget> = new Map();
  hide() { this.menu.hide(); }
  /** Moves the pointer to where the hand is pointing. `beam`: draw the line to it. */
  point(aim: Aim | null, beam = false) { this.menu.point(aim, beam); }
  /** Presses whatever is under the pointer. Returns true if something was pressed. */
  click() { return this.menu.click(); }

  /** Big text in front of the player for a few seconds. */
  say(title: string, sub: string, color: string, seconds: number) {
    const g = this.bannerCanvas.getContext('2d')!;
    g.clearRect(0, 0, 1024, 256);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.font = `400 ${title.length < 3 ? 210 : 118}px ${TITLE}`;
    g.strokeStyle = 'rgba(8,8,14,0.85)'; g.lineWidth = 16;
    g.strokeText(title, 512, sub ? 96 : 128, 1000);
    g.fillStyle = color;
    g.fillText(title, 512, sub ? 96 : 128, 1000);
    if (sub) {
      g.font = `500 42px ${TEXT}`;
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
    this.menu.update(dt);
    if (this.banner.visible) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.visible = false;
      else {
        this.placeBanner(Math.min(1, dt * 2.5));
        const age = this.bannerTotal - this.bannerLeft;
        (this.banner.material as THREE.MeshBasicMaterial).opacity = this.open ? 0 : Math.min(1, age / 0.25, this.bannerLeft / 0.5); // the menu is read first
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
