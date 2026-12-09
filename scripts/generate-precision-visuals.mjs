import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT_DIR, "public", "visuals");

function createProjector(cx, cy, scale) {
  const cos30 = Math.cos(Math.PI / 6);
  const sin30 = 0.5;
  return (x, y, z) => ({
    px: +(cx + (x - z) * cos30 * scale).toFixed(2),
    py: +(cy + ((x + z) * sin30 - y) * scale).toFixed(2),
    depth: x + z - y * 0.2,
  });
}

function pts(list) {
  return list.map((p) => `${p.px},${p.py}`).join(" ");
}

function isoBox(proj, [x0, y0, z0], [x1, y1, z1], style) {
  const p000 = proj(x0, y0, z0);
  const p100 = proj(x1, y0, z0);
  const p101 = proj(x1, y0, z1);
  const p001 = proj(x0, y0, z1);
  const p010 = proj(x0, y1, z0);
  const p110 = proj(x1, y1, z0);
  const p111 = proj(x1, y1, z1);
  const p011 = proj(x0, y1, z1);

  const topFace = pts([p010, p110, p111, p011]);
  const leftFace = pts([p011, p111, p101, p001]);
  const rightFace = pts([p110, p100, p101, p111]);

  const stroke = style.stroke ?? "none";
  const sw = style.strokeWidth ?? 1;
  const op = style.opacity ?? 1;

  let inner = "";
  if (style.glass) {
    const rearStroke = style.rearStroke;
    inner += `
      <line x1="${p010.px}" y1="${p010.py}" x2="${p000.px}" y2="${p000.py}" stroke="${rearStroke}" stroke-width="0.9" stroke-dasharray="2 2" opacity="0.55" />
      <line x1="${p000.px}" y1="${p000.py}" x2="${p100.px}" y2="${p100.py}" stroke="${rearStroke}" stroke-width="0.9" opacity="0.45" />
      <line x1="${p000.px}" y1="${p000.py}" x2="${p001.px}" y2="${p001.py}" stroke="${rearStroke}" stroke-width="0.9" opacity="0.45" />
      <polygon points="${pts([p010, p111, p101])}" fill="${style.causticFill}" opacity="0.22" />
    `;
  }

  let shadow = "";
  if (style.shadowY !== undefined) {
    const sy = style.shadowY;
    const dx = (y1 - sy) * 0.42;
    const dz = (y1 - sy) * 0.28;
    const s0 = proj(x0 + dx * 0.25, sy, z0 + dz * 0.25);
    const s1 = proj(x1 + dx, sy, z0 + dz * 0.35);
    const s2 = proj(x1 + dx, sy, z1 + dz);
    const s3 = proj(x0 + dx * 0.35, sy, z1 + dz);
    shadow = `<polygon points="${pts([s0, s1, s2, s3])}" fill="${style.shadowColor}" filter="url(#softShadow)" />`;
  }

  const ridge = style.ridgeColor
    ? `<polyline points="${pts([p011, p111, p110])}" fill="none" stroke="${style.ridgeColor}" stroke-width="${sw * 1.15}" stroke-linecap="round" stroke-linejoin="round" />
       <line x1="${p111.px}" y1="${p111.py}" x2="${p101.px}" y2="${p101.py}" stroke="${style.ridgeColor}" stroke-width="${sw}" opacity="0.75" />`
    : "";

  return `
    <g opacity="${op}">
      ${shadow}
      ${inner}
      <polygon points="${leftFace}" fill="${style.left}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />
      <polygon points="${rightFace}" fill="${style.right}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />
      <polygon points="${topFace}" fill="${style.top}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />
      ${ridge}
    </g>
  `;
}

function isoPyramid(proj, [cx, y0, cz], radius, height, style) {
  const apex = proj(cx, y0 + height, cz);
  const pN = proj(cx - radius, y0, cz - radius);
  const pE = proj(cx + radius, y0, cz - radius);
  const pS = proj(cx + radius, y0, cz + radius);
  const pW = proj(cx - radius, y0, cz + radius);

  return `
    <g>
      <polygon points="${pts([apex, pN, pW])}" fill="${style.rearLeft}" opacity="0.45" />
      <polygon points="${pts([apex, pN, pE])}" fill="${style.rearRight}" opacity="0.45" />
      <line x1="${apex.px}" y1="${apex.py}" x2="${pN.px}" y2="${pN.py}" stroke="${style.rearStroke}" stroke-width="0.9" stroke-dasharray="2.5 2.5" opacity="0.6" />
      <polygon points="${pts([apex, pW, pS])}" fill="${style.frontLeft}" stroke="${style.stroke}" stroke-width="1.15" stroke-linejoin="round" />
      <polygon points="${pts([apex, pS, pE])}" fill="${style.frontRight}" stroke="${style.stroke}" stroke-width="1.15" stroke-linejoin="round" />
      <line x1="${apex.px}" y1="${apex.py}" x2="${pS.px}" y2="${pS.py}" stroke="${style.ridgeColor}" stroke-width="1.5" stroke-linecap="round" />
    </g>
  `;
}

function isoCylinder(proj, [cx, y0, cz], rOuter, rInner, height, style, teeth = 0) {
  const segs = teeth > 0 ? teeth * 2 : 56;
  const topOuter = [];
  const botOuter = [];
  const topInner = [];

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const rad = teeth > 0 ? rOuter + (i % 2 === 0 ? style.toothDepth ?? 0.05 : -0.02) : rOuter;
    const x = cx + Math.cos(a) * rad;
    const z = cz + Math.sin(a) * rad;
    topOuter.push(proj(x, y0 + height, z));
    botOuter.push(proj(x, y0, z));
    if (rInner > 0) {
      topInner.push(proj(cx + Math.cos(a) * rInner, y0 + height, cz + Math.sin(a) * rInner));
    }
  }

  let sideWalls = "";
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    const aMid = ((i + 0.5) / segs) * Math.PI * 2;
    const facing = Math.cos(aMid) + Math.sin(aMid);
    if (facing > -0.15) {
      const shade = Math.cos(aMid - Math.PI * 0.25);
      const fill = shade > 0.35 ? style.sideBright : style.sideDark;
      sideWalls += `<polygon points="${pts([topOuter[i], topOuter[next], botOuter[next], botOuter[i]])}" fill="${fill}" stroke="${fill}" stroke-width="0.45" />`;
    }
  }

  let innerWall = "";
  if (rInner > 0) {
    const botInner = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      botInner.push(proj(cx + Math.cos(a) * rInner, y0, cz + Math.sin(a) * rInner));
    }
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      const aMid = ((i + 0.5) / segs) * Math.PI * 2;
      const facing = Math.cos(aMid) + Math.sin(aMid);
      if (facing < 0.25) {
        innerWall += `<polygon points="${pts([topInner[i], topInner[next], botInner[next], botInner[i]])}" fill="${style.innerWall}" stroke="${style.innerWall}" stroke-width="0.4" />`;
      }
    }
  }

  const outerPath = `M ${topOuter.map((p) => `${p.px},${p.py}`).join(" L ")} Z`;
  const innerPath =
    rInner > 0
      ? ` M ${[...topInner].reverse().map((p) => `${p.px},${p.py}`).join(" L ")} Z`
      : "";

  return `
    <g>
      ${sideWalls}
      ${innerWall}
      <path d="${outerPath}${innerPath}" fill="${style.top}" fill-rule="evenodd" stroke="${style.stroke}" stroke-width="${style.strokeWidth ?? 1}" stroke-linejoin="round" />
    </g>
  `;
}

function isoVernierTicks(proj, start, end, steps, tickVec, color, majorColor) {
  let out = "";
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = start[0] + (end[0] - start[0]) * t;
    const y = start[1] + (end[1] - start[1]) * t;
    const z = start[2] + (end[2] - start[2]) * t;
    const isMajor = i % 5 === 0;
    const scale = isMajor ? 1.0 : 0.55;
    const p0 = proj(x, y, z);
    const p1 = proj(
      x + tickVec[0] * scale,
      y + tickVec[1] * scale,
      z + tickVec[2] * scale,
    );
    out += `<line x1="${p0.px}" y1="${p0.py}" x2="${p1.px}" y2="${p1.py}" stroke="${isMajor ? majorColor : color}" stroke-width="${isMajor ? 1.25 : 0.8}" stroke-linecap="round" />`;
  }
  return out;
}

function isoLaser(proj, a, b, coreColor, glowColor, width = 2.0) {
  const pA = proj(...a);
  const pB = proj(...b);
  return `
    <g>
      <line x1="${pA.px}" y1="${pA.py}" x2="${pB.px}" y2="${pB.py}" stroke="${glowColor}" stroke-width="${width * 4.2}" stroke-linecap="round" filter="url(#laserBloom)" opacity="0.72" />
      <line x1="${pA.px}" y1="${pA.py}" x2="${pB.px}" y2="${pB.py}" stroke="${glowColor}" stroke-width="${width * 1.9}" stroke-linecap="round" opacity="0.85" />
      <line x1="${pA.px}" y1="${pA.py}" x2="${pB.px}" y2="${pB.py}" stroke="${coreColor}" stroke-width="${width * 0.85}" stroke-linecap="round" />
    </g>
  `;
}

function getPalette(isLight) {
  if (isLight) {
    return {
      bg: "#f6f8fc",
      bgOuter: "#f7f9fc",
      gridLine: "rgba(29, 78, 216, 0.085)",
      gridSub: "rgba(15, 23, 42, 0.045)",
      shadowColor: "rgba(15, 23, 42, 0.10)",
      basePlate: {
        top: "url(#plateTop)",
        left: "#dce3ef",
        right: "#cfd8e8",
        stroke: "#c3cde0",
        ridgeColor: "#ffffff",
      },
      metalBlock: {
        top: "url(#metalTop)",
        left: "#dfe5f0",
        right: "#cdd6e6",
        stroke: "#b9c5da",
        ridgeColor: "#ffffff",
        shadowY: 0.0,
        shadowColor: "rgba(15, 23, 42, 0.11)",
      },
      railBlock: {
        top: "url(#railTop)",
        left: "#d4dceb",
        right: "#c2cde0",
        stroke: "#aebcd4",
        ridgeColor: "#ffffff",
      },
      glass: {
        top: "url(#glassTop)",
        left: "rgba(219, 234, 254, 0.56)",
        right: "rgba(191, 219, 254, 0.44)",
        stroke: "rgba(37, 99, 235, 0.42)",
        rearStroke: "rgba(29, 78, 216, 0.35)",
        causticFill: "#60a5fa",
        ridgeColor: "rgba(255, 255, 255, 0.96)",
        glass: true,
        shadowY: 0.0,
        shadowColor: "rgba(29, 78, 216, 0.11)",
      },
      pyramid: {
        rearLeft: "rgba(191, 219, 254, 0.42)",
        rearRight: "rgba(147, 197, 253, 0.35)",
        frontLeft: "url(#glassTop)",
        frontRight: "rgba(191, 219, 254, 0.62)",
        stroke: "rgba(29, 78, 216, 0.52)",
        rearStroke: "rgba(29, 78, 216, 0.35)",
        ridgeColor: "#ffffff",
      },
      cylMetal: {
        top: "url(#railTop)",
        sideBright: "#e4eaf4",
        sideDark: "#c2cde0",
        innerWall: "#b0bdd3",
        stroke: "#aebcd4",
      },
      cylDark: {
        top: "#d7e0ee",
        sideBright: "#cfd9ea",
        sideDark: "#b5c2d8",
        innerWall: "#9fb0cb",
        stroke: "#a3b3cc",
      },
      tickMinor: "rgba(30, 58, 138, 0.38)",
      tickMajor: "rgba(29, 78, 216, 0.78)",
      laserCore: "#ffffff",
      laserGlow: "#1d4ed8",
      emeraldCore: "#ecfdf5",
      emeraldGlow: "#059669",
      defs: `
        <linearGradient id="plateTop" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fbfcfe" />
          <stop offset="55%" stop-color="#f0f4fa" />
          <stop offset="100%" stop-color="#e5ebf5" />
        </linearGradient>
        <linearGradient id="metalTop" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="100%" stop-color="#e6ecf6" />
        </linearGradient>
        <linearGradient id="railTop" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#e2e8f3" />
          <stop offset="50%" stop-color="#f8fafd" />
          <stop offset="100%" stop-color="#dce4f1" />
        </linearGradient>
        <linearGradient id="glassTop" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.88)" />
          <stop offset="55%" stop-color="rgba(219,234,254,0.62)" />
          <stop offset="100%" stop-color="rgba(147,197,253,0.48)" />
        </linearGradient>
      `,
    };
  }

  return {
    bg: "#0d1018",
    bgOuter: "#0c0f17",
    gridLine: "rgba(96, 165, 250, 0.12)",
    gridSub: "rgba(255, 255, 255, 0.045)",
    shadowColor: "rgba(0, 0, 0, 0.52)",
    basePlate: {
      top: "url(#plateTop)",
      left: "#10141f",
      right: "#0b0e16",
      stroke: "#232b3d",
      ridgeColor: "rgba(148, 163, 184, 0.35)",
    },
    metalBlock: {
      top: "url(#metalTop)",
      left: "#161c2a",
      right: "#101420",
      stroke: "#2a344a",
      ridgeColor: "rgba(191, 219, 254, 0.40)",
      shadowY: 0.0,
      shadowColor: "rgba(0, 0, 0, 0.55)",
    },
    railBlock: {
      top: "url(#railTop)",
      left: "#252e42",
      right: "#192030",
      stroke: "#3b4763",
      ridgeColor: "rgba(226, 232, 240, 0.52)",
    },
    glass: {
      top: "url(#glassTop)",
      left: "rgba(37, 99, 235, 0.22)",
      right: "rgba(29, 78, 216, 0.16)",
      stroke: "rgba(96, 165, 250, 0.62)",
      rearStroke: "rgba(96, 165, 250, 0.32)",
      causticFill: "#60a5fa",
      ridgeColor: "rgba(219, 234, 254, 0.88)",
      glass: true,
      shadowY: 0.0,
      shadowColor: "rgba(2, 6, 23, 0.52)",
    },
    pyramid: {
      rearLeft: "rgba(37, 99, 235, 0.22)",
      rearRight: "rgba(29, 78, 216, 0.18)",
      frontLeft: "url(#glassTop)",
      frontRight: "rgba(59, 130, 246, 0.28)",
      stroke: "rgba(147, 197, 253, 0.72)",
      rearStroke: "rgba(96, 165, 250, 0.36)",
      ridgeColor: "#eff6ff",
    },
    cylMetal: {
      top: "url(#railTop)",
      sideBright: "#333f58",
      sideDark: "#1a2130",
      innerWall: "#111622",
      stroke: "#475574",
    },
    cylDark: {
      top: "#1b2233",
      sideBright: "#232c41",
      sideDark: "#121724",
      innerWall: "#0b0e17",
      stroke: "#303c56",
    },
    tickMinor: "rgba(203, 213, 225, 0.34)",
    tickMajor: "rgba(147, 197, 253, 0.82)",
    laserCore: "#e0f2fe",
    laserGlow: "#3b82f6",
    emeraldCore: "#d1fae5",
    emeraldGlow: "#10b981",
    defs: `
      <linearGradient id="plateTop" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#181e2d" />
        <stop offset="55%" stop-color="#121723" />
        <stop offset="100%" stop-color="#0d111a" />
      </linearGradient>
      <linearGradient id="metalTop" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#263046" />
        <stop offset="100%" stop-color="#171d2c" />
      </linearGradient>
      <linearGradient id="railTop" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#2b354d" />
        <stop offset="50%" stop-color="#465473" />
        <stop offset="100%" stop-color="#263045" />
      </linearGradient>
      <linearGradient id="glassTop" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="rgba(191,219,254,0.48)" />
        <stop offset="50%" stop-color="rgba(59,130,246,0.24)" />
        <stop offset="100%" stop-color="rgba(30,64,175,0.22)" />
      </linearGradient>
    `,
  };
}

function wrapSvg(width, height, pal, bodyContent, maskRadius = 0.92) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      ${pal.defs}
      <filter id="laserBloom" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="7" />
      </filter>
      <filter id="softShadow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="8" />
      </filter>
      <radialGradient id="edgeVignette" cx="52%" cy="50%" r="${Math.round(maskRadius * 60)}%">
        <stop offset="58%" stop-color="${pal.bgOuter}" stop-opacity="0" />
        <stop offset="100%" stop-color="${pal.bgOuter}" stop-opacity="1" />
      </radialGradient>
      <radialGradient id="ambientPool" cx="52%" cy="48%" r="48%">
        <stop offset="0%" stop-color="${pal.laserGlow}" stop-opacity="${pal.bg === "#0d1018" ? "0.14" : "0.07"}" />
        <stop offset="100%" stop-color="${pal.laserGlow}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="${pal.bgOuter}" />
    <rect width="${width}" height="${height}" fill="url(#ambientPool)" />
    ${bodyContent}
    <rect width="${width}" height="${height}" fill="url(#edgeVignette)" />
  </svg>`;
}

function buildHeroSvg(isLight) {
  const W = 1440;
  const H = 900;
  const pal = getPalette(isLight);
  const proj = createProjector(W * 0.53, H * 0.52, 138);

  let layers = "";

  for (let g = -5; g <= 5; g += 0.5) {
    const isMajor = Number.isInteger(g);
    const col = isMajor ? pal.gridLine : pal.gridSub;
    const a1 = proj(g, -0.22, -5.2);
    const a2 = proj(g, -0.22, 5.2);
    const b1 = proj(-5.2, -0.22, g);
    const b2 = proj(5.2, -0.22, g);
    layers += `<line x1="${a1.px}" y1="${a1.py}" x2="${a2.px}" y2="${a2.py}" stroke="${col}" stroke-width="${isMajor ? 1.0 : 0.65}" />`;
    layers += `<line x1="${b1.px}" y1="${b1.py}" x2="${b2.px}" y2="${b2.py}" stroke="${col}" stroke-width="${isMajor ? 1.0 : 0.65}" />`;
  }

  layers += isoBox(proj, [-2.65, -0.26, -2.65], [2.65, -0.10, 2.65], pal.basePlate);
  layers += isoBox(proj, [-2.48, -0.10, -2.48], [2.48, 0.0, 2.48], pal.basePlate);

  for (let g = -2.0; g <= 2.0; g += 0.8) {
    const a1 = proj(g, 0.002, -2.35);
    const a2 = proj(g, 0.002, 2.35);
    const b1 = proj(-2.35, 0.002, g);
    const b2 = proj(2.35, 0.002, g);
    layers += `<line x1="${a1.px}" y1="${a1.py}" x2="${a2.px}" y2="${a2.py}" stroke="${pal.gridLine}" stroke-width="1.2" />`;
    layers += `<line x1="${b1.px}" y1="${b1.py}" x2="${b2.px}" y2="${b2.py}" stroke="${pal.gridLine}" stroke-width="1.2" />`;
  }
  for (let sx = -1.6; sx <= 1.61; sx += 0.8) {
    for (let sz = -1.6; sz <= 1.61; sz += 0.8) {
      const c = proj(sx + 0.4, 0.004, sz + 0.4);
      if (Math.abs(sx + 0.4) < 2.0 && Math.abs(sz + 0.4) < 2.0) {
        layers += `<ellipse cx="${c.px}" cy="${c.py}" rx="3.4" ry="2.0" fill="none" stroke="${pal.tickMinor}" stroke-width="0.9" />`;
      }
    }
  }

  const items = [];

  items.push({
    d: -2.25,
    svg:
      isoBox(proj, [-2.36, 0.0, -1.82], [-2.06, 0.11, 1.82], pal.railBlock) +
      isoVernierTicks(proj, [-2.10, 0.112, -1.65], [-2.10, 0.112, 1.65], 40, [0.16, 0, 0], pal.tickMinor, pal.tickMajor),
  });
  items.push({
    d: -2.25,
    svg:
      isoBox(proj, [-1.82, 0.0, -2.36], [1.82, 0.11, -2.06], pal.railBlock) +
      isoVernierTicks(proj, [-1.65, 0.112, -2.10], [1.65, 0.112, -2.10], 40, [0, 0, 0.16], pal.tickMinor, pal.tickMajor),
  });
  items.push({
    d: 2.25,
    svg:
      isoBox(proj, [2.06, 0.0, -1.82], [2.36, 0.11, 1.82], pal.railBlock) +
      isoVernierTicks(proj, [2.10, 0.112, -1.65], [2.10, 0.112, 1.65], 40, [0.18, 0, 0], pal.tickMinor, pal.tickMajor),
  });
  items.push({
    d: 2.25,
    svg:
      isoBox(proj, [-1.82, 0.0, 2.06], [1.82, 0.11, 2.36], pal.railBlock) +
      isoVernierTicks(proj, [-1.65, 0.112, 2.10], [1.65, 0.112, 2.10], 40, [0, 0, 0.18], pal.tickMinor, pal.tickMajor),
  });

  for (const cx of [-2.18, 2.18]) {
    for (const cz of [-2.18, 2.18]) {
      items.push({
        d: cx + cz,
        svg:
          isoBox(proj, [cx - 0.25, 0.0, cz - 0.25], [cx + 0.25, 0.19, cz + 0.25], pal.metalBlock) +
          isoCylinder(proj, [cx, 0.19, cz], 0.09, 0.03, 0.05, pal.cylMetal),
      });
    }
  }

  items.push({
    d: -2.7,
    svg:
      isoBox(proj, [-1.65, 0.0, -1.65], [-1.05, 0.44, -1.05], pal.metalBlock) +
      isoCylinder(proj, [-1.35, 0.44, -1.35], 0.14, 0.0, 0.10, pal.cylMetal),
  });

  items.push({
    d: -0.9,
    svg:
      isoLaser(proj, [-2.0, 0.26, -2.0], [0.0, 0.26, 0.0], pal.laserCore, pal.laserGlow, 2.1) +
      isoLaser(proj, [-2.0, 0.26, 2.0], [0.0, 0.26, 0.0], pal.laserCore, pal.laserGlow, 2.1) +
      isoLaser(proj, [-1.6, 0.26, -0.95], [0.95, 0.26, -0.95], pal.laserCore, pal.laserGlow, 1.7) +
      isoLaser(proj, [-0.95, 0.26, -1.6], [-0.95, 0.26, 0.95], pal.laserCore, pal.laserGlow, 1.7),
  });
  items.push({
    d: 0.3,
    svg:
      isoLaser(proj, [0.0, 0.26, 0.0], [2.0, 0.26, 2.0], pal.laserCore, pal.laserGlow, 2.2) +
      isoLaser(proj, [0.0, 0.26, 0.0], [2.0, 0.26, -2.0], pal.laserCore, pal.laserGlow, 2.1) +
      isoLaser(proj, [-0.95, 0.26, 0.95], [1.6, 0.26, 0.95], pal.laserCore, pal.laserGlow, 1.8) +
      isoLaser(proj, [0.95, 0.26, -0.95], [0.95, 0.26, 1.6], pal.laserCore, pal.laserGlow, 1.8),
  });

  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.95, 0.95]) {
      items.push({
        d: sx + sz,
        svg:
          isoBox(proj, [sx - 0.34, 0.0, sz - 0.34], [sx + 0.34, 0.08, sz + 0.34], pal.metalBlock) +
          isoBox(proj, [sx - 0.27, 0.08, sz - 0.27], [sx + 0.27, 0.54, sz + 0.27], pal.glass),
      });
    }
  }

  items.push({
    d: 0.0,
    svg:
      isoBox(proj, [-0.52, 0.0, -0.52], [0.52, 0.09, 0.52], pal.metalBlock) +
      isoCylinder(proj, [0, 0.09, 0], 0.44, 0.34, 0.04, pal.cylMetal) +
      isoPyramid(proj, [0, 0.13, 0], 0.38, 0.62, pal.pyramid),
  });

  const ledPos = proj(-0.82, 0.29, 0.16);
  items.push({
    d: -0.95,
    svg:
      isoBox(proj, [-1.32, 0.0, -0.34], [-0.62, 0.27, 0.34], pal.metalBlock) +
      isoBox(proj, [-1.26, 0.27, -0.28], [-0.68, 0.31, -0.06], pal.railBlock) +
      isoBox(proj, [-1.26, 0.27, 0.06], [-0.68, 0.31, 0.28], pal.railBlock) +
      `<circle cx="${ledPos.px}" cy="${ledPos.py}" r="9" fill="${pal.emeraldGlow}" filter="url(#laserBloom)" opacity="0.85" />` +
      `<ellipse cx="${ledPos.px}" cy="${ledPos.py}" rx="4.6" ry="3.0" fill="${pal.emeraldGlow}" />` +
      `<ellipse cx="${ledPos.px}" cy="${ledPos.py}" rx="2.2" ry="1.4" fill="${pal.emeraldCore}" />`,
  });

  items.push({
    d: -0.95,
    svg:
      isoBox(proj, [-0.32, 0.0, -1.28], [0.32, 0.36, -0.64], pal.metalBlock) +
      isoCylinder(proj, [0, 0.36, -0.96], 0.12, 0.04, 0.07, pal.cylMetal),
  });
  items.push({
    d: 0.95,
    svg:
      isoBox(proj, [0.64, 0.0, -0.32], [1.28, 0.42, 0.32], pal.metalBlock) +
      isoCylinder(proj, [0.96, 0.42, 0], 0.15, 0.05, 0.08, pal.cylMetal),
  });
  items.push({
    d: 0.95,
    svg:
      isoBox(proj, [-0.32, 0.0, 0.66], [0.32, 0.08, 1.26], pal.metalBlock) +
      isoBox(proj, [-0.26, 0.08, 0.88], [0.26, 0.48, 1.04], pal.glass),
  });

  items.push({
    d: -0.67,
    svg:
      isoBox(proj, [-1.76, 0.0, 0.72], [-1.48, 0.07, 1.18], pal.metalBlock) +
      isoBox(proj, [-1.67, 0.07, 0.78], [-1.57, 0.46, 1.12], pal.glass),
  });
  items.push({
    d: 0.67,
    svg:
      isoBox(proj, [1.48, 0.0, -1.18], [1.76, 0.07, -0.72], pal.metalBlock) +
      isoBox(proj, [1.57, 0.07, -1.12], [1.67, 0.46, -0.78], pal.glass),
  });
  items.push({
    d: 2.57,
    svg:
      isoBox(proj, [1.42, 0.0, 0.74], [1.78, 0.36, 1.16], pal.metalBlock) +
      isoBox(proj, [0.74, 0.0, 1.42], [1.16, 0.36, 1.78], pal.metalBlock),
  });

  items.sort((a, b) => a.d - b.d);
  layers += items.map((it) => it.svg).join("\n");

  return wrapSvg(W, H, pal, layers, 0.90);
}

function buildLineageSvg(isLight) {
  const W = 960;
  const H = 560;
  const pal = getPalette(isLight);
  const proj = createProjector(W * 0.5, H * 0.67, 118);

  let layers = "";
  for (let g = -4; g <= 4; g += 1) {
    const a1 = proj(g, -0.1, -4);
    const a2 = proj(g, -0.1, 4);
    const b1 = proj(-4, -0.1, g);
    const b2 = proj(4, -0.1, g);
    layers += `<line x1="${a1.px}" y1="${a1.py}" x2="${a2.px}" y2="${a2.py}" stroke="${pal.gridLine}" stroke-width="0.9" />`;
    layers += `<line x1="${b1.px}" y1="${b1.py}" x2="${b2.px}" y2="${b2.py}" stroke="${pal.gridLine}" stroke-width="0.9" />`;
  }

  layers += isoBox(proj, [-1.52, -0.10, -1.52], [1.52, 0.06, 1.52], pal.basePlate);
  layers += isoBox(proj, [-1.28, 0.06, -1.28], [1.28, 0.20, 1.28], pal.railBlock);
  layers += isoBox(proj, [-1.04, 0.20, -1.04], [1.04, 0.32, 1.04], pal.metalBlock);
  layers += isoVernierTicks(proj, [-1.22, 0.202, 1.24], [1.22, 0.202, 1.24], 24, [0, 0, -0.14], pal.tickMinor, pal.tickMajor);
  layers += isoVernierTicks(proj, [1.24, 0.202, -1.22], [1.24, 0.202, 1.22], 24, [-0.14, 0, 0], pal.tickMinor, pal.tickMajor);

  const heights = [0.56, 1.04, 1.52];
  for (let i = 0; i < heights.length; i++) {
    const y = heights[i];
    const prevTop = i === 0 ? 0.32 : heights[i - 1] + 0.16;
    for (const [px, pz] of [
      [-0.78, -0.78],
      [-0.78, 0.78],
      [0.78, -0.78],
      [0.78, 0.78],
    ]) {
      layers += isoCylinder(proj, [px, prevTop, pz], 0.045, 0.0, y - prevTop, pal.cylMetal);
    }
    layers += isoLaser(proj, [0, prevTop, 0], [0, y + 0.08, 0], pal.laserCore, pal.laserGlow, 2.6);
    layers += isoBox(proj, [-0.98, y, -0.98], [0.98, y + 0.16, 0.98], {
      ...pal.glass,
      shadowY: undefined,
    });
    layers += isoLaser(proj, [-0.88, y + 0.165, 0], [0.88, y + 0.165, 0], pal.laserCore, pal.laserGlow, 1.4);
    layers += isoLaser(proj, [0, y + 0.165, -0.88], [0, y + 0.165, 0.88], pal.laserCore, pal.laserGlow, 1.4);
    layers += isoBox(proj, [-0.20, y + 0.16, -0.20], [0.20, y + 0.22, 0.20], pal.glass);
  }

  layers += isoLaser(proj, [0, 1.74, 0], [0, 2.48, 0], pal.laserCore, pal.laserGlow, 2.8);

  return wrapSvg(W, H, pal, layers, 0.88);
}

function buildEvalSvg(isLight) {
  const W = 960;
  const H = 560;
  const pal = getPalette(isLight);
  const proj = createProjector(W * 0.5, H * 0.60, 114);

  let layers = "";
  for (let g = -4; g <= 4; g += 1) {
    const a1 = proj(g, -0.08, -4);
    const a2 = proj(g, -0.08, 4);
    const b1 = proj(-4, -0.08, g);
    const b2 = proj(4, -0.08, g);
    layers += `<line x1="${a1.px}" y1="${a1.py}" x2="${a2.px}" y2="${a2.py}" stroke="${pal.gridLine}" stroke-width="0.9" />`;
    layers += `<line x1="${b1.px}" y1="${b1.py}" x2="${b2.px}" y2="${b2.py}" stroke="${pal.gridLine}" stroke-width="0.9" />`;
  }

  layers += isoBox(proj, [-1.58, -0.08, -1.58], [1.58, 0.10, 1.58], pal.basePlate);
  layers += isoVernierTicks(proj, [-1.42, 0.102, 1.48], [1.42, 0.102, 1.48], 28, [0, 0, -0.15], pal.tickMinor, pal.tickMajor);
  layers += isoVernierTicks(proj, [1.48, 0.102, -1.42], [1.48, 0.102, 1.42], 28, [-0.15, 0, 0], pal.tickMinor, pal.tickMajor);

  layers += isoCylinder(proj, [0, 0.10, 0], 0.82, 0.62, 0.10, pal.cylMetal);
  layers += isoCylinder(proj, [0, 0.12, 0], 0.54, 0.0, 0.08, {
    top: "url(#glassTop)",
    sideBright: pal.glass.left,
    sideDark: pal.glass.right,
    innerWall: pal.glass.right,
    stroke: pal.glass.stroke,
  });

  const items = [];
  for (const [mx, mz] of [
    [-1.08, 0],
    [0, -1.08],
    [1.08, 0],
    [0, 1.08],
  ]) {
    const isX = Math.abs(mx) > 0;
    items.push({
      d: mx + mz,
      svg:
        isoBox(
          proj,
          [mx - (isX ? 0.16 : 0.36), 0.10, mz - (isX ? 0.36 : 0.16)],
          [mx + (isX ? 0.16 : 0.36), 0.24, mz + (isX ? 0.36 : 0.16)],
          pal.metalBlock,
        ) +
        isoBox(
          proj,
          [mx - (isX ? 0.07 : 0.30), 0.24, mz - (isX ? 0.30 : 0.07)],
          [mx + (isX ? 0.07 : 0.30), 0.84, mz + (isX ? 0.30 : 0.07)],
          pal.glass,
        ),
    });
  }

  items.push({
    d: 0,
    svg:
      isoLaser(proj, [-1.05, 0.52, 0], [1.05, 0.52, 0], pal.laserCore, pal.laserGlow, 2.0) +
      isoLaser(proj, [0, 0.52, -1.05], [0, 0.52, 1.05], pal.laserCore, pal.laserGlow, 2.0),
  });

  const centerNode = proj(0, 0.52, 0);
  items.push({
    d: 0.05,
    svg:
      isoCylinder(proj, [0, 0.20, 0], 0.10, 0.0, 0.92, pal.cylMetal) +
      isoBox(proj, [-1.05, 1.10, -0.07], [1.05, 1.18, 0.07], pal.railBlock) +
      isoCylinder(proj, [-1.02, 1.02, 0], 0.18, 0.06, 0.22, pal.cylDark) +
      isoCylinder(proj, [1.02, 1.02, 0], 0.18, 0.06, 0.22, pal.cylDark) +
      `<circle cx="${centerNode.px}" cy="${centerNode.py}" r="13" fill="${pal.emeraldGlow}" filter="url(#laserBloom)" opacity="0.85" />` +
      `<circle cx="${centerNode.px}" cy="${centerNode.py}" r="5.5" fill="${pal.emeraldGlow}" />` +
      `<circle cx="${centerNode.px}" cy="${centerNode.py}" r="2.5" fill="${pal.emeraldCore}" />`,
  });

  items.sort((a, b) => a.d - b.d);
  layers += items.map((it) => it.svg).join("\n");

  return wrapSvg(W, H, pal, layers, 0.88);
}

function buildHarnessSvg(isLight) {
  const W = 960;
  const H = 560;
  const pal = getPalette(isLight);
  const proj = createProjector(W * 0.5, H * 0.57, 122);

  let layers = "";
  for (const ang of [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
    const r = 3.8;
    const p1 = proj(-Math.cos(ang) * r, -0.05, -Math.sin(ang) * r);
    const p2 = proj(Math.cos(ang) * r, -0.05, Math.sin(ang) * r);
    layers += `<line x1="${p1.px}" y1="${p1.py}" x2="${p2.px}" y2="${p2.py}" stroke="${pal.gridLine}" stroke-width="0.95" />`;
  }

  layers += isoCylinder(proj, [0, -0.04, 0], 1.72, 1.42, 0.24, pal.cylDark);
  layers += isoCylinder(proj, [0, 0.04, 0], 1.32, 1.04, 0.16, { ...pal.cylMetal, toothDepth: 0.055 }, 36);

  for (const [gx, gz] of [
    [-0.74, -0.74],
    [0.74, -0.74],
    [-0.74, 0.74],
    [0.74, 0.74],
  ]) {
    layers += isoCylinder(proj, [gx, 0.05, gz], 0.30, 0.12, 0.12, { ...pal.cylMetal, toothDepth: 0.035 }, 16);
  }

  const ringPts = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    ringPts.push(proj(Math.cos(a) * 0.64, 0.20, Math.sin(a) * 0.64));
  }
  const ringPoly = pts(ringPts);
  layers += `<polygon points="${ringPoly}" fill="none" stroke="${pal.laserGlow}" stroke-width="7" filter="url(#laserBloom)" opacity="0.78" />`;
  layers += `<polygon points="${ringPoly}" fill="none" stroke="${pal.laserCore}" stroke-width="2.2" />`;

  layers += isoBox(proj, [-1.62, 0.22, -0.11], [-0.54, 0.30, 0.11], pal.railBlock);
  layers += isoBox(proj, [0.54, 0.22, -0.11], [1.62, 0.30, 0.11], pal.railBlock);
  layers += isoBox(proj, [-0.11, 0.22, -1.62], [0.11, 0.30, -0.54], pal.railBlock);
  layers += isoBox(proj, [-0.11, 0.22, 0.54], [0.11, 0.30, 1.62], pal.railBlock);
  layers += isoCylinder(proj, [0, 0.21, 0], 0.60, 0.46, 0.10, pal.cylMetal);

  layers += isoPyramid(proj, [0, 0.24, 0], 0.42, 0.48, pal.pyramid);

  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const isMaj = i % 4 === 0;
    const r0 = 1.48;
    const r1 = isMaj ? 1.66 : 1.58;
    const p0 = proj(Math.cos(a) * r0, 0.205, Math.sin(a) * r0);
    const p1 = proj(Math.cos(a) * r1, 0.205, Math.sin(a) * r1);
    layers += `<line x1="${p0.px}" y1="${p0.py}" x2="${p1.px}" y2="${p1.py}" stroke="${isMaj ? pal.tickMajor : pal.tickMinor}" stroke-width="${isMaj ? 1.3 : 0.8}" stroke-linecap="round" />`;
  }

  return wrapSvg(W, H, pal, layers, 0.88);
}

function createGrainBuffer(width, height, amplitude = 14) {
  const buf = Buffer.alloc(width * height * 4);
  let seed = 0x9e3779b9;
  for (let i = 0; i < buf.length; i += 4) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const v = 128 + ((seed & 0xff) - 128) * (amplitude / 128);
    buf[i] = v;
    buf[i + 1] = v;
    buf[i + 2] = v;
    buf[i + 3] = 9;
  }
  return buf;
}

const JOBS = [
  { name: "hero-obsidian", width: 1440, height: 900, build: () => buildHeroSvg(false) },
  { name: "hero-titanium", width: 1440, height: 900, build: () => buildHeroSvg(true) },
  { name: "domain-lineage-dark", width: 960, height: 560, build: () => buildLineageSvg(false) },
  { name: "domain-lineage-light", width: 960, height: 560, build: () => buildLineageSvg(true) },
  { name: "domain-eval-dark", width: 960, height: 560, build: () => buildEvalSvg(false) },
  { name: "domain-eval-light", width: 960, height: 560, build: () => buildEvalSvg(true) },
  { name: "domain-harness-dark", width: 960, height: 560, build: () => buildHarnessSvg(false) },
  { name: "domain-harness-light", width: 960, height: 560, build: () => buildHarnessSvg(true) },
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const job of JOBS) {
    const svg = job.build();
    const grain = createGrainBuffer(job.width, job.height, 14);
    const grainPng = await sharp(grain, {
      raw: { width: job.width, height: job.height, channels: 4 },
    })
      .png()
      .toBuffer();

    const base = sharp(Buffer.from(svg), { density: 192 })
      .resize(job.width, job.height, { kernel: sharp.kernel.lanczos3 })
      .composite([{ input: grainPng, blend: "overlay" }]);

    const avifPath = path.join(OUT_DIR, `${job.name}.avif`);
    const webpPath = path.join(OUT_DIR, `${job.name}.webp`);

    const [avifInfo, webpInfo] = await Promise.all([
      base.clone().avif({ quality: 68, effort: 6 }).toFile(avifPath),
      base.clone().webp({ quality: 84, effort: 6 }).toFile(webpPath),
    ]);

    console.log(
      `${job.name}: avif=${(avifInfo.size / 1024).toFixed(1)}KiB, webp=${(webpInfo.size / 1024).toFixed(1)}KiB`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
