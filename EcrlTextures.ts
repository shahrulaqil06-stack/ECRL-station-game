import * as THREE from 'three';
import type { BrakeNotch, PowerNotch } from '../physics/TrainPhysics';
/**
 * Draws the 5-petal Malaysian Hibiscus (Bunga Raya) ECRL Emblem onto a 2D canvas context.
 */
export function drawEcrlHibiscusEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  accentColor?: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5 - Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.16);
    ctx.bezierCurveTo(
      -radius * 0.44,
      radius * 0.36,
      -radius * 0.5,
      radius * 0.94,
      -radius * 0.08,
      radius
    );
    ctx.quadraticCurveTo(0, radius * 0.9, radius * 0.08, radius);
    ctx.bezierCurveTo(
      radius * 0.5,
      radius * 0.94,
      radius * 0.44,
      radius * 0.36,
      0,
      radius * 0.16
    );
    ctx.fill();
    ctx.restore();
  }
  // Center pistil / stamen accent
  ctx.beginPath();
  ctx.fillStyle = accentColor ?? color;
  ctx.arc(0, 0, radius * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
/**
 * Draws lush Malaysian floral batik / hibiscus pattern inside the currently clipped region.
 */
function drawBatikFloralPattern(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
