import * as THREE from 'three';

/**
 * Keeps a giant's eyes honest. In a headset three.js lets the scale of the
 * player's rig into the view matrix, so for somebody 66 times life size (a
 * village on a table) everything a shader measures from the eye comes out 66
 * times too short: words on sprites fill the view, lights blind, relief
 * turns to noise. On a flat screen it takes the scale out again. This does the
 * same for each eye, and stretches the depth range to match, so that the depth
 * the headset is handed is still that of the real room.
 */
export function plainEyes(renderer: THREE.WebGLRenderer) {
  const xr = renderer.xr, update = xr.updateCamera.bind(xr);
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  /** What was last written into each eye: the headset's own number comes back every frame, but this can run twice in one. */
  const wrote = new WeakMap<THREE.Camera, number>();
  xr.updateCamera = (camera: THREE.PerspectiveCamera) => {
    update(camera);
    const all = xr.getCamera(), eyes = all.cameras;
    if (!eyes.length) return;
    for (const eye of eyes) {
      eye.matrixWorld.decompose(at, turn, size);
      if (Math.abs(size.x - 1) < 1e-4) continue;
      eye.matrixWorldInverse.compose(at, turn, ONE).invert();
      const e = eye.projectionMatrix.elements;
      if (e[14] !== wrote.get(eye)) { e[14] *= size.x; wrote.set(eye, e[14]); eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert(); }
    }
    // what is worked out once for both eyes goes by the left one
    all.matrixWorldInverse.copy(eyes[0].matrixWorldInverse);
    for (const c of [all, camera]) { c.projectionMatrix.copy(eyes[0].projectionMatrix); c.projectionMatrixInverse.copy(eyes[0].projectionMatrixInverse); }
  };
}

/**
 * Light is not a thing. Where the real room shows through, a picture's alpha
 * says how much of the room it hides, and three.js counts light that is added
 * as if it hid the room completely: a faint shell of force round the player
 * turned everything behind it black. Whatever is only added now leaves alpha
 * as it was, so it brightens the room as light would.
 */
export function clearLight(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext(), each = gl.blendFuncSeparate.bind(gl), both = gl.blendFunc.bind(gl);
  gl.blendFuncSeparate = (src, dst, srcA, dstA) => (dst === gl.ONE ? each(src, dst, gl.ZERO, gl.ONE) : each(src, dst, srcA, dstA));
  gl.blendFunc = (src, dst) => (dst === gl.ONE ? each(src, dst, gl.ZERO, gl.ONE) : both(src, dst));
}
