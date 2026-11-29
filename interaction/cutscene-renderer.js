// Lightweight Monochrome-Green Vector Cutscene Renderer for Rokid AIUI & Browser Preview
// Uses only verified AIUI CanvasRenderingContext2D primitives (no shadowBlur, no 3D CSS, ~20-22fps).
// Covers:
// 1. Warp / Black-Hole Tunnel transit animation (screen === 'travel')
// 2. Unowned Planet Colonization Landing / Abort CG (screen === 'battle', kind === 'colonize')
// 3. Faction-Occupied Planet Orbital Assault CG (screen === 'battle', kind === 'battle')

const FULL_TURN = Math.PI * 2;
const GREEN = '#40ff5e';
const GREEN_72 = 'rgba(64, 255, 94, 0.72)';
const GREEN_48 = 'rgba(64, 255, 94, 0.48)';
const GREEN_24 = 'rgba(64, 255, 94, 0.24)';
const GREEN_12 = 'rgba(64, 255, 94, 0.12)';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutCubic(t) {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

function setDash(ctx, pattern) {
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(pattern);
  }
}

function drawEllipseSafe(ctx, cx, cy, rx, ry, rotation, start = 0, end = FULL_TURN) {
  if (typeof ctx.ellipse === 'function') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), rotation, start, end);
    ctx.stroke();
    return;
  }
  const steps = 28;
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = lerp(start, end, i / steps);
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    const px = cx + lx * cosR - ly * sinR;
    const py = cy + lx * sinR + ly * cosR;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawShipWedge(ctx, x, y, size, angle = 0, bright = true) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pt = (lx, ly) => [x + lx * cos - ly * sin, y + lx * sin + ly * cos];
  const nose = pt(size, 0);
  const topWing = pt(-size * 0.72, -size * 0.56);
  const tail = pt(-size * 0.36, 0);
  const botWing = pt(-size * 0.72, size * 0.56);

  ctx.strokeStyle = bright ? GREEN : GREEN_72;
  ctx.lineWidth = bright ? 1.5 : 1.1;
  ctx.beginPath();
  ctx.moveTo(nose[0], nose[1]);
  ctx.lineTo(topWing[0], topWing[1]);
  ctx.lineTo(tail[0], tail[1]);
  ctx.lineTo(botWing[0], botWing[1]);
  ctx.closePath();
  ctx.stroke();
}

function drawPlanetWireframe(ctx, cx, cy, radius, spinRad = 0, solidRing = false) {
  // Planet body outline
  ctx.strokeStyle = GREEN_72;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, FULL_TURN);
  ctx.stroke();

  // Subtle dark tint fill to anchor horizon
  ctx.fillStyle = GREEN_12;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, FULL_TURN);
  ctx.fill();

  // Equator & meridian wireframes
  ctx.strokeStyle = GREEN_24;
  ctx.lineWidth = 1;
  drawEllipseSafe(ctx, cx, cy, radius, radius * 0.32, -0.18);
  const meridianRx = Math.max(4, Math.abs(Math.cos(spinRad)) * radius * 0.78);
  drawEllipseSafe(ctx, cx, cy, meridianRx, radius, 0);

  if (solidRing) {
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 1.8;
    setDash(ctx, []);
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 12, 0, FULL_TURN);
    ctx.stroke();
  }
}

function drawPolygonRing(ctx, cx, cy, radius, sides, rotation) {
  ctx.beginPath();
  for (let i = 0; i <= sides; i += 1) {
    const a = rotation + (i / sides) * FULL_TURN;
    const px = cx + Math.cos(a) * radius;
    const py = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawImpactBurst(ctx, x, y, radius, alpha = 1) {
  if (radius <= 1 || alpha <= 0.05) return;
  ctx.strokeStyle = `rgba(64, 255, 94, ${clamp(alpha, 0, 1).toFixed(2)})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, FULL_TURN);
  ctx.stroke();

  const inner = radius * 0.45;
  const outer = radius * 1.35;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    ctx.stroke();
  }
}

// 1. Black-Hole / Wormhole Warp Tunnel Animation (Travel Screen)
export function drawWarpTunnel(ctx, width, height, elapsedMs, progressRatio = 0) {
  if (!ctx) return;
  const w = Math.max(120, Number(width) || 456);
  const h = Math.max(80, Number(height) || 140);
  const t = Math.max(0, Number(elapsedMs) || 0) / 1000;
  const progress = clamp(Number(progressRatio) || 0, 0, 1);

  ctx.clearRect(0, 0, w, h);
  setDash(ctx, []);

  const cx = w * 0.5;
  const cy = h * 0.48;
  const maxR = Math.hypot(w * 0.52, h * 0.58);
  const horizonR = Math.min(w, h) * 0.14;

  // Expanding gravitational lensing rings
  const ringCount = 6;
  for (let i = 0; i < ringCount; i += 1) {
    const phase = (t * 0.72 + i / ringCount) % 1;
    const curved = phase * phase;
    const r = lerp(horizonR * 0.9, maxR, curved);
    const alpha = clamp(Math.sin(phase * Math.PI) * 0.62, 0.06, 0.62);
    ctx.strokeStyle = `rgba(64, 255, 94, ${alpha.toFixed(2)})`;
    ctx.lineWidth = phase > 0.65 ? 1.4 : 1;
    drawEllipseSafe(ctx, cx, cy, r * 1.18, r * 0.68, Math.sin(t * 0.4) * 0.06);
  }

  // Radial hyperspace starlight streaks accelerating outward from event horizon
  const streakCount = 18;
  for (let i = 0; i < streakCount; i += 1) {
    const baseAngle = (i / streakCount) * FULL_TURN + Math.sin(t * 0.5 + i) * 0.04;
    const speed = 0.85 + (i % 3) * 0.25;
    const phase = (t * speed + i * 0.19) % 1;
    const r0 = lerp(horizonR * 1.1, maxR * 0.85, phase * phase);
    const len = lerp(6, 36, phase);
    const r1 = Math.min(maxR, r0 + len);
    const alpha = clamp(0.18 + phase * 0.72, 0.15, 0.92);

    ctx.strokeStyle = `rgba(64, 255, 94, ${alpha.toFixed(2)})`;
    ctx.lineWidth = phase > 0.6 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(baseAngle) * r0, cy + Math.sin(baseAngle) * r0 * 0.68);
    ctx.lineTo(cx + Math.cos(baseAngle) * r1, cy + Math.sin(baseAngle) * r1 * 0.68);
    ctx.stroke();
  }

  // Tilted black-hole accretion disk (spinning dashed rings)
  ctx.strokeStyle = GREEN_72;
  ctx.lineWidth = 1.4;
  setDash(ctx, [14, 7]);
  drawEllipseSafe(ctx, cx, cy, horizonR * 2.55, horizonR * 0.82, -0.22 + Math.sin(t * 1.1) * 0.04, t * 2.2, t * 2.2 + Math.PI * 1.6);
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 1.2;
  setDash(ctx, [8, 6]);
  drawEllipseSafe(ctx, cx, cy, horizonR * 1.85, horizonR * 0.56, 0.18, -t * 2.8, -t * 2.8 + Math.PI * 1.4);
  setDash(ctx, []);

  // Black-hole singularity core & glowing photon ring
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, horizonR, 0, FULL_TURN);
  ctx.fill();

  const pulse = 1 + Math.sin(t * 4.5) * 0.08;
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, horizonR * pulse, 0, FULL_TURN);
  ctx.stroke();

  // Transit completion arc around outer aperture
  const gaugeR = horizonR * 1.38;
  ctx.strokeStyle = GREEN_24;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, gaugeR, 0, FULL_TURN);
  ctx.stroke();

  if (progress > 0) {
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, gaugeR, -Math.PI / 2, -Math.PI / 2 + FULL_TURN * progress);
    ctx.stroke();
  }

  // Flagship chevron cruising into the wormhole throat
  const shipBob = Math.sin(t * 5.2) * 2.5;
  const shipX = cx + Math.sin(t * 2.4) * 5;
  const shipY = h * 0.82 + shipBob;
  drawShipWedge(ctx, shipX, shipY, 9, -Math.PI / 2, true);

  // Twin engine wake streaks
  ctx.strokeStyle = GREEN_48;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(shipX - 4, shipY + 6);
  ctx.lineTo(shipX - 8, h - 4);
  ctx.moveTo(shipX + 4, shipY + 6);
  ctx.lineTo(shipX + 8, h - 4);
  ctx.stroke();

  ctx.flush?.();
}

// 2. Unowned Colony Occupation / Landing CG (Colonize Success or Forced Colonize Failure)
export function drawColonizeCutscene(ctx, width, height, progressRatio = 0, meta = {}) {
  if (!ctx) return;
  const w = Math.max(160, Number(width) || 456);
  const h = Math.max(100, Number(height) || 176);
  const p = clamp(Number(progressRatio) || 0, 0, 1);
  const won = meta.won !== false;

  ctx.clearRect(0, 0, w, h);
  setDash(ctx, []);

  // Sparse background star dots
  ctx.fillStyle = GREEN_24;
  const stars = [
    [0.08, 0.16], [0.18, 0.78], [0.32, 0.22], [0.46, 0.84],
    [0.62, 0.14], [0.88, 0.2], [0.92, 0.76], [0.26, 0.52],
  ];
  for (let i = 0; i < stars.length; i += 1) {
    ctx.fillRect(w * stars[i][0], h * stars[i][1], 2, 2);
  }

  const px = w * 0.70;
  const py = h * 0.52;
  const pr = Math.min(w, h) * 0.25;

  // Target unowned planet
  const ringLocked = won && p >= 0.72;
  drawPlanetWireframe(ctx, px, py, pr, p * 2.2, ringLocked);

  // Outer orbit ring: dotted while unowned, transforms to solid on takeover
  if (!ringLocked) {
    ctx.strokeStyle = GREEN_48;
    ctx.lineWidth = 1.2;
    setDash(ctx, [4, 5]);
    ctx.beginPath();
    ctx.arc(px, py, pr + 12, 0, FULL_TURN);
    ctx.stroke();
    setDash(ctx, []);
  }

  // Orbital descent corridor arc
  const startX = w * 0.14;
  const startY = h * 0.24;
  const landX = px - pr * 0.82;
  const landY = py - pr * 0.36;

  ctx.strokeStyle = GREEN_24;
  ctx.lineWidth = 1;
  setDash(ctx, [5, 5]);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(w * 0.42, h * 0.14, landX, landY);
  } else {
    ctx.lineTo(landX, landY);
  }
  ctx.stroke();
  setDash(ctx, []);

  // Landing zone bracket on surface
  ctx.strokeStyle = GREEN_72;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(landX, landY, 6, 0, FULL_TURN);
  ctx.stroke();

  if (won) {
    // Phase 1 (0..0.46): Colonization ark fleet descends to landing site
    const descentT = easeOutCubic(clamp(p / 0.46, 0, 1));
    const shipCount = 3;
    for (let i = 0; i < shipCount; i += 1) {
      const st = clamp(descentT - i * 0.1, 0, 1);
      if (st <= 0 || p > 0.62) continue;
      const inv = 1 - st;
      const sx = inv * inv * startX + 2 * inv * st * (w * 0.42) + st * st * landX;
      const sy = inv * inv * startY + 2 * inv * st * (h * 0.14) + st * st * landY + (i - 1) * 7 * (1 - st);
      drawShipWedge(ctx, sx, sy, i === 0 ? 8 : 6, 0.22, i === 0);
    }

    // Phase 2 (0.44..0.78): Touchdown flare + colony spire rises + beacon pulses
    if (p >= 0.44) {
      const deployT = easeOutCubic(clamp((p - 0.44) / 0.30, 0, 1));
      const spireH = lerp(2, 22, deployT);
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(landX, landY);
      ctx.lineTo(landX - spireH * 0.72, landY - spireH * 0.56);
      ctx.stroke();

      // Spire beacon head
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.arc(landX - spireH * 0.72, landY - spireH * 0.56, 2.6, 0, FULL_TURN);
      ctx.fill();

      // Expanding telemetry beacon pulses across the planet
      for (let k = 0; k < 2; k += 1) {
        const wave = ((p - 0.44) * 2.2 + k * 0.45) % 1;
        const wr = lerp(6, pr * 1.75, wave);
        const alpha = clamp(1 - wave, 0.08, 0.85);
        ctx.strokeStyle = `rgba(64, 255, 94, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(landX, landY, wr, 0, FULL_TURN);
        ctx.stroke();
      }
    }

    // Phase 3 (0.72..1.0): Solid orbital takeover pulse
    if (p >= 0.72) {
      const lockT = easeOutCubic(clamp((p - 0.72) / 0.28, 0, 1));
      const sweepR = lerp(pr + 12, pr + 28, lockT);
      ctx.strokeStyle = `rgba(64, 255, 94, ${(1 - lockT * 0.7).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, sweepR, 0, FULL_TURN);
      ctx.stroke();
    }
  } else {
    // Forced Colonization Failure: descent disrupted -> storm impacts -> abort retreat
    const approachT = easeOutCubic(clamp(p / 0.40, 0, 1));
    const abortT = easeOutCubic(clamp((p - 0.46) / 0.54, 0, 1));

    const shipCount = 3;
    for (let i = 0; i < shipCount; i += 1) {
      let sx;
      let sy;
      let angle = 0.2;
      if (p < 0.46) {
        const st = clamp(approachT - i * 0.08, 0, 1);
        sx = lerp(startX, w * 0.48, st);
        sy = lerp(startY + i * 16, py - 18 + i * 14, st);
      } else {
        sx = lerp(w * 0.48, w * 0.08 - i * 14, abortT);
        sy = lerp(py - 18 + i * 14, h * 0.74 + (i - 1) * 16, abortT);
        angle = Math.PI - 0.35;
      }
      drawShipWedge(ctx, sx, sy, i === 0 ? 7.5 : 5.5, angle, i === 0);
    }

    // Atmospheric interference shockwaves & debris impacts during mid phase
    if (p >= 0.34 && p <= 0.80) {
      const burstT = clamp((p - 0.34) / 0.46, 0, 1);
      drawImpactBurst(ctx, w * 0.48, py - 8, lerp(4, 24, burstT), 1 - burstT * 0.7);
      drawImpactBurst(ctx, w * 0.42, py + 12, lerp(2, 18, clamp(burstT * 1.2 - 0.15, 0, 1)), 0.85 - burstT * 0.6);
    }

    // Dashed warning cross over planet on abort
    if (p >= 0.55) {
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 1.8;
      setDash(ctx, [4, 3]);
      ctx.beginPath();
      ctx.moveTo(px - 16, py - 16);
      ctx.lineTo(px + 16, py + 16);
      ctx.moveTo(px + 16, py - 16);
      ctx.lineTo(px - 16, py + 16);
      ctx.stroke();
      setDash(ctx, []);
    }
  }

  ctx.flush?.();
}

// 3. Company-Occupied Colony Assault Battle CG (Victory / Stalemate / Defeat)
export function drawBattleCutscene(ctx, width, height, progressRatio = 0, meta = {}) {
  if (!ctx) return;
  const w = Math.max(160, Number(width) || 456);
  const h = Math.max(100, Number(height) || 176);
  const p = clamp(Number(progressRatio) || 0, 0, 1);
  const cgType = meta.cgType || 'stalemate';
  const won = Boolean(meta.won);
  const faction = meta.originOwner || 'starCore';

  ctx.clearRect(0, 0, w, h);
  setDash(ctx, []);

  // Background starfield points
  ctx.fillStyle = GREEN_24;
  const stars = [
    [0.06, 0.18], [0.15, 0.82], [0.28, 0.14], [0.42, 0.88],
    [0.54, 0.18], [0.85, 0.14], [0.94, 0.82], [0.36, 0.44],
  ];
  for (let i = 0; i < stars.length; i += 1) {
    ctx.fillRect(w * stars[i][0], h * stars[i][1], 2, 2);
  }

  const px = w * 0.76;
  const py = h * 0.50;
  const pr = Math.min(w, h) * 0.24;

  // Target faction planet
  const captured = won && p >= 0.76;
  drawPlanetWireframe(ctx, px, py, pr, p * 2.8, captured);

  // Faction orbital defense ring (intact until broken on victory)
  const defenseIntact = !won || p < 0.72;
  if (defenseIntact) {
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 1.5;
    if (faction === 'heavyWall') {
      setDash(ctx, [8, 4]);
      drawPolygonRing(ctx, px, py, pr + 14, 6, p * 1.4);
      setDash(ctx, []);
    } else {
      setDash(ctx, [6, 5]);
      ctx.beginPath();
      ctx.arc(px, py, pr + 13, p * 1.8, p * 1.8 + FULL_TURN * 0.85);
      ctx.stroke();
      setDash(ctx, []);
    }
  } else {
    // Defense ring shattering shards expanding outward
    const shatterT = easeOutCubic(clamp((p - 0.72) / 0.28, 0, 1));
    ctx.strokeStyle = `rgba(64, 255, 94, ${(1 - shatterT * 0.8).toFixed(2)})`;
    ctx.lineWidth = 1.5;
    for (let s = 0; s < 6; s += 1) {
      const a0 = (s / 6) * FULL_TURN + shatterT * 0.5;
      const sr = pr + 14 + shatterT * 24;
      ctx.beginPath();
      ctx.arc(px, py, sr, a0, a0 + 0.38);
      ctx.stroke();
    }
  }

  // Player fleet formation positions across phases
  const enterT = easeOutCubic(clamp(p / 0.26, 0, 1));
  const lateT = easeOutCubic(clamp((p - 0.68) / 0.32, 0, 1));
  let fleetBaseX = lerp(w * 0.08, w * 0.28, enterT);
  if (won) {
    fleetBaseX += lerp(0, w * 0.14, lateT);
  } else {
    fleetBaseX -= lerp(0, w * 0.22, lateT);
  }

  const playerOffsets = [
    [16, 0, 8.5, true],
    [0, -24, 6.5, false],
    [0, 24, 6.5, false],
    [-18, -42, 5.5, false],
    [-18, 42, 5.5, false],
  ];

  const fleetAngle = !won && p >= 0.70 ? Math.PI : 0;
  for (let i = 0; i < playerOffsets.length; i += 1) {
    const [ox, oy, size, isLead] = playerOffsets[i];
    const jitter = Math.sin(p * 26 + i * 1.9) * 2.2;
    const sx = fleetBaseX + ox;
    const sy = py + oy + jitter;
    drawShipWedge(ctx, sx, sy, size, fleetAngle, isLead);
  }

  // Enemy orbital defender drones
  const enemyOffsets = [
    [-pr - 20, -24],
    [-pr - 26, 0],
    [-pr - 20, 24],
  ];
  if (defenseIntact) {
    for (let i = 0; i < enemyOffsets.length; i += 1) {
      const ex = px + enemyOffsets[i][0];
      const ey = py + enemyOffsets[i][1] + Math.cos(p * 22 + i * 2.1) * 2;
      drawShipWedge(ctx, ex, ey, 5.5, Math.PI, false);
    }
  }

  // Phase 1 (0..0.30): Target lock reticle snapping around planet
  if (p < 0.32) {
    const lockT = easeOutCubic(p / 0.30);
    const br = lerp(pr + 34, pr + 18, lockT);
    ctx.strokeStyle = GREEN_72;
    ctx.lineWidth = 1.2;
    const c = 8;
    const corners = [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const [dx, dy] = corners[i];
      const bx = px + dx * br;
      const by = py + dy * br;
      ctx.beginPath();
      ctx.moveTo(bx - dx * c, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by - dy * c);
      ctx.stroke();
    }
  }

  // Phase 2 (0.26..0.76): Laser fire exchange & orbital impacts
  if (p >= 0.26 && p <= 0.78) {
    const combatT = clamp((p - 0.26) / 0.52, 0, 1);

    // Player laser volleys (stronger on victory/stalemate, weaker on defeat)
    const playerVolleys = cgType === 'victory' ? 5 : cgType === 'defeat' ? 2 : 4;
    for (let i = 0; i < playerVolleys; i += 1) {
      const bp = (combatT * 3.4 + i * 0.27) % 1;
      const startX = fleetBaseX + 20;
      const startY = py + (i - (playerVolleys - 1) / 2) * 16;
      const endX = px - pr - 6;
      const endY = py + (i - (playerVolleys - 1) / 2) * 10;
      const hx = lerp(startX, endX, bp);
      const hy = lerp(startY, endY, bp);
      const tx = lerp(startX, endX, Math.max(0, bp - 0.22));
      const ty = lerp(startY, endY, Math.max(0, bp - 0.22));

      ctx.strokeStyle = GREEN;
      ctx.lineWidth = cgType === 'victory' ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      if (bp > 0.82) {
        drawImpactBurst(ctx, endX, endY, (bp - 0.82) * 70, 1 - (bp - 0.82) * 4);
      }
    }

    // Enemy counter-fire volleys (stronger on defeat/stalemate)
    const enemyVolleys = cgType === 'defeat' ? 5 : cgType === 'victory' ? 2 : 4;
    for (let i = 0; i < enemyVolleys; i += 1) {
      const bp = (combatT * 3.1 + i * 0.31 + 0.14) % 1;
      const startX = px - pr - 16;
      const startY = py + (i - (enemyVolleys - 1) / 2) * 14;
      const endX = fleetBaseX + 10;
      const endY = py + (i - (enemyVolleys - 1) / 2) * 18;
      const hx = lerp(startX, endX, bp);
      const hy = lerp(startY, endY, bp);
      const tx = lerp(startX, endX, Math.max(0, bp - 0.20));
      const ty = lerp(startY, endY, Math.max(0, bp - 0.20));

      ctx.strokeStyle = cgType === 'defeat' ? GREEN : GREEN_72;
      ctx.lineWidth = cgType === 'defeat' ? 2 : 1.3;
      setDash(ctx, [6, 3]);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      setDash(ctx, []);

      if (bp > 0.80) {
        drawImpactBurst(ctx, endX, endY, (bp - 0.80) * 65, 1 - (bp - 0.80) * 4);
      }
    }
  }

  // Phase 3 (0.74..1.0): Victory takeover pulse OR Defeat warning marker
  if (p >= 0.74) {
    const endT = easeOutCubic(clamp((p - 0.74) / 0.26, 0, 1));
    if (won) {
      const waveR = lerp(pr + 8, pr + 32, endT);
      ctx.strokeStyle = `rgba(64, 255, 94, ${(1 - endT * 0.75).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, waveR, 0, FULL_TURN);
      ctx.stroke();
    } else {
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 1.6;
      setDash(ctx, [4, 3]);
      drawPolygonRing(ctx, px, py, pr + 20, 4, Math.PI / 4);
      setDash(ctx, []);
    }
  }

  ctx.flush?.();
}

export function drawCutsceneFrame(ctx, width, height, mode, elapsedMs, durationMs, meta = {}) {
  const safeDuration = Math.max(500, Number(durationMs) || 4000);
  const progress = clamp((Number(elapsedMs) || 0) / safeDuration, 0, 1);
  if (mode === 'travel') {
    drawWarpTunnel(ctx, width, height, elapsedMs, meta.progressRatio ?? progress);
    return;
  }
  if (mode === 'colonize') {
    drawColonizeCutscene(ctx, width, height, progress, meta);
    return;
  }
  drawBattleCutscene(ctx, width, height, progress, meta);
}

export class CutscenePlayer {
  constructor(options = {}) {
    this.frameMs = Math.max(33, Number(options.frameMs) || 48); // ~20-22fps lightweight cadence
    this.timer = null;
    this.active = false;
    this.ctx = null;
    this.width = 456;
    this.height = 176;
  }

  start(config = {}) {
    this.stop();
    this.active = true;
    this.width = Number(config.width) || 456;
    this.height = Number(config.height) || 176;
    const mode = config.mode || 'battle';
    const startedAt = Number(config.startedAt) || Date.now();
    const durationMs = Number(config.durationMs) || 4200;
    const getContext = config.getContext;
    const getMeta = typeof config.getMeta === 'function' ? config.getMeta : () => (config.meta || {});

    const mountTimeoutMs = 1200;
    const tick = () => {
      if (!this.active) return;
      const elapsed = Math.max(0, Date.now() - startedAt);
      if (!this.ctx && typeof getContext === 'function') {
        try {
          this.ctx = getContext() || null;
        } catch {
          this.ctx = null;
        }
      }
      if (!this.ctx) {
        if (elapsed >= mountTimeoutMs) {
          this.stop();
        }
        return;
      }
      drawCutsceneFrame(this.ctx, this.width, this.height, mode, elapsed, durationMs, getMeta());
      if (mode !== 'travel' && elapsed >= durationMs) {
        this.stop();
      }
    };

    tick();
    if (this.active && (this.ctx || typeof getContext === 'function')) {
      this.timer = setInterval(tick, this.frameMs);
    }
  }

  stop() {
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      try {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.ctx.flush?.();
      } catch {
        // Canvas may already be detached.
      }
      this.ctx = null;
    }
  }
}
