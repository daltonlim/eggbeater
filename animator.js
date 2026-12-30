// Dual-view 60fps Biomechanical Eggbeater Simulator
// Left Canvas: Underwater Front View (articulated body, sculling, lift vectors, bobbing physics)
// Right Canvas: Top-Down Bird's-Eye Orbital Map (Swimmer's view: Right CCW / Left CW) + Live Lift Waveform

const TWO_PI = Math.PI * 2;

export class EggbeaterAnimator {
  constructor(opts) {
    this.frontCanvas = opts.frontCanvas;
    this.topCanvas = opts.topCanvas;
    this.frontCtx = this.frontCanvas.getContext('2d');
    this.topCtx = this.topCanvas.getContext('2d');

    this.onTelemetry = opts.onTelemetry || (() => {});
    this.onPhaseChange = opts.onPhaseChange || (() => {});

    this.playing = true;
    this.speed = 0.75; // cycles per second baseline
    this.phase = 0; // radians [0, 2*PI) for Right leg
    this.mode = 'eggbeater'; // 'eggbeater' | 'breaststroke' | 'right-only' | 'left-only'
    this.form = 'ideal'; // 'ideal' | 'low-knees' | 'pointed-feet' | 'feet-together'
    this.scull = true;

    this.rightTrail = [];
    this.leftTrail = [];
    this.liftHistory = [];
    this.maxHistory = 140;

    this.lastTs = null;
    this.rafId = null;

    this.seedLiftHistory();
    this.start();
  }

  seedLiftHistory() {
    this.liftHistory = [];
    for (let i = 0; i < this.maxHistory; i++) {
      const p = (this.phase - (this.maxHistory - 1 - i) * 0.055 + TWO_PI * 10) % TWO_PI;
      const sample = this.computeForces(p);
      this.liftHistory.push(sample);
    }
  }

  setMode(mode) {
    this.mode = mode;
    this.rightTrail = [];
    this.leftTrail = [];
    this.seedLiftHistory();
    this.render();
  }

  setForm(form) {
    this.form = form;
    this.rightTrail = [];
    this.leftTrail = [];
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
    if (playing) {
      this.lastTs = performance.now();
    }
  }

  setPhaseDegrees(deg) {
    this.phase = (((deg % 360) + 360) % 360) * (Math.PI / 180);
    this.rightTrail = [];
    this.leftTrail = [];
    this.seedLiftHistory();
    this.render();
  }

  stepDegrees(deltaDeg) {
    const curDeg = (this.phase * 180) / Math.PI;
    this.setPhaseDegrees(curDeg + deltaDeg);
    this.onPhaseChange(Math.round((this.phase * 180) / Math.PI));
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

  // Lift contribution of a single leg at phase theta:
  // 0 = BACK, PI/2 = OUTSIDE, PI = FRONT, 3PI/2 = INSIDE
  // Broad overlapping power sweep from ~55 deg (OUTSIDE catch) through ~295 deg (INSIDE finish)
  // so 180-deg alternating legs maintain steady, continuous combined lift above buoyancy threshold
  singleLegLift(theta) {
    if (theta === null) return 0;
    const deg = (theta * 180) / Math.PI;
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
    const deg = (theta * 180) / Math.PI;
    return deg >= 65 && deg <= 275;
  }

  quadrantName(theta) {
    if (theta === null) return 'Resting';
    const deg = (theta * 180) / Math.PI;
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

  start() {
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
          this.onPhaseChange(Math.round((this.phase * 180) / Math.PI));
        }
      }

      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  render() {
    const forces = this.computeForces(this.phase);
    const { r, l } = this.getLegAngles(this.phase);

    this.drawFrontView(r, l, forces);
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

  drawFrontView(rTheta, lTheta, forces) {
    const ctx = this.frontCtx;
    const W = this.frontCanvas.width;
    const H = this.frontCanvas.height;
    ctx.clearRect(0, 0, W, H);

    // Sky / above waterline strip + deep pool gradient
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

    // Subtle pool lane perspective lines & caustic glow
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

    // Animated water surface wave
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    for (let x = 0; x <= W; x += 14) {
      const wave = Math.sin(x * 0.025 + this.phase * 2) * 3.5;
      ctx.lineTo(x, waterY + wave);
    }
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    // Vertical buoyancy offset (bobbing in breaststroke or sinking in mistake modes)
    let sinkOffset = 0;
    if (this.mode === 'breaststroke') {
      sinkOffset = (0.78 - forces.total) * 28;
    } else if (this.form === 'pointed-feet') {
      sinkOffset = 22 + (0.5 - forces.total) * 14;
    } else if (this.form === 'low-knees') {
      sinkOffset = 16 + (0.6 - forces.total) * 12;
    } else if (this.form === 'feet-together') {
      sinkOffset = 10 + (0.7 - forces.total) * 10;
    } else if (this.mode === 'right-only' || this.mode === 'left-only') {
      sinkOffset = (0.65 - forces.total) * 14;
    } else {
      sinkOffset = (0.95 - forces.total) * 5;
    }

    const cx = W / 2;
    const headY = 66 + sinkOffset;
    const shoulderY = headY + 40;
    const hipY = shoulderY + 106;

    // Draw ideal waterline guide label
    ctx.save();
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.fillText('WATERLINE', 14, waterY - 8);
    ctx.restore();

    // Compute leg joint positions (Viewer's left = Swimmer's RIGHT leg; Viewer's right = Swimmer's LEFT leg)
    const rightLeg = this.computeFrontLeg(cx, hipY, -1, rTheta);
    const leftLeg = this.computeFrontLeg(cx, hipY, 1, lTheta);

    // Update orbital foot trails
    if (rTheta !== null) {
      this.rightTrail.push({ x: rightLeg.ankle.x, y: rightLeg.ankle.y });
      if (this.rightTrail.length > 26) this.rightTrail.shift();
    }
    if (lTheta !== null) {
      this.leftTrail.push({ x: leftLeg.ankle.x, y: leftLeg.ankle.y });
      if (this.leftTrail.length > 26) this.leftTrail.shift();
    }

    this.drawTrail(ctx, this.rightTrail, '34, 211, 238');
    this.drawTrail(ctx, this.leftTrail, '251, 146, 60');

    // Draw lift vectors under feet during power sweep
    if (forces.rLift > 0.12 && rTheta !== null) {
      this.drawLiftArrow(ctx, rightLeg.ankle.x, rightLeg.ankle.y + 18, forces.rLift, '#22d3ee');
    }
    if (forces.lLift > 0.12 && lTheta !== null) {
      this.drawLiftArrow(ctx, leftLeg.ankle.x, leftLeg.ankle.y + 18, forces.lLift, '#fb923c');
    }

    // Draw Torso & Head
    ctx.save();
    // Shoulders & Swimsuit Torso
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

    // Neck & Head
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 8, headY + 18, 16, 22);
    ctx.beginPath();
    ctx.arc(cx, headY, 22, 0, TWO_PI);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Swim cap & goggles accent
    ctx.beginPath();
    ctx.arc(cx, headY - 3, 22, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fillStyle = '#0891b2';
    ctx.fill();
    ctx.fillStyle = '#061826';
    ctx.fillRect(cx - 13, headY - 2, 10, 6);
    ctx.fillRect(cx + 3, headY - 2, 10, 6);
    ctx.restore();

    // Draw Arms (Figure-8 Forearm Sculling vs Hands Up)
    this.drawArms(ctx, cx, shoulderY);

    // Draw Articulated Legs
    this.drawLeg(ctx, rightLeg, '#22d3ee', 'RIGHT LEG', -1, this.isFlexed(rTheta));
    this.drawLeg(ctx, leftLeg, '#fb923c', 'LEFT LEG', 1, this.isFlexed(lTheta));

    // Mode / Form Overlay Pill inside Canvas
    ctx.save();
    const formLabel =
      this.form === 'ideal'
        ? 'HIGH KNEES · FLEXED ANKLES'
        : this.form === 'low-knees'
        ? 'MISTAKE: KNEES TOO LOW'
        : this.form === 'pointed-feet'
        ? 'MISTAKE: POINTED FEET (NO CATCH)'
        : 'MISTAKE: FEET PINCHED TOGETHER';
    ctx.fillStyle = this.form === 'ideal' ? 'rgba(5, 150, 105, 0.28)' : 'rgba(220, 38, 38, 0.34)';
    ctx.strokeStyle = this.form === 'ideal' ? '#34d399' : '#f87171';
    ctx.lineWidth = 1.2;
    const pillW = 264;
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

  computeFrontLeg(cx, hipY, side, theta) {
    // side = -1 for swimmer's RIGHT leg (left side of screen)
    // side = +1 for swimmer's LEFT leg (right side of screen)
    const hip = { x: cx + side * 22, y: hipY + 4 };

    if (theta === null) {
      // Resting leg
      const knee = { x: cx + side * 44, y: hipY + 62 };
      const ankle = { x: cx + side * 40, y: hipY + 138 };
      return { hip, knee, ankle, side, active: false, outward: 0 };
    }

    const outward = Math.sin(theta); // +1 outside, -1 inside
    const forward = -Math.cos(theta); // -1 back, +1 front

    const lowKnees = this.form === 'low-knees';
    const feetTogether = this.form === 'feet-together';

    // Knee stays wide and high (thighs near parallel to surface) in ideal form
    const kneeBaseOut = lowKnees ? 34 : 74;
    const kneeBaseDrop = lowKnees ? 74 : 26;
    const knee = {
      x: hip.x + side * (kneeBaseOut + outward * (lowKnees ? 10 : 14)),
      y: hip.y + kneeBaseDrop + forward * 10
    };

    // Ankle traces a wide circular cone around the lower leg
    const sweepRadiusX = lowKnees ? 28 : feetTogether ? 34 : 58;
    const ankleCenterX = hip.x + side * (feetTogether ? 42 : lowKnees ? 36 : 74);
    const ankleBaseY = knee.y + (lowKnees ? 88 : 96);

    let ankleX = ankleCenterX + side * (outward * sweepRadiusX);
    if (feetTogether && outward < 0) {
      // Pinch close to midline on recovery
      ankleX = cx + side * 12;
    }

    // Power sweep (Outside -> Front -> Inside) presses lower; recovery (Back) tucks higher toward glute
    const powerPush = Math.max(0, forward * 0.7 + outward * 0.35);
    const recoveryLift = Math.max(0, -forward) * 32;
    const ankleY = ankleBaseY + powerPush * 26 - recoveryLift;

    return {
      hip,
      knee,
      ankle: { x: ankleX, y: ankleY },
      side,
      active: true,
      outward,
      forward
    };
  }

  drawLeg(ctx, leg, color, label, side, flexed) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Thigh
    ctx.strokeStyle = leg.active ? color : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(leg.hip.x, leg.hip.y);
    ctx.lineTo(leg.knee.x, leg.knee.y);
    ctx.stroke();

    // Shin
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(leg.knee.x, leg.knee.y);
    ctx.lineTo(leg.ankle.x, leg.ankle.y);
    ctx.stroke();

    // Foot (clearly articulated: FLEXED = wide flat horizontal paddle; POINTED = downward knife)
    const footLen = 28;
    let footEndX, footEndY;
    if (!leg.active) {
      footEndX = leg.ankle.x + side * 12;
      footEndY = leg.ankle.y + 18;
    } else if (flexed) {
      // Dorsiflexed & turned slightly outward — flat sole pushing water!
      footEndX = leg.ankle.x + side * footLen;
      footEndY = leg.ankle.y - 4;
    } else {
      // Plantarflexed (pointed downward)
      footEndX = leg.ankle.x + side * 9;
      footEndY = leg.ankle.y + footLen;
    }

    ctx.strokeStyle = flexed ? '#ffffff' : leg.active ? color : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = flexed ? 9 : 7;
    ctx.beginPath();
    ctx.moveTo(leg.ankle.x, leg.ankle.y);
    ctx.lineTo(footEndX, footEndY);
    ctx.stroke();

    // Joint markers
    [leg.hip, leg.knee, leg.ankle].forEach((pt, idx) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, idx === 1 ? 6 : 5, 0, TWO_PI);
      ctx.fillStyle = '#061826';
      ctx.fill();
      ctx.strokeStyle = leg.active ? '#ffffff' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Flex badge near foot when actively catching
    if (leg.active) {
      ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = flexed ? '#6ee7b7' : '#fca5a5';
      ctx.fillText(flexed ? 'FLEXED' : 'POINTED', leg.ankle.x + side * 14, leg.ankle.y + (flexed ? -20 : 42));
    }

    // Leg side label
    ctx.font = '700 11px JetBrains Mono, monospace';
    ctx.fillStyle = color;
    ctx.textAlign = side < 0 ? 'left' : 'right';
    ctx.fillText(label, side < 0 ? 14 : ctx.canvas.width - 14, ctx.canvas.height - 14);
    ctx.restore();
  }

  drawArms(ctx, cx, shoulderY) {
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

        // Subtle scull arc
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(handX - 14, handY + 9);
        ctx.quadraticCurveTo(handX, handY + 14, handX + 14, handY + 9);
        ctx.stroke();
        ctx.restore();
      } else {
        // Hands raised above water (water polo drill!)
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

  drawTrail(ctx, points, rgb) {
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

  drawLiftArrow(ctx, x, y, strength, color) {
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

  drawTopAndWaveView(rTheta, lTheta, forces) {
    const ctx = this.topCtx;
    const W = this.topCanvas.width;
    const H = this.topCanvas.height;
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = '#04131e';
    ctx.fillRect(0, 0, W, H);

    // Upper 62%: Bird's-Eye Top-Down Orbital Map (Swimmer's own perspective looking down)
    const mapH = Math.round(H * 0.62);
    const cy = mapH / 2 + 8;
    const leftCx = W * 0.255;
    const rightCx = W * 0.745;
    const rad = this.form === 'low-knees' ? 38 : this.form === 'feet-together' ? 44 : 54;

    // Header label
    ctx.save();
    ctx.fillStyle = '#9bc0d9';
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SWIMMER PERSPECTIVE (LOOKING DOWN) · FRONT ↑', W / 2, 20);
    ctx.restore();

    // Draw Left Foot Circle (CLOCKWISE) & Right Foot Circle (COUNTER-CLOCKWISE)
    this.drawOrbitCircle(ctx, leftCx, cy, rad, lTheta, '#fb923c', 'LEFT FOOT', 'CLOCKWISE ↻', -1);
    this.drawOrbitCircle(ctx, rightCx, cy, rad, rTheta, '#22d3ee', 'RIGHT FOOT', 'COUNTER-CW ↺', 1);

    // Divider line
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)';
    ctx.beginPath();
    ctx.moveTo(14, mapH + 6);
    ctx.lineTo(W - 14, mapH + 6);
    ctx.stroke();
    ctx.restore();

    // Lower 38%: Real-Time Hydrodynamic Lift Waveform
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

    // Buoyancy threshold dashed line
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

    // Plot Right lift, Left lift, and Total lift
    const plotSeries = (key, stroke, width, dash = []) => {
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      this.liftHistory.forEach((pt, idx) => {
        const x = padX + (idx / (this.maxHistory - 1)) * waveW;
        const val = Math.min(1.15, pt[key]) / 1.15;
        const y = waveBot - val * waveH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };

    plotSeries('rLift', 'rgba(34, 211, 238, 0.65)', 1.8);
    plotSeries('lLift', 'rgba(251, 146, 60, 0.65)', 1.8);
    plotSeries('total', '#ffffff', 2.8);
    ctx.restore();
  }

  drawOrbitCircle(ctx, cx, cy, r, theta, color, title, dirText, sideSign) {
    // sideSign = -1 for LEFT foot (outside is left: x - r, inside is right: x + r) -> CLOCKWISE
    // sideSign = +1 for RIGHT foot (outside is right: x + r, inside is left: x - r) -> COUNTER-CLOCKWISE
    ctx.save();

    // Base ring
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Power-sweep arc highlight (Outside -> Front -> Inside)
    // In screen coords: Back = +PI/2, Front = -PI/2
    // Left foot (sideSign = -1, CW): Outside = PI, Front = -PI/2, Inside = 0
    // Right foot (sideSign = +1, CCW): Outside = 0, Front = -PI/2, Inside = PI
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

    // 4 Quadrant labels (BACK, OUTSIDE, FRONT, INSIDE)
    ctx.font = '700 9.5px JetBrains Mono, monospace';
    ctx.fillStyle = '#9bc0d9';
    ctx.textAlign = 'center';
    ctx.fillText('FRONT', cx, cy - r - 9);
    ctx.fillText('BACK', cx, cy + r + 15);
    ctx.textAlign = sideSign < 0 ? 'right' : 'left';
    ctx.fillText('OUT', cx + sideSign * (r + 8), cy + 3);
    ctx.textAlign = sideSign < 0 ? 'left' : 'right';
    ctx.fillText('IN', cx - sideSign * (r + 8), cy + 3);

    // Center label
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = '700 10.5px JetBrains Mono, monospace';
    ctx.fillText(title, cx, cy - 3);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 9.5px JetBrains Mono, monospace';
    ctx.fillText(dirText, cx, cy + 12);

    // Active foot dot & direction arrow
    if (theta !== null) {
      // theta=0: Back (0, +r), theta=PI/2: Outside (sideSign*r, 0), theta=PI: Front (0, -r), theta=3PI/2: Inside (-sideSign*r, 0)
      const fx = cx + sideSign * Math.sin(theta) * r;
      const fy = cy + Math.cos(theta) * r;

      // Trailing arc glow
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

      // Dot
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
