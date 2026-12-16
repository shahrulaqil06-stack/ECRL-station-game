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
  h: number
): void {
  ctx.save();
  const cols = Math.max(3, Math.ceil(w / 110));
  const rows = Math.max(2, Math.ceil(h / 95));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const fx = x0 + c * 105 + (r % 2 === 0 ? 0 : 52);
      const fy = y0 + r * 88;

      // Subtle cyan botanical vine swirls
      ctx.strokeStyle = 'rgba(43, 188, 238, 0.45)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fx + 24, fy + 16, 32, 0.2, Math.PI * 1.35);
      ctx.stroke();

      // Floral hibiscus blossom in electric cyan & deep navy
      drawEcrlHibiscusEmblem(
        ctx,
        fx,
        fy,
        30,
        (r + c) % 2 === 0 ? 'rgba(45, 194, 245, 0.72)' : 'rgba(9, 34, 72, 0.62)',
        'rgba(255, 255, 255, 0.45)'
      );

      // Small batik leaf petals
      ctx.fillStyle = 'rgba(56, 206, 252, 0.4)';
      for (let k = 0; k < 4; k++) {
        ctx.save();
        ctx.translate(fx + 42, fy + 34);
        ctx.rotate((k * Math.PI) / 2 + 0.4);
        ctx.beginPath();
        ctx.ellipse(12, 0, 10, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

/**
 * Draws the traditional Kelantan Wau Bulan silhouette motif seen on the ECRL head car wave livery.
 */
function drawWauBulanMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.32);
  ctx.scale(scale, scale);

  // Upper wing oval
  ctx.fillStyle = '#071b3d';
  ctx.strokeStyle = '#3ad0ff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(0, -14, 48, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner cyan floral cutout inside upper wing
  drawEcrlHibiscusEmblem(ctx, 0, -14, 17, '#2bc4f3', '#ffffff');

  // Lower crescent tail ("bulan")
  ctx.fillStyle = '#071b3d';
  ctx.beginPath();
  ctx.arc(0, 28, 34, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.arc(0, 18, 26, 0.82 * Math.PI, 0.18 * Math.PI, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Central spine
  ctx.strokeStyle = '#53d8ff';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -46);
  ctx.lineTo(0, 48);
  ctx.stroke();

  ctx.restore();
}

/**
 * Generates the side livery texture for the ECRL Locomotive / Head Car,
 * matching the official specification sheet (white hull, blue/cyan batik arch wave, Wau Bulan, ECRL logo, MY flag).
 * - On Left Wall (`rotation.y = -PI/2`): `u = 0` (`x = 0`) is `-Z` (FRONT NOSE) -> pass `noseAtLeftEdge = true`.
 * - On Right Wall (`rotation.y = +PI/2`): `u = 1` (`x = 2048`) is `-Z` (FRONT NOSE) -> pass `noseAtLeftEdge = false`.
 * Text (`ECRL`) is always rendered un-mirrored left-to-right!
 */
export function createHeadCarSideTexture(noseAtLeftEdge: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Helper mapping canonical x (where 0 = rear, 2048 = front nose) to actual canvas X
  const mapX = (cx: number) => (noseAtLeftEdge ? 2048 - cx : cx);

  // 1. Pure white metallic coach shell
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 512);
  bgGrad.addColorStop(0, '#eef3f9');
  bgGrad.addColorStop(0.14, '#ffffff');
  bgGrad.addColorStop(0.84, '#f8fafd');
  bgGrad.addColorStop(1, '#cfd7e3');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 2048, 512);

  // Upper roofline silver/grey equipment strip & cooling louvres near rear
  ctx.fillStyle = '#dce3ec';
  ctx.fillRect(0, 0, 2048, 48);
  ctx.fillStyle = '#526071';
  for (let i = 0; i < 14; i++) {
    const lx = noseAtLeftEdge ? 2048 - (180 + i * 32) - 22 : 180 + i * 32;
    ctx.fillRect(lx, 18, 22, 16);
  }

  // Lower dark steel-grey underframe skirt trim
  ctx.fillStyle = '#2d3642';
  ctx.fillRect(0, 468, 2048, 44);

  // 2. Sweeping Batik Wave Arch from Rear Window Band toward Front Nose
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(mapX(0), 175);
  ctx.lineTo(mapX(780), 175);
  ctx.bezierCurveTo(mapX(1060), 175, mapX(1180), 78, mapX(1430), 115);
  ctx.bezierCurveTo(mapX(1640), 148, mapX(1840), 315, mapX(2048), 455);
  ctx.lineTo(mapX(2048), 468);
  ctx.lineTo(mapX(1760), 468);
  ctx.bezierCurveTo(mapX(1550), 365, mapX(1410), 205, mapX(1210), 198);
  ctx.bezierCurveTo(mapX(1030), 192, mapX(910), 305, mapX(760), 305);
  ctx.lineTo(mapX(0), 305);
  ctx.closePath();

  const waveGrad = ctx.createLinearGradient(mapX(600), 90, mapX(2000), 450);
  waveGrad.addColorStop(0, '#103e7a');
  waveGrad.addColorStop(0.48, '#154e96');
  waveGrad.addColorStop(0.78, '#1b6dc1');
  waveGrad.addColorStop(1, '#0e3b75');
  ctx.fillStyle = waveGrad;
  ctx.fill();

  ctx.clip();
  const patStart = noseAtLeftEdge ? 0 : 680;
  drawBatikFloralPattern(ctx, patStart, 70, 1368, 400);
  drawWauBulanMotif(ctx, mapX(1655), 318, 1.42);
  ctx.restore();

  // Electric Cyan accent swoosh under the royal blue arch
  ctx.strokeStyle = '#29bae8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(mapX(0), 316);
  ctx.lineTo(mapX(765), 316);
  ctx.bezierCurveTo(mapX(925), 316, mapX(1040), 206, mapX(1212), 212);
  ctx.bezierCurveTo(mapX(1400), 218, mapX(1545), 375, mapX(1750), 466);
  ctx.stroke();

  // 3. Un-mirrored ECRL Emblem & Bold Typography centered under the sweeping arch
  const logoAnchorX = noseAtLeftEdge ? 2048 - 1245 : 980;
  drawEcrlHibiscusEmblem(ctx, logoAnchorX, 368, 34, '#1870c4', '#2bc2f2');
  ctx.fillStyle = '#124687';
  ctx.font = '800 64px "Plus Jakarta Sans", "Inter", Arial, sans-serif';
  ctx.fillText('ECRL', logoAnchorX + 46, 391);

  // 4. Malaysian Flag (Jalur Gemilang) near upper crew cabin
  const fx = noseAtLeftEdge ? 2048 - 1445 - 64 : 1445;
  const fy = 66;
  const fw = 64;
  const fh = 34;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(fx, fy, fw, fh);
  ctx.fillStyle = '#cc1126';
  for (let s = 0; s < 7; s++) {
    ctx.fillRect(fx, fy + s * (fh / 13) * 2, fw, fh / 13);
  }
  ctx.fillStyle = '#0b246a';
  ctx.fillRect(fx, fy, fw * 0.5, fh * 0.54);
  ctx.fillStyle = '#ffd100';
  ctx.beginPath();
  ctx.arc(fx + 14, fy + 9, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b246a';
  ctx.beginPath();
  ctx.arc(fx + 16.5, fy + 9, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd100';
  ctx.beginPath();
  ctx.arc(fx + 22, fy + 9, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // 5. Panoramic Tinted Passenger Windows along rear section
  for (let i = 0; i < 4; i++) {
    const ww = 114;
    const wh = 86;
    const rawWx = 175 + i * 145;
    const wx = noseAtLeftEdge ? 2048 - rawWx - ww : rawWx;
    const wy = 196;

    ctx.fillStyle = '#0b1522';
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, 12);
    ctx.fill();

    const glassGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    glassGrad.addColorStop(0, 'rgba(135, 198, 245, 0.34)');
    glassGrad.addColorStop(0.45, 'rgba(35, 65, 98, 0.12)');
    glassGrad.addColorStop(1, 'rgba(12, 22, 35, 0.5)');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.roundRect(wx + 3, wy + 3, ww - 6, wh - 6, 10);
    ctx.fill();
  }

  // 6. Crew Cabin Aerodynamic Side Windows (raked trapezoidal pair on forward flank)
  ctx.fillStyle = '#0d1724';
  ctx.beginPath();
  ctx.moveTo(mapX(1545), 118);
  ctx.lineTo(mapX(1665), 146);
  ctx.lineTo(mapX(1655), 218);
  ctx.lineTo(mapX(1538), 195);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(mapX(1682), 152);
  ctx.lineTo(mapX(1795), 198);
  ctx.lineTo(mapX(1772), 248);
  ctx.lineTo(mapX(1672), 222);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(160, 218, 255, 0.4)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 7. Crew Cab Access Door Seam Line
  ctx.strokeStyle = '#7e8c9d';
  ctx.lineWidth = 2.5;
  const doorX = noseAtLeftEdge ? 2048 - 1325 - 82 : 1325;
  ctx.strokeRect(doorX, 152, 82, 295);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates the side livery texture for intermediate ECRL Passenger Coaches (Gerabak),
 * with transparent window cutouts option if `punchTransparentWindows` is true (used for Coach 2 Passenger View!).
 */
export function createCoachSideTexture(
  coachNumber: number,
  punchTransparentWindows = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Pure white coach shell
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 512);
  bgGrad.addColorStop(0, '#edf2f8');
  bgGrad.addColorStop(0.14, '#ffffff');
  bgGrad.addColorStop(0.84, '#f8fafd');
  bgGrad.addColorStop(1, '#cfd7e3');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 2048, 512);

  // Upper roofline trim & lower dark steel skirt
  ctx.fillStyle = '#dce3ec';
  ctx.fillRect(0, 0, 2048, 46);
  ctx.fillStyle = '#2d3642';
  ctx.fillRect(0, 468, 2048, 44);

  // Continuous Deep Royal Blue Window Band + End Batik Wave Flourish (matching Ref Image 1 "GERABAK / PASSENGER COACHES")
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 172);
  ctx.lineTo(2048, 172);
  ctx.lineTo(2048, 305);
  ctx.lineTo(540, 305);
  ctx.bezierCurveTo(380, 305, 265, 420, 95, 468);
  ctx.lineTo(0, 468);
  ctx.closePath();

  const bandGrad = ctx.createLinearGradient(0, 172, 600, 460);
  bandGrad.addColorStop(0, '#16529c');
  bandGrad.addColorStop(0.6, '#124382');
  bandGrad.addColorStop(1, '#0f3b74');
  ctx.fillStyle = bandGrad;
  ctx.fill();

  ctx.clip();
  drawBatikFloralPattern(ctx, 0, 170, 540, 300);
  ctx.restore();

  // Electric Cyan lower accent stripe
  ctx.strokeStyle = '#29bae8';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(118, 466);
  ctx.bezierCurveTo(282, 415, 392, 316, 545, 316);
  ctx.lineTo(2048, 316);
  ctx.stroke();

  // ECRL Logo & Coach Designation
  drawEcrlHibiscusEmblem(ctx, 520, 376, 26, '#1870c4', '#2bc2f2');
  ctx.fillStyle = '#124687';
  ctx.font = '800 50px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.fillText('ECRL', 558, 394);

  ctx.fillStyle = '#5a697d';
  ctx.font = '600 22px "Inter", Arial, sans-serif';
  ctx.fillText(`COACH 0${coachNumber} • KELAS EKONOMI`, 1540, 386);

  // 8 Panoramic Windows along the coach (leaving door bays at x: 115..235 and x: 1815..1935)
  for (let i = 0; i < 8; i++) {
    const wx = 310 + i * 182;
    const wy = 194;
    const ww = 136;
    const wh = 90;

    if (punchTransparentWindows) {
      // Clear alpha for real 3D look-through glass in Passenger View coach!
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 12);
      ctx.fill();
      ctx.restore();

      // Subtle window rubber gasket frame
      ctx.strokeStyle = '#09111c';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 12);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0b1522';
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 12);
      ctx.fill();

      const glassGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      glassGrad.addColorStop(0, 'rgba(135, 198, 245, 0.34)');
      glassGrad.addColorStop(0.5, 'rgba(35, 65, 98, 0.14)');
      glassGrad.addColorStop(1, 'rgba(10, 18, 30, 0.55)');
      ctx.fillStyle = glassGrad;
      ctx.beginPath();
      ctx.roundRect(wx + 3, wy + 3, ww - 6, wh - 6, 10);
      ctx.fill();
    }
  }

  // Electronic LED destination indicator above doors
  ctx.fillStyle = '#09111b';
  ctx.fillRect(310, 146, 210, 20);
  ctx.fillStyle = '#38d6ff';
  ctx.font = '700 13px monospace';
  ctx.fillText('ECRL EXPRESS • 160', 322, 161);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates top-down planar UV texture for the sculpted 3D aerodynamic nose cone:
 * Deep Royal Blue central hood + Electric Cyan trim + Pure White lower cheeks + dark raked windshield + white ECRL nose emblem.
 * UV convention: u = lateral (0 left .. 0.5 center .. 1 right), v = longitudinal (0 rear roof join .. 1 nose tip).
 */
export function createNoseConeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Base white aerodynamic cheeks
  ctx.fillStyle = '#f6f9fd';
  ctx.fillRect(0, 0, 1024, 1024);

  // Lower nose tip grey skirt / coupler hatch at v > 0.91
  ctx.fillStyle = '#cfd7e2';
  ctx.fillRect(0, 935, 1024, 89);

  // Electric Cyan outer hood border tapering toward nose tip
  ctx.fillStyle = '#29bae8';
  ctx.beginPath();
  ctx.moveTo(215, 0);
  ctx.bezierCurveTo(235, 360, 295, 720, 355, 905);
  ctx.quadraticCurveTo(512, 955, 669, 905);
  ctx.bezierCurveTo(729, 720, 789, 360, 809, 0);
  ctx.closePath();
  ctx.fill();

  // Deep Royal Blue central hood
  const hoodGrad = ctx.createLinearGradient(512, 0, 512, 920);
  hoodGrad.addColorStop(0, '#0f3c78');
  hoodGrad.addColorStop(0.55, '#13498f');
  hoodGrad.addColorStop(1, '#1757a8');
  ctx.fillStyle = hoodGrad;
  ctx.beginPath();
  ctx.moveTo(232, 0);
  ctx.bezierCurveTo(252, 360, 310, 715, 368, 892);
  ctx.quadraticCurveTo(512, 940, 656, 892);
  ctx.bezierCurveTo(714, 715, 772, 360, 792, 0);
  ctx.closePath();
  ctx.fill();

  // Raked Dark Windshield surround & tinted glass (v: 0.14 .. 0.54)
  ctx.fillStyle = '#111924';
  ctx.beginPath();
  ctx.moveTo(285, 125);
  ctx.bezierCurveTo(295, 290, 325, 455, 355, 545);
  ctx.quadraticCurveTo(512, 582, 669, 545);
  ctx.bezierCurveTo(699, 455, 729, 290, 739, 125);
  ctx.quadraticCurveTo(512, 105, 285, 125);
  ctx.closePath();
  ctx.fill();

  // Tinted windshield glass pane with subtle sky gradient reflection
  const wsGrad = ctx.createLinearGradient(320, 150, 690, 520);
  wsGrad.addColorStop(0, '#1e354f');
  wsGrad.addColorStop(0.45, '#0e1b2a');
  wsGrad.addColorStop(0.8, '#1a334d');
  wsGrad.addColorStop(1, '#0b131e');
  ctx.fillStyle = wsGrad;
  ctx.beginPath();
  ctx.moveTo(312, 158);
  ctx.bezierCurveTo(322, 295, 345, 435, 372, 508);
  ctx.quadraticCurveTo(512, 538, 652, 508);
  ctx.bezierCurveTo(679, 435, 702, 295, 712, 158);
  ctx.quadraticCurveTo(512, 142, 312, 158);
  ctx.closePath();
  ctx.fill();

  // Top LED destination display inside upper windshield header
  ctx.fillStyle = '#070d14';
  ctx.fillRect(422, 165, 180, 26);
  ctx.fillStyle = '#4be0ff';
  ctx.font = '700 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ECRL EXPRESS', 512, 184);

  // Twin windshield wiper blades
  ctx.strokeStyle = '#1b222c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(430, 505);
  ctx.lineTo(395, 250);
  ctx.moveTo(594, 505);
  ctx.lineTo(555, 250);
  ctx.stroke();

  // Authentic White Hibiscus Emblem & "ECRL" Wordmark on the Blue Nose Cone Hood (v ~ 0.72)
  drawEcrlHibiscusEmblem(ctx, 512, 705, 46, '#ffffff', '#29bae8');
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ECRL', 512, 795);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates the Turquoise/Cyan & ECRL Blue Batik seat upholstery texture matching Reference Image 2 & 4.
 */
export function createSeatBatikTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2a85b5');
  grad.addColorStop(0.5, '#2173a1');
  grad.addColorStop(1, '#195a85');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle woven fabric grain
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < 256; y += 4) {
    ctx.fillRect(0, y, 256, 1);
  }

  // Cyan hibiscus batik motifs
  drawEcrlHibiscusEmblem(ctx, 64, 72, 34, 'rgba(92, 214, 248, 0.42)', 'rgba(255,255,255,0.35)');
  drawEcrlHibiscusEmblem(ctx, 192, 72, 34, 'rgba(92, 214, 248, 0.42)', 'rgba(255,255,255,0.35)');
  drawEcrlHibiscusEmblem(ctx, 128, 184, 38, 'rgba(92, 214, 248, 0.45)', 'rgba(255,255,255,0.35)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates the White Cotton Headrest Cover texture with the blue ECRL logo (Reference Image 2 & 4).
 */
export function createHeadrestTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(0, 0, 256, 128);

  // Stitching border
  ctx.strokeStyle = '#d3dce8';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 112);

  drawEcrlHibiscusEmblem(ctx, 76, 64, 20, '#1658a8', '#29bae8');
  ctx.fillStyle = '#124687';
  ctx.font = '800 32px "Inter", Arial, sans-serif';
  ctx.fillText('ECRL', 104, 75);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dynamic 3D Driver Cab Multi-Function Display (MFD) CanvasTexture rendered directly on the 3D cab dashboard.
 */
export class DriverCabDisplay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  private lastSignature = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.update(0, 160, 0, 3, false, 'CLOSED', 'Wakaf Bharu', 5600);
  }

  public update(
    speedKmh: number,
    limitKmh: number,
    power: PowerNotch,
    brake: BrakeNotch,
    eb: boolean,
    doorStatus: string,
    nextStation: string,
    distMetres: number
  ): void {
    const roundedSpeed = Math.round(speedKmh);
    const roundedDist = Math.round(distMetres / 10) * 10;
    const sig = `${roundedSpeed}|${limitKmh}|${power}|${brake}|${eb}|${doorStatus}|${nextStation}|${roundedDist}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const ctx = this.ctx;
    ctx.fillStyle = '#07111e';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle header bar
    ctx.fillStyle = '#0f2540';
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillStyle = '#38d2ff';
    ctx.font = '700 15px monospace';
    ctx.fillText('ECRL TCMS • CABIN DISPLAY', 14, 22);
    ctx.fillStyle = '#9bb6d4';
    ctx.fillText(`LIMIT ${limitKmh} KM/H`, 365, 22);

    // Digital Speed Readout
    const overspeed = speedKmh > limitKmh + 0.8;
    ctx.fillStyle = overspeed ? '#ff4d5e' : '#ffffff';
    ctx.font = '800 78px "Inter", monospace';
    ctx.fillText(String(roundedSpeed).padStart(3, '0'), 24, 132);
    ctx.font = '600 20px monospace';
    ctx.fillStyle = '#6db8e8';
    ctx.fillText('KM/H', 175, 130);

    // Speed bar
    ctx.fillStyle = '#132842';
    ctx.fillRect(24, 152, 210, 16);
    const pct = Math.min(1, speedKmh / 165);
    ctx.fillStyle = overspeed ? '#ff4757' : '#26c6f8';
    ctx.fillRect(24, 152, 210 * pct, 16);

    // Traction / Brake Notch pill
    const notchLabel = eb ? 'EB' : brake > 0 ? `B${brake}` : power > 0 ? `P${power}` : 'N';
    ctx.fillStyle = eb ? '#d92638' : brake > 0 ? '#e08b1b' : power > 0 ? '#159e68' : '#263a52';
    ctx.beginPath();
    ctx.roundRect(262, 54, 96, 62, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px monospace';
    ctx.fillText(notchLabel, 286, 98);

    // Door indicator
    const doorsClosed = doorStatus === 'CLOSED';
    ctx.fillStyle = doorsClosed ? '#123d2e' : '#5e2418';
    ctx.beginPath();
    ctx.roundRect(372, 54, 124, 62, 10);
    ctx.fill();
    ctx.fillStyle = doorsClosed ? '#3bf09c' : '#ff9f43';
    ctx.font = '700 15px monospace';
    ctx.fillText('DOORS', 386, 77);
    ctx.font = '800 18px monospace';
    ctx.fillText(doorStatus, 386, 102);

    // Next Station & Distance
    ctx.fillStyle = '#10233b';
    ctx.beginPath();
    ctx.roundRect(24, 184, 472, 56, 8);
    ctx.fill();
    ctx.fillStyle = '#7ec8f2';
    ctx.font = '600 15px sans-serif';
    ctx.fillText(`NEXT: ${nextStation.toUpperCase()}`, 38, 207);

    const distStr =
      distMetres >= 1000
        ? `${(distMetres / 1000).toFixed(2)} km`
        : `${Math.max(0, Math.round(distMetres))} m`;
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px monospace';
    ctx.fillText(distStr, 355, 222);

    this.texture.needsUpdate = true;
  }
}
