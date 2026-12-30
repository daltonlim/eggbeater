// Dual-view 60fps Biomechanical Eggbeater Simulator
// Left Canvas: Interactive 3D Rotatable Model (default) OR 2D Front Schematic
// Right Canvas: Top-Down Bird's-Eye Orbital Map (Swimmer's view: Right CCW / Left CW) + Live Lift Waveform

const TWO_PI = Math.PI * 2;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const CAMERA_PRESETS = {
  threeQuarter: { yaw: -32 * DEG2RAD, pitch: 15 * DEG2RAD, dist: 560 },
  front: { yaw: 0, pitch: 6 * DEG2RAD, dist: 540 },
  side: { yaw: -88 * DEG2RAD, pitch: 8 * DEG2RAD, dist: 540 },
  top: { yaw: 180 * DEG2RAD, pitch: 76 * DEG2RAD, dist: 590 },
  underwater: { yaw: -26 * DEG2RAD, pitch: -28 * DEG2RAD, dist: 530 }
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function shadeHex(hex, factor) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = clamp(Math.round(((num >> 16) & 255) * factor), 0, 255);
  const g = clamp(Math.round(((num >> 8) & 255) * factor), 0, 255);
  const b = clamp(Math.round((num & 255) * factor), 0, 255);
  return `rgb(${r}, ${g}, ${b})`;
}

export class EggbeaterAnimator {
  constructor(opts) {
    this.frontCanvas = opts.frontCanvas;
    this.topCanvas = opts.topCanvas;
    this.frontCtx = this.frontCanvas.getContext('2d');
    this.topCtx = this.topCanvas.getContext('2d');

    this.onTelemetry = opts.onTelemetry || (() => {});
    this.onPhaseChange = opts.onPhaseChange || (() => {});
    this.onCameraChange = opts.onCameraChange || (() => {});

    this.playing = true;
    this.speed = 0.75; // cycles per second baseline
    this.phase = 0; // radians [0, 2*PI) for Right leg
    this.mode = 'eggbeater'; // 'eggbeater' | 'breaststroke' | 'right-only' | 'left-only'
    this.form = 'ideal'; // 'ideal' | 'low-knees' | 'pointed-feet' | 'feet-together'
    this.scull = true;
    this.viewMode = '3d'; // '3d' | '2d'

    // 3D Orbit Camera State (smoothly damped toward target)
    this.cam = {
      yaw: CAMERA_PRESETS.threeQuarter.yaw,
      pitch: CAMERA_PRESETS.threeQuarter.pitch,
      dist: CAMERA_PRESETS.threeQuarter.dist,
      targetYaw: CAMERA_PRESETS.threeQuarter.yaw,
      targetPitch: CAMERA_PRESETS.threeQuarter.pitch,
      targetDist: CAMERA_PRESETS.threeQuarter.dist,
      fov: 560,
      targetY: -12
    };
    this.autoOrbit = false;
    this.isDragging = false;
    this.lastPointer = { x: 0, y: 0 };

    this.rightTrail2D = [];
    this.leftTrail2D = [];
    this.rightTrail3D = [];
    this.leftTrail3D = [];
    this.liftHistory = [];
    this.maxHistory = 140;

    this.lastTs = null;
    this.rafId = null;

    this.bindPointerControls();
    this.seedLiftHistory();
    this.start();
  }

  bindPointerControls() {
    const el = this.frontCanvas;

    el.addEventListener('pointerdown', (e) => {
      if (this.viewMode !== '3d') return;
      this.isDragging = true;
      this.autoOrbit = false;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      el.classList.add('dragging');
      if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
      this.onCameraChange({ autoOrbit: false, preset: null });
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.isDragging || this.viewMode !== '3d') return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };

      this.cam.targetYaw -= dx * 0.0095;
      this.cam.targetPitch = clamp(this.cam.targetPitch + dy * 0.008, -76 * DEG2RAD, 82 * DEG2RAD);
    });

    const endDrag = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      el.classList.remove('dragging');
      if (el.releasePointerCapture && el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    };

    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    // Double-click resets to 3/4 view in 3D mode
    el.addEventListener('dblclick', () => {
      if (this.viewMode === '3d') {
        this.setCameraPreset('threeQuarter');
      }
    });
  }

  setViewMode(viewMode) {
    this.viewMode = viewMode === '2d' ? '2d' : '3d';
    this.frontCanvas.classList.toggle('is-3d', this.viewMode === '3d');
    this.clearTrails();
    this.render();
  }

  setCameraPreset(name) {
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.threeQuarter;
    this.autoOrbit = false;
    this.cam.targetYaw = p.yaw;
    this.cam.targetPitch = p.pitch;
    this.cam.targetDist = p.dist;
    this.onCameraChange({ autoOrbit: false, preset: name });
  }

  setAutoOrbit(enabled) {
    this.autoOrbit = Boolean(enabled);
    this.onCameraChange({ autoOrbit: this.autoOrbit, preset: null });
  }

  zoom(delta) {
    this.cam.targetDist = clamp(this.cam.targetDist + delta, 360, 820);
  }

  clearTrails() {
    this.rightTrail2D = [];
    this.leftTrail2D = [];
    this.rightTrail3D = [];
    this.leftTrail3D = [];
  }

  seedLiftHistory() {
    this.liftHistory = [];
    for (let i = 0; i < this.maxHistory; i++) {
      const p = (this.phase - (this.maxHistory - 1 - i) * 0.055 + TWO_PI * 10) % TWO_PI;
      this.liftHistory.push(this.computeForces(p));
    }
  }

  setMode(mode) {
    this.mode = mode;
    this.clearTrails();
    this.seedLiftHistory();
    this.render();
  }

  setForm(form) {
    this.form = form;
    this.clearTrails();
    this.seedLiftHistory();
    this.render();
  }

  setScull(enabled) {
    this.scull = enabled;
    this.render();
  }

  setSpeed(speed) {
    this.speed = speed;
  }

  setPlaying(playing) {
    this.playing = playing;
    if (playing) this.lastTs = performance.now();
  }

  setPhaseDegrees(deg) {
    this.phase = (((deg % 360) + 360) % 360) * DEG2RAD;
    this.clearTrails();
    this.seedLiftHistory();
    this.render();
  }

  stepDegrees(deltaDeg) {
    const curDeg = this.phase * RAD2DEG;
    this.setPhaseDegrees(curDeg + deltaDeg);
    this.onPhaseChange(Math.round(this.phase * RAD2DEG));
  }

  getLegAngles(rightPhase) {
    const r = ((rightPhase % TWO_PI) + TWO_PI) % TWO_PI;
    let l = r;
    if (this.mode === 'eggbeater') {
      l = (r + Math.PI) % TWO_PI;
    } else if (this.mode === 'breaststroke') {
      l = r;
    } else if (this.mode === 'right-only') {
      l = null;
    } else if (this.mode === 'left-only') {
      return { r: null, l: r };
    }
    return { r, l };
  }

  // Broad overlapping power sweep from ~55 deg (OUTSIDE catch) through ~295 deg (INSIDE finish)
  // so 180-deg alternating legs maintain steady, continuous combined lift above buoyancy threshold
  singleLegLift(theta) {
    if (theta === null) return 0;
    const deg = theta * RAD2DEG;
    const center = 175;
    let diff = Math.abs(deg - center);
    if (diff > 180) diff = 360 - diff;
    const raw = diff < 138 ? Math.pow(Math.cos((diff / 138) * (Math.PI / 2)), 1.05) * 0.74 : 0;

    let efficiency = 1.0;
    if (this.form === 'low-knees') efficiency = 0.54;
    if (this.form === 'pointed-feet') efficiency = 0.36;
    if (this.form === 'feet-together') efficiency = 0.62;

    return raw * efficiency;
  }

  isFlexed(theta) {
    if (theta === null) return false;
    if (this.form === 'pointed-feet') return false;
    const deg = theta * RAD2DEG;
    return deg >= 65 && deg <= 275;
  }

  quadrantName(theta) {
    if (theta === null) return 'Resting';
    const deg = theta * RAD2DEG;
    if (deg < 45 || deg >= 315) return 'BACK (Reload)';
    if (deg < 135) return 'OUTSIDE (Catch)';
    if (deg < 225) return 'FRONT (Sweep)';
    return 'INSIDE (Finish)';
  }

  computeForces(rightPhase) {
    const { r, l } = this.getLegAngles(rightPhase);
    const rLift = this.singleLegLift(r);
    const lLift = this.singleLegLift(l);
    const scullLift = this.scull ? 0.16 : 0;
    const total = Math.min(1.25, rLift + lLift + scullLift);
    return { rLift, lLift, total };
  }

  computeSinkOffset(forces) {
    if (this.mode === 'breaststroke') {
      return (0.78 - forces.total) * 28;
    }
    if (this.form === 'pointed-feet') {
      return 22 + (0.5 - forces.total) * 14;
    }
    if (this.form === 'low-knees') {
      return 16 + (0.6 - forces.total) * 12;
    }
    if (this.form === 'feet-together') {
      return 10 + (0.7 - forces.total) * 10;
    }
    if (this.mode === 'right-only' || this.mode === 'left-only') {
      return (0.65 - forces.total) * 14;
    }
    return (0.95 - forces.total) * 5;
  }

  start() {
    this.frontCanvas.classList.toggle('is-3d', this.viewMode === '3d');
    this.lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - this.lastTs) / 1000);
      this.lastTs = now;

      if (this.playing) {
        const prev = this.phase;
        this.phase = (this.phase + dt * this.speed * TWO_PI) % TWO_PI;
        if (Math.abs(this.phase - prev) > 0.001) {
          this.liftHistory.push(this.computeForces(this.phase));
          if (this.liftHistory.length > this.maxHistory) {
            this.liftHistory.shift();
          }
          this.onPhaseChange(Math.round(this.phase * RAD2DEG));
        }
      }

      if (this.viewMode === '3d') {
        if (this.autoOrbit && !this.isDragging) {
          this.cam.targetYaw += dt * 0.48;
        }
        const smooth = 1 - Math.exp(-dt * 12);
        this.cam.yaw += (this.cam.targetYaw - this.cam.yaw) * smooth;
        this.cam.pitch += (this.cam.targetPitch - this.cam.pitch) * smooth;
        this.cam.dist += (this.cam.targetDist - this.cam.dist) * smooth;
      }

      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  render() {
    const forces = this.computeForces(this.phase);
    const { r, l } = this.getLegAngles(this.phase);

    if (this.viewMode === '3d') {
      this.draw3DView(r, l, forces);
    } else {
      this.draw2DFrontView(r, l, forces);
    }

    this.drawTopAndWaveView(r, l, forces);

    const stability =
      this.mode === 'eggbeater' && this.form === 'ideal'
        ? 'High · Steady Waterline'
        : this.mode === 'breaststroke'
        ? 'Low · Head Bobbing'
        : this.form === 'pointed-feet'
        ? 'Poor · Foot Slipping'
        : this.form === 'low-knees'
        ? 'Poor · Weak Leverage'
        : this.form === 'feet-together'
        ? 'Medium · Narrow Sweep'
        : 'Single-Leg Drill Mode';

    this.onTelemetry({
      rightPhase: this.quadrantName(r),
      leftPhase: this.quadrantName(l),
      liftPct: Math.round(Math.min(100, (forces.total / 1.05) * 100)),
      stability
    });
  }

  // =========================================================================
  // 3D INTERACTIVE MODEL RENDERER (Perspective + Shaded Volumetric Limbs)
  // =========================================================================

  project3D(pt) {
    const W = this.frontCanvas.width;
    const H = this.frontCanvas.height;
    const cy = Math.cos(this.cam.yaw);
    const sy = Math.sin(this.cam.yaw);
    const cp = Math.cos(this.cam.pitch);
    const sp = Math.sin(this.cam.pitch);

    const px = pt.x;
    const py = pt.y - this.cam.targetY;
    const pz = pt.z;

    const x1 = px * cy - pz * sy;
    const z1 = px * sy + pz * cy;

    const y2 = py * cp - z1 * sp;
    const z2 = py * sp + z1 * cp;

    const depth = this.cam.dist - z2;
    const safeDepth = Math.max(80, depth);
    const scale = this.cam.fov / safeDepth;

    return {
      x: W / 2 + x1 * scale,
      y: H / 2 - y2 * scale,
      depth: safeDepth,
      scale,
      z2
    };
  }

  compute3DLeg(hipY, side, theta) {
    // side = -1: Swimmer's RIGHT leg (-X), side = +1: Swimmer's LEFT leg (+X)
    // +Z is FRONT (facing viewer at yaw=0), +Y is UP
    const hip = { x: side * 21, y: hipY, z: 0 };

    if (theta === null) {
      const knee = { x: side * 38, y: hipY - 58, z: 22 };
      const ankle = { x: side * 36, y: hipY - 134, z: 10 };
      const toe = { x: side * 42, y: hipY - 154, z: 26 };
      return { hip, knee, ankle, toe, heel: ankle, side, active: false, flexed: false };
    }

    const outward = Math.sin(theta); // +1 outside, -1 inside
    const forward = -Math.cos(theta); // -1 back, +1 front

    const lowKnees = this.form === 'low-knees';
    const feetTogether = this.form === 'feet-together';
    const flexed = this.isFlexed(theta);

    // Thighs stay wide and nearly parallel to water surface in ideal form
    const knee = {
      x: side * ((lowKnees ? 30 : 62) + outward * (lowKnees ? 7 : 12)),
      y: hipY - (lowKnees ? 66 : 16) + forward * 7,
      z: (lowKnees ? 28 : 66) + forward * (lowKnees ? 10 : 12)
    };

    // Foot traces a wide horizontal circle in 3D: Back (-Z) -> Outside (side*X) -> Front (+Z) -> Inside (-side*X)
    const orbitR = lowKnees ? 28 : feetTogether ? 34 : 52;
    const centerX = side * (feetTogether ? 42 : lowKnees ? 34 : 64);
    const centerZ = lowKnees ? 12 : 42;

    let ankleX = centerX + side * outward * orbitR;
    if (feetTogether && outward < 0) {
      ankleX = side * 12;
    }
    const ankleZ = centerZ + forward * orbitR;

    // Power sweep (Outside -> Front -> Inside) pushes downward; Back recovery tucks heel upward toward glute
    const powerPush = Math.max(0, forward * 0.65 + outward * 0.35);
    const recoveryLift = Math.max(0, -forward) * 32;
    const ankleY = knee.y - (lowKnees ? 82 : 88) - powerPush * 24 + recoveryLift;

    const ankle = { x: ankleX, y: ankleY, z: ankleZ };

    // 3D Foot orientation (Flexed = flat wide hydrofoil sole facing down/out; Pointed = extended straight down)
    let toe, heel;
    if (flexed) {
      // Turned outward and dorsiflexed ~90 deg to shin
      const footDirX = side * 0.72;
      const footDirZ = 0.68;
      heel = {
        x: ankle.x - footDirX * 8,
        y: ankle.y - 2,
        z: ankle.z - footDirZ * 8
      };
      toe = {
        x: ankle.x + footDirX * 26,
        y: ankle.y + 5,
        z: ankle.z + footDirZ * 26
      };
    } else {
      // Plantarflexed (pointed downward along shin extension)
      const dx = ankle.x - knee.x;
      const dy = ankle.y - knee.y;
      const dz = ankle.z - knee.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      heel = { x: ankle.x, y: ankle.y, z: ankle.z };
      toe = {
        x: ankle.x + (dx / len) * 28,
        y: ankle.y + (dy / len) * 28,
        z: ankle.z + (dz / len) * 28
      };
    }

    return { hip, knee, ankle, heel, toe, side, active: true, flexed, centerX, centerZ, orbitR };
  }

  draw3DView(rTheta, lTheta, forces) {
    const ctx = this.frontCtx;
    const W = this.frontCanvas.width;
    const H = this.frontCanvas.height;
    ctx.clearRect(0, 0, W, H);

    // Rich aquatic depth background gradient (shifts slightly with camera elevation)
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (this.cam.pitch < -0.15) {
      // Looking upward from deep underwater toward bright surface
      bgGrad.addColorStop(0, '#0d5b80');
      bgGrad.addColorStop(0.55, '#073552');
      bgGrad.addColorStop(1, '#03131f');
    } else {
      bgGrad.addColorStop(0, '#08253a');
      bgGrad.addColorStop(0.45, '#073a58');
      bgGrad.addColorStop(1, '#031522');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const waterY = 104;
    const floorY = -175;
    const sink = this.computeSinkOffset(forces);

    // Swimmer anatomical vertical coordinates (world +Y up)
    const hipY = 6 - sink;
    const waistY = hipY + 34;
    const chestY = hipY + 86;
    const shoulderY = hipY + 96;
    const neckY = hipY + 112;
    const headY = hipY + 138;

    // 1. Draw 3D Pool Floor Grid & Compass Labels (always behind swimmer)
    this.draw3DPoolFloor(ctx, floorY);

    // 2. Draw 3D Orbital Guide Rings at foot depth
    const ringY = hipY - (this.form === 'low-knees' ? 142 : 108);
    const orbitR = this.form === 'low-knees' ? 28 : this.form === 'feet-together' ? 34 : 52;
    const centerX = this.form === 'feet-together' ? 42 : this.form === 'low-knees' ? 34 : 64;
    const centerZ = this.form === 'low-knees' ? 12 : 42;
    this.draw3DOrbitRing(ctx, -centerX, ringY, centerZ, orbitR, '#22d3ee', -1);
    this.draw3DOrbitRing(ctx, centerX, ringY, centerZ, orbitR, '#fb923c', 1);

    // 3. Compute 3D Legs & Arms
    const rightLeg = this.compute3DLeg(hipY, -1, rTheta);
    const leftLeg = this.compute3DLeg(hipY, 1, lTheta);

    if (rTheta !== null) {
      this.rightTrail3D.push({ ...rightLeg.ankle });
      if (this.rightTrail3D.length > 26) this.rightTrail3D.shift();
    }
    if (lTheta !== null) {
      this.leftTrail3D.push({ ...leftLeg.ankle });
      if (this.leftTrail3D.length > 26) this.leftTrail3D.shift();
    }

    // Draw 3D water surface BACK half (or full if camera below/above — we draw translucent mesh in sorted order!)
    const drawList = [];

    // Helper to enqueue a shaded 3D capsule segment
    const pushCapsule = (a, b, rA, rB, color, spec = 0.35) => {
      const pa = this.project3D(a);
      const pb = this.project3D(b);
      drawList.push({
        depth: (pa.depth + pb.depth) * 0.5,
        draw: () => this.renderShadedCapsule(ctx, pa, pb, rA * pa.scale, rB * pb.scale, color, spec)
      });
    };

    const pushSphere = (pt, rad, color, outline = null) => {
      const p = this.project3D(pt);
      drawList.push({
        depth: p.depth,
        draw: () => this.renderShadedSphere(ctx, p.x, p.y, rad * p.scale, color, outline)
      });
    };

    // Torso (volumetric pelvis -> waist -> chest -> shoulders)
    const pelvisPt = { x: 0, y: hipY - 2, z: -2 };
    const waistPt = { x: 0, y: waistY, z: 0 };
    const chestPt = { x: 0, y: chestY, z: 3 };
    const neckBase = { x: 0, y: shoulderY + 4, z: 0 };
    const neckTop = { x: 0, y: neckY + 4, z: 1 };
    const headCenter = { x: 0, y: headY, z: 3 };

    // Pelvis bridge & volumetric swimsuit torso
    pushCapsule({ x: -20, y: hipY, z: -1 }, { x: 20, y: hipY, z: -1 }, 15, 15, '#133b57', 0.25);
    pushCapsule(pelvisPt, waistPt, 24, 21, '#123954', 0.3);
    pushCapsule(waistPt, chestPt, 21, 30, '#164566', 0.35);
    pushCapsule({ x: -33, y: shoulderY, z: 1 }, { x: 33, y: shoulderY, z: 1 }, 13, 13, '#cbd5e1', 0.35);

    // Neck & Head with directional Swim Cap + Front-facing 3D Goggles
    pushCapsule(neckBase, neckTop, 9.5, 8.5, '#cbd5e1', 0.3);
    const pHead = this.project3D(headCenter);
    const pGoggleL = this.project3D({ x: 8, y: headY + 1, z: 24 });
    const pGoggleR = this.project3D({ x: -8, y: headY + 1, z: 24 });
    const pCapTop = this.project3D({ x: 0, y: headY + 14, z: -3 });
    drawList.push({
      depth: pHead.depth,
      draw: () => {
        const r = 22 * pHead.scale;
        this.renderShadedSphere(ctx, pHead.x, pHead.y, r, '#e2e8f0', '#38bdf8');
        // Swim cap dome
        ctx.save();
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, r * 0.98, Math.PI * 1.06, Math.PI * 1.94);
        ctx.fillStyle = '#0891b2';
        ctx.fill();
        ctx.restore();
        // Draw 3D goggles only when front of head faces the camera!
        if (pGoggleL.depth < pHead.depth + 4) {
          this.renderShadedSphere(ctx, pGoggleL.x, pGoggleL.y, 5.2 * pGoggleL.scale, '#0b2236', '#7dd3fc');
          this.renderShadedSphere(ctx, pGoggleR.x, pGoggleR.y, 5.2 * pGoggleR.scale, '#0b2236', '#7dd3fc');
        }
        // Subtle crown specular dot
        if (pCapTop.depth <= pHead.depth + 10) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pCapTop.x, pCapTop.y, 3.5 * pCapTop.scale, 0, TWO_PI);
          ctx.fillStyle = 'rgba(255,255,255,0.28)';
          ctx.fill();
          ctx.restore();
        }
      }
    });

    // Arms (Figure-8 3D Forearm Sculling vs Hands Up)
    [-1, 1].forEach((side) => {
      const sh = { x: side * 36, y: shoulderY, z: 2 };
      let elbow, hand;
      if (this.scull) {
        const waveX = Math.sin(this.phase * 2) * 18;
        const waveZ = Math.cos(this.phase * 2) * 16;
        elbow = { x: side * 72, y: shoulderY - 26, z: 18 };
        hand = { x: side * (112 + waveX * 0.7), y: shoulderY - 34 + Math.sin(this.phase * 4) * 5, z: 38 + waveZ };
      } else {
        elbow = { x: side * 66, y: shoulderY + 12, z: 14 };
        hand = { x: side * 74, y: shoulderY + 62, z: 20 };
      }
      pushSphere(sh, 10, '#cbd5e1');
      pushCapsule(sh, elbow, 8.5, 7, '#cbd5e1', 0.35);
      pushSphere(elbow, 7, '#94a3b8');
      pushCapsule(elbow, hand, 6.8, 5.2, '#cbd5e1', 0.35);
      pushSphere(hand, 6.5, '#e2e8f0');
    });

    // Legs (Shaded 3D Thighs, Knees, Shins, Ankles & Articulated Paddle Feet)
    const enqueueLeg = (leg, baseColor, lift) => {
      const col = leg.active ? baseColor : '#64748b';
      pushSphere(leg.hip, 11.5, col);
      pushCapsule(leg.hip, leg.knee, 13.5, 10.5, col, 0.42);
      pushSphere(leg.knee, 10.5, col, 'rgba(255,255,255,0.45)');
      pushCapsule(leg.knee, leg.ankle, 10, 6.8, col, 0.42);
      pushSphere(leg.ankle, 7.2, leg.flexed ? '#ffffff' : col);

      // Articulated 3D Foot Paddle
      const footCol = leg.flexed ? '#f8fafc' : col;
      pushCapsule(leg.heel, leg.toe, leg.flexed ? 7.8 : 6.2, leg.flexed ? 9.5 : 4.2, footCol, 0.5);

      // 3D Hydrodynamic Lift Vector Arrow under active sweeping foot
      if (leg.active && lift > 0.14) {
        const arrowLen = 22 + lift * 44;
        const tip = { x: leg.ankle.x, y: leg.ankle.y - 10, z: leg.ankle.z };
        const tail = { x: leg.ankle.x, y: leg.ankle.y - 10 - arrowLen, z: leg.ankle.z };
        const pTip = this.project3D(tip);
        const pTail = this.project3D(tail);
        drawList.push({
          depth: pTip.depth - 4,
          draw: () => this.render3DLiftArrow(ctx, pTail, pTip, baseColor, lift)
        });
      }

      // Floating 3D FLEXED / POINTED indicator near toe
      if (leg.active) {
        const pLbl = this.project3D({
          x: leg.toe.x + leg.side * 12,
          y: leg.toe.y + (leg.flexed ? 14 : -14),
          z: leg.toe.z
        });
        drawList.push({
          depth: pLbl.depth - 8,
          draw: () => {
            ctx.save();
            ctx.font = '700 10px JetBrains Mono, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = leg.flexed ? '#6ee7b7' : '#fca5a5';
            ctx.fillText(leg.flexed ? 'FLEXED' : 'POINTED', pLbl.x, pLbl.y);
            ctx.restore();
          }
        });
      }
    };

    enqueueLeg(rightLeg, '#22d3ee', forces.rLift);
    enqueueLeg(leftLeg, '#fb923c', forces.lLift);

    // 3D Foot Trails (inserted into depth queue per segment!)
    this.enqueue3DTrail(drawList, ctx, this.rightTrail3D, '34, 211, 238');
    this.enqueue3DTrail(drawList, ctx, this.leftTrail3D, '251, 146, 60');

    // Translucent 3D Animated Water Surface Plane (split into depth-sorted quads for proper above/below occlusion!)
    this.enqueue3DWaterPlane(drawList, ctx, waterY);

    // Painter's Algorithm: sort farthest -> nearest and draw!
    drawList.sort((a, b) => b.depth - a.depth);
    for (const item of drawList) {
      item.draw();
    }

    // Top-right Form Status Pill
    this.drawFormPill(ctx, W);

    // Bottom HUD: Live 3D Camera Angles + Drag Hint
    const yawDeg = Math.round((((this.cam.yaw * RAD2DEG) % 360) + 540) % 360 - 180);
    const pitchDeg = Math.round(this.cam.pitch * RAD2DEG);
    ctx.save();
    ctx.fillStyle = 'rgba(4, 18, 29, 0.78)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(12, H - 36, 266, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '600 10.5px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    const hint = this.isDragging
      ? `ROTATING · YAW ${yawDeg}° · PITCH ${pitchDeg}°`
      : `DRAG TO ROTATE 3D · YAW ${yawDeg}° · PITCH ${pitchDeg}°`;
    ctx.fillText(hint, 22, H - 20);
    ctx.restore();
  }

  draw3DPoolFloor(ctx, floorY) {
    ctx.save();
    const extent = 190;
    const step = 47.5;

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.11)';
    for (let v = -extent; v <= extent + 0.1; v += step) {
      const a1 = this.project3D({ x: v, y: floorY, z: -extent });
      const b1 = this.project3D({ x: v, y: floorY, z: extent });
      ctx.beginPath();
      ctx.moveTo(a1.x, a1.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.stroke();

      const a2 = this.project3D({ x: -extent, y: floorY, z: v });
      const b2 = this.project3D({ x: extent, y: floorY, z: v });
      ctx.beginPath();
      ctx.moveTo(a2.x, a2.y);
      ctx.lineTo(b2.x, b2.y);
      ctx.stroke();
    }

    // Center pool lane dark tile stripe
    const laneCorners = [
      this.project3D({ x: -16, y: floorY + 0.5, z: -extent }),
      this.project3D({ x: 16, y: floorY + 0.5, z: -extent }),
      this.project3D({ x: 16, y: floorY + 0.5, z: extent }),
      this.project3D({ x: -16, y: floorY + 0.5, z: extent })
    ];
    ctx.fillStyle = 'rgba(3, 18, 30, 0.55)';
    ctx.beginPath();
    ctx.moveTo(laneCorners[0].x, laneCorners[0].y);
    laneCorners.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.fill();

    // 3D Floor Compass Labels (FRONT / BACK / RIGHT / LEFT)
    const labels = [
      { text: 'FRONT', pt: { x: 0, y: floorY + 2, z: extent + 16 }, col: '#7dd3fc' },
      { text: 'BACK', pt: { x: 0, y: floorY + 2, z: -extent - 16 }, col: '#64748b' },
      { text: 'RIGHT SIDE', pt: { x: -extent - 10, y: floorY + 2, z: 0 }, col: '#22d3ee' },
      { text: 'LEFT SIDE', pt: { x: extent + 10, y: floorY + 2, z: 0 }, col: '#fb923c' }
    ];
    ctx.font = '700 10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (const l of labels) {
      const p = this.project3D(l.pt);
      ctx.fillStyle = l.col;
      ctx.globalAlpha = 0.72;
      ctx.fillText(l.text, p.x, p.y);
    }
    ctx.restore();
  }

  draw3DOrbitRing(ctx, cx, y, cz, r, color, sideSign) {
    ctx.save();
    const segs = 36;
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * TWO_PI;
      const p = this.project3D({
        x: cx + sideSign * Math.sin(t) * r,
        y,
        z: cz - Math.cos(t) * r
      });
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  enqueue3DTrail(drawList, ctx, pts, rgb) {
    if (pts.length < 2) return;
    for (let i = 1; i < pts.length; i++) {
      const a = this.project3D(pts[i - 1]);
      const b = this.project3D(pts[i]);
      const ratio = i / pts.length;
      drawList.push({
        depth: (a.depth + b.depth) * 0.5 + 2,
        draw: () => {
          ctx.save();
          ctx.strokeStyle = `rgba(${rgb}, ${(ratio * 0.72).toFixed(2)})`;
          ctx.lineWidth = 1.5 + ratio * 3.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.restore();
        }
      });
    }
  }

  enqueue3DWaterPlane(drawList, ctx, waterY) {
    // 6x6 translucent rippling water surface grid so head pokes cleanly ABOVE while limbs sit BELOW
    const cells = 6;
    const extent = 195;
    const step = (extent * 2) / cells;

    const waveY = (x, z) =>
      waterY + Math.sin(x * 0.032 + this.phase * 2) * 3.2 + Math.cos(z * 0.032 + this.phase * 2) * 2.4;

    for (let ix = 0; ix < cells; ix++) {
      for (let iz = 0; iz < cells; iz++) {
        const x0 = -extent + ix * step;
        const x1 = x0 + step;
        const z0 = -extent + iz * step;
        const z1 = z0 + step;

        const c0 = this.project3D({ x: x0, y: waveY(x0, z0), z: z0 });
        const c1 = this.project3D({ x: x1, y: waveY(x1, z0), z: z0 });
        const c2 = this.project3D({ x: x1, y: waveY(x1, z1), z: z1 });
        const c3 = this.project3D({ x: x0, y: waveY(x0, z1), z: z1 });
        const avgDepth = (c0.depth + c1.depth + c2.depth + c3.depth) * 0.25;

        drawList.push({
          depth: avgDepth,
          draw: () => {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(c0.x, c0.y);
            ctx.lineTo(c1.x, c1.y);
            ctx.lineTo(c2.x, c2.y);
            ctx.lineTo(c3.x, c3.y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
            ctx.lineWidth = 0.9;
            ctx.stroke();
            ctx.restore();
          }
        });
      }
    }
  }

  renderShadedCapsule(ctx, pa, pb, rA, rB, hexColor, specStrength = 0.35) {
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy);

    if (len < 1.2) {
      this.renderShadedSphere(ctx, pa.x, pa.y, Math.max(rA, rB), hexColor);
      return;
    }

    const nx = -dy / len;
    const ny = dx / len;

    // Perpendicular cylindrical lighting gradient across the limb width
    const midX = (pa.x + pb.x) * 0.5;
    const midY = (pa.y + pb.y) * 0.5;
    const midR = (rA + rB) * 0.5;
    const grad = ctx.createLinearGradient(
      midX + nx * midR,
      midY + ny * midR,
      midX - nx * midR,
      midY - ny * midR
    );
    grad.addColorStop(0, shadeHex(hexColor, 1 + specStrength));
    grad.addColorStop(0.42, hexColor);
    grad.addColorStop(1, shadeHex(hexColor, 0.48));

    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(pa.x + nx * rA, pa.y + ny * rA);
    ctx.lineTo(pb.x + nx * rB, pb.y + ny * rB);
    ctx.lineTo(pb.x - nx * rB, pb.y - ny * rB);
    ctx.lineTo(pa.x - nx * rA, pa.y - ny * rA);
    ctx.closePath();
    ctx.fill();

    // Rounded end caps
    ctx.beginPath();
    ctx.arc(pa.x, pa.y, rA, 0, TWO_PI);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(pb.x, pb.y, rB, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  renderShadedSphere(ctx, x, y, r, hexColor, outline = null) {
    if (r < 0.8) return;
    ctx.save();
    const grad = ctx.createRadialGradient(x - r * 0.32, y - r * 0.32, r * 0.12, x, y, r);
    grad.addColorStop(0, shadeHex(hexColor, 1.38));
    grad.addColorStop(0.55, hexColor);
    grad.addColorStop(1, shadeHex(hexColor, 0.45));

    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fillStyle = grad;
    ctx.fill();
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  render3DLiftArrow(ctx, pTail, pTip, color, strength) {
    const dx = pTip.x - pTail.x;
    const dy = pTip.y - pTail.y;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.globalAlpha = Math.min(0.95, 0.38 + strength * 0.7);

    ctx.beginPath();
    ctx.moveTo(pTail.x, pTail.y);
    ctx.lineTo(pTip.x, pTip.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pTip.x + ux * 5, pTip.y + uy * 5);
    ctx.lineTo(pTip.x - ux * 6 + px * 6, pTip.y - uy * 6 + py * 6);
    ctx.lineTo(pTip.x - ux * 6 - px * 6, pTip.y - uy * 6 - py * 6);
    ctx.closePath();
    ctx.fill();

    ctx.font = '700 10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('↑ LIFT', pTail.x, pTail.y + 13);
    ctx.restore();
  }

  drawFormPill(ctx, W) {
    ctx.save();
    const formLabel =
      this.form === 'ideal'
        ? 'HIGH KNEES · FLEXED ANKLES'
        : this.form === 'low-knees'
        ? 'MISTAKE: KNEES TOO LOW'
        : this.form === 'pointed-feet'
        ? 'MISTAKE: POINTED FEET (NO CATCH)'
        : 'MISTAKE: FEET PINCHED TOGETHER';
    ctx.fillStyle = this.form === 'ideal' ? 'rgba(5, 150, 105, 0.30)' : 'rgba(220, 38, 38, 0.36)';
    ctx.strokeStyle = this.form === 'ideal' ? '#34d399' : '#f87171';
    ctx.lineWidth = 1.2;
    const pillW = 258;
    ctx.beginPath();
    ctx.roundRect(W - pillW - 14, 14, pillW, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(formLabel, W - pillW / 2 - 14, 32);
    ctx.restore();
  }

  // =========================================================================
  // 2D SCHEMATIC FRONT VIEW (Classic Flat Biomechanical Diagram)
  // =========================================================================

  draw2DFrontView(rTheta, lTheta, forces) {
    const ctx = this.frontCtx;
    const W = this.frontCanvas.width;
    const H = this.frontCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const waterY = 104;
    const skyGrad = ctx.createLinearGradient(0, 0, 0, waterY);
    skyGrad.addColorStop(0, '#092438');
    skyGrad.addColorStop(1, '#123e5c');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, waterY);

    const waterGrad = ctx.createLinearGradient(0, waterY, 0, H);
    waterGrad.addColorStop(0, '#0a4c6e');
    waterGrad.addColorStop(0.55, '#07314a');
    waterGrad.addColorStop(1, '#041826');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, waterY, W, H - waterY);

    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
    ctx.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * 42, waterY);
      ctx.lineTo(W / 2 + i * 115, H);
      ctx.stroke();
    }
    for (let y = waterY + 45; y < H; y += 52) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    for (let x = 0; x <= W; x += 14) {
      ctx.lineTo(x, waterY + Math.sin(x * 0.025 + this.phase * 2) * 3.5);
    }
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    const sinkOffset = this.computeSinkOffset(forces);
    const cx = W / 2;
    const headY = 66 + sinkOffset;
    const shoulderY = headY + 40;
    const hipY = shoulderY + 106;

    ctx.save();
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.fillText('WATERLINE', 14, waterY - 8);
    ctx.restore();

    const rightLeg = this.computeFrontLeg2D(cx, hipY, -1, rTheta);
    const leftLeg = this.computeFrontLeg2D(cx, hipY, 1, lTheta);

    if (rTheta !== null) {
      this.rightTrail2D.push({ x: rightLeg.ankle.x, y: rightLeg.ankle.y });
      if (this.rightTrail2D.length > 26) this.rightTrail2D.shift();
    }
    if (lTheta !== null) {
      this.leftTrail2D.push({ x: leftLeg.ankle.x, y: leftLeg.ankle.y });
      if (this.leftTrail2D.length > 26) this.leftTrail2D.shift();
    }

    this.drawTrail2D(ctx, this.rightTrail2D, '34, 211, 238');
    this.drawTrail2D(ctx, this.leftTrail2D, '251, 146, 60');

    if (forces.rLift > 0.12 && rTheta !== null) {
      this.drawLiftArrow2D(ctx, rightLeg.ankle.x, rightLeg.ankle.y + 18, forces.rLift, '#22d3ee');
    }
    if (forces.lLift > 0.12 && lTheta !== null) {
      this.drawLiftArrow2D(ctx, leftLeg.ankle.x, leftLeg.ankle.y + 18, forces.lLift, '#fb923c');
    }

    ctx.save();
    ctx.fillStyle = '#0f2f46';
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 38, shoulderY);
    ctx.lineTo(cx + 38, shoulderY);
    ctx.lineTo(cx + 28, hipY + 8);
    ctx.quadraticCurveTo(cx, hipY + 22, cx - 28, hipY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 8, headY + 18, 16, 22);
    ctx.beginPath();
    ctx.arc(cx, headY, 22, 0, TWO_PI);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, headY - 3, 22, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fillStyle = '#0891b2';
    ctx.fill();
    ctx.fillStyle = '#061826';
    ctx.fillRect(cx - 13, headY - 2, 10, 6);
    ctx.fillRect(cx + 3, headY - 2, 10, 6);
    ctx.restore();

    this.drawArms2D(ctx, cx, shoulderY);
    this.drawLeg2D(ctx, rightLeg, '#22d3ee', 'RIGHT LEG', -1, this.isFlexed(rTheta));
    this.drawLeg2D(ctx, leftLeg, '#fb923c', 'LEFT LEG', 1, this.isFlexed(lTheta));
    this.drawFormPill(ctx, W);
  }

  computeFrontLeg2D(cx, hipY, side, theta) {
    const hip = { x: cx + side * 22, y: hipY + 4 };
    if (theta === null) {
      return {
        hip,
        knee: { x: cx + side * 44, y: hipY + 62 },
        ankle: { x: cx + side * 40, y: hipY + 138 },
        side,
        active: false
      };
    }

    const outward = Math.sin(theta);
    const forward = -Math.cos(theta);
    const lowKnees = this.form === 'low-knees';
    const feetTogether = this.form === 'feet-together';

    const knee = {
      x: hip.x + side * ((lowKnees ? 34 : 74) + outward * (lowKnees ? 10 : 14)),
      y: hip.y + (lowKnees ? 74 : 26) + forward * 10
    };

    const sweepRadiusX = lowKnees ? 28 : feetTogether ? 34 : 58;
    const ankleCenterX = hip.x + side * (feetTogether ? 42 : lowKnees ? 36 : 74);
    const ankleBaseY = knee.y + (lowKnees ? 88 : 96);

    let ankleX = ankleCenterX + side * (outward * sweepRadiusX);
    if (feetTogether && outward < 0) ankleX = cx + side * 12;

    const powerPush = Math.max(0, forward * 0.7 + outward * 0.35);
    const recoveryLift = Math.max(0, -forward) * 32;
    const ankleY = ankleBaseY + powerPush * 26 - recoveryLift;

    return { hip, knee, ankle: { x: ankleX, y: ankleY }, side, active: true };
  }

  drawLeg2D(ctx, leg, color, label, side, flexed) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = leg.active ? color : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(leg.hip.x, leg.hip.y);
    ctx.lineTo(leg.knee.x, leg.knee.y);
    ctx.stroke();

    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(leg.knee.x, leg.knee.y);
    ctx.lineTo(leg.ankle.x, leg.ankle.y);
    ctx.stroke();

    const footLen = 28;
    const footEndX = !leg.active
      ? leg.ankle.x + side * 12
      : flexed
      ? leg.ankle.x + side * footLen
      : leg.ankle.x + side * 9;
    const footEndY = !leg.active
      ? leg.ankle.y + 18
      : flexed
      ? leg.ankle.y - 4
      : leg.ankle.y + footLen;

    ctx.strokeStyle = flexed ? '#ffffff' : leg.active ? color : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = flexed ? 9 : 7;
    ctx.beginPath();
    ctx.moveTo(leg.ankle.x, leg.ankle.y);
    ctx.lineTo(footEndX, footEndY);
    ctx.stroke();

    [leg.hip, leg.knee, leg.ankle].forEach((pt, idx) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, idx === 1 ? 6 : 5, 0, TWO_PI);
      ctx.fillStyle = '#061826';
      ctx.fill();
      ctx.strokeStyle = leg.active ? '#ffffff' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    if (leg.active) {
      ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = flexed ? '#6ee7b7' : '#fca5a5';
      ctx.fillText(flexed ? 'FLEXED' : 'POINTED', leg.ankle.x + side * 14, leg.ankle.y + (flexed ? -20 : 42));
    }

    ctx.font = '700 11px JetBrains Mono, monospace';
    ctx.fillStyle = color;
    ctx.textAlign = side < 0 ? 'left' : 'right';
    ctx.fillText(label, side < 0 ? 14 : ctx.canvas.width - 14, ctx.canvas.height - 14);
    ctx.restore();
  }

  drawArms2D(ctx, cx, shoulderY) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 9;

    [-1, 1].forEach((side) => {
      const shX = cx + side * 38;
      const shY = shoulderY + 6;
      if (this.scull) {
        const scullWave = Math.sin(this.phase * 2) * 20;
        const elbowX = shX + side * 46;
        const elbowY = shY + 34;
        const handX = elbowX + side * (46 + scullWave * 0.7);
        const handY = elbowY + 12 + Math.cos(this.phase * 2) * 7;

        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(elbowX, elbowY);
        ctx.lineTo(handX, handY);
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(handX - 14, handY + 9);
        ctx.quadraticCurveTo(handX, handY + 14, handX + 14, handY + 9);
        ctx.stroke();
        ctx.restore();
      } else {
        const elbowX = shX + side * 34;
        const elbowY = shY - 14;
        const handX = elbowX + side * 12;
        const handY = elbowY - 46;
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(elbowX, elbowY);
        ctx.lineTo(handX, handY);
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  drawTrail2D(ctx, points, rgb) {
    if (points.length < 2) return;
    ctx.save();
    for (let i = 1; i < points.length; i++) {
      const alpha = (i / points.length) * 0.65;
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2 + (i / points.length) * 3;
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLiftArrow2D(ctx, x, y, strength, color) {
    const len = 18 + strength * 42;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.globalAlpha = Math.min(0.95, 0.35 + strength * 0.75);

    ctx.beginPath();
    ctx.moveTo(x, y + len);
    ctx.lineTo(x, y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x - 6, y + 6);
    ctx.lineTo(x + 6, y + 6);
    ctx.closePath();
    ctx.fill();

    ctx.font = '700 10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('↑ LIFT', x, y + len + 13);
    ctx.restore();
  }

  // =========================================================================
  // RIGHT PANEL: BIRD'S-EYE ORBITAL MAP + LIVE LIFT WAVEFORM
  // =========================================================================

  drawTopAndWaveView(rTheta, lTheta, forces) {
    const ctx = this.topCtx;
    const W = this.topCanvas.width;
    const H = this.topCanvas.height;
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = '#04131e';
    ctx.fillRect(0, 0, W, H);

    const mapH = Math.round(H * 0.62);
    const cy = mapH / 2 + 8;
    const leftCx = W * 0.255;
    const rightCx = W * 0.745;
    const rad = this.form === 'low-knees' ? 38 : this.form === 'feet-together' ? 44 : 54;

    ctx.save();
    ctx.fillStyle = '#9bc0d9';
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SWIMMER PERSPECTIVE (LOOKING DOWN) · FRONT ↑', W / 2, 20);
    ctx.restore();

    this.drawOrbitCircle(ctx, leftCx, cy, rad, lTheta, '#fb923c', 'LEFT FOOT', 'CLOCKWISE ↻', -1);
    this.drawOrbitCircle(ctx, rightCx, cy, rad, rTheta, '#22d3ee', 'RIGHT FOOT', 'COUNTER-CW ↺', 1);

    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)';
    ctx.beginPath();
    ctx.moveTo(14, mapH + 6);
    ctx.lineTo(W - 14, mapH + 6);
    ctx.stroke();
    ctx.restore();

    const waveTop = mapH + 28;
    const waveBot = H - 20;
    const waveH = waveBot - waveTop;
    const padX = 18;
    const waveW = W - padX * 2;

    ctx.save();
    ctx.fillStyle = '#9bc0d9';
    ctx.font = '600 10.5px JetBrains Mono, monospace';
    ctx.fillText('REAL-TIME UPWARD LIFT WAVEFORM', padX, mapH + 22);
    ctx.fillStyle = '#e2f1fa';
    ctx.textAlign = 'right';
    ctx.fillText(`TOTAL: ${Math.round(Math.min(100, (forces.total / 1.05) * 100))}%`, W - padX, mapH + 22);

    const threshY = waveBot - 0.72 * waveH;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(padX, threshY);
    ctx.lineTo(W - padX, threshY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(52, 211, 153, 0.8)';
    ctx.textAlign = 'left';
    ctx.font = '600 9.5px JetBrains Mono, monospace';
    ctx.fillText('STEADY FLOAT LINE', padX + 4, threshY - 4);

    const plotSeries = (key, stroke, width) => {
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      this.liftHistory.forEach((pt, idx) => {
        const x = padX + (idx / (this.maxHistory - 1)) * waveW;
        const val = Math.min(1.15, pt[key]) / 1.15;
        const y = waveBot - val * waveH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    plotSeries('rLift', 'rgba(34, 211, 238, 0.65)', 1.8);
    plotSeries('lLift', 'rgba(251, 146, 60, 0.65)', 1.8);
    plotSeries('total', '#ffffff', 2.8);
    ctx.restore();
  }

  drawOrbitCircle(ctx, cx, cy, r, theta, color, title, dirText, sideSign) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    if (sideSign < 0) {
      ctx.arc(cx, cy, r, Math.PI * 0.85, Math.PI * 0.12, false);
    } else {
      ctx.arc(cx, cy, r, Math.PI * 0.15, Math.PI * 0.88, true);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.font = '700 9.5px JetBrains Mono, monospace';
    ctx.fillStyle = '#9bc0d9';
    ctx.textAlign = 'center';
    ctx.fillText('FRONT', cx, cy - r - 9);
    ctx.fillText('BACK', cx, cy + r + 15);
    ctx.textAlign = sideSign < 0 ? 'right' : 'left';
    ctx.fillText('OUT', cx + sideSign * (r + 8), cy + 3);
    ctx.textAlign = sideSign < 0 ? 'left' : 'right';
    ctx.fillText('IN', cx - sideSign * (r + 8), cy + 3);

    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = '700 10.5px JetBrains Mono, monospace';
    ctx.fillText(title, cx, cy - 3);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 9.5px JetBrains Mono, monospace';
    ctx.fillText(dirText, cx, cy + 12);

    if (theta !== null) {
      const fx = cx + sideSign * Math.sin(theta) * r;
      const fy = cy + Math.cos(theta) * r;

      ctx.beginPath();
      for (let i = 10; i >= 0; i--) {
        const t = theta - i * 0.12;
        const px = cx + sideSign * Math.sin(t) * r;
        const py = cy + Math.cos(t) * r;
        if (i === 10) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(fx, fy, 9, 0, TWO_PI);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }
}
