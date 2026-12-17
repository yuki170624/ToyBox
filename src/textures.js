import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTex(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// 1. フローリング床（自然なオーク木目＋板目＋ラフネス）
export function createFloorTextures() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  const rc = makeCanvas(512, 512);
  const rctx = rc.getContext('2d');

  ctx.fillStyle = '#c8955c';
  ctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#707070';
  rctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 180;
    const tones = ['#c99357', '#be874c', '#d19d63', '#b88046'];

    for (let seg = -1; seg < 3; seg++) {
      const x = seg * 256 + offset;
      const tone = tones[(row * 3 + seg + 4) % tones.length];
      ctx.fillStyle = tone;
      ctx.fillRect(x, y, 256, plankH);

      for (let g = 0; g < 18; g++) {
        const gy = y + 3 + Math.random() * (plankH - 6);
        ctx.strokeStyle = g % 2 === 0 ? 'rgba(92,55,22,0.14)' : 'rgba(255,228,185,0.12)';
        ctx.lineWidth = 1 + Math.random() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + 85, gy + (Math.random() - 0.5) * 4, x + 170, gy + (Math.random() - 0.5) * 4, x + 256, gy);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(65,38,14,0.45)';
      ctx.fillRect(x, y, 2, plankH);
      rctx.fillStyle = '#d0d0d0';
      rctx.fillRect(x, y, 3, plankH);
    }
    ctx.fillStyle = 'rgba(65,38,14,0.48)';
    ctx.fillRect(0, y, 512, 2);
    rctx.fillStyle = '#d8d8d8';
    rctx.fillRect(0, y, 512, 3);
  }

  return {
    map: finalizeTex(c, 7, 7, true),
    roughnessMap: finalizeTex(rc, 7, 7, false),
  };
}

// 2. 子供部屋の壁紙
export function createWallpaperTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#d8e8f2';
  ctx.fillRect(0, 0, 512, 512);

  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = 'rgba(255, 253, 245, 0.52)';
    ctx.fillRect(x, 0, 32, 512);
  }

  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(130,160,185,0.06)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  ctx.fillStyle = 'rgba(248, 212, 110, 0.45)';
  const stars = [
    [64, 96], [192, 224], [320, 96], [448, 224],
    [128, 360], [256, 440], [384, 360],
  ];
  for (const [sx, sy] of stars) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 11 : 5;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = sx + Math.cos(a) * r;
      const py = sy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  return finalizeTex(c, 5, 2.5, true);
}

// 3. 木製積み木
export function createWoodBlockTexture(tint = '#e4c18c') {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 70; i++) {
    const y = Math.random() * 256;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(135, 88, 38, 0.16)' : 'rgba(255, 245, 225, 0.14)';
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(80, y + (Math.random() - 0.5) * 12, 170, y + (Math.random() - 0.5) * 12, 256, y);
    ctx.stroke();
  }

  const grad = ctx.createLinearGradient(0, 0, 0, 14);
  grad.addColorStop(0, 'rgba(120,76,30,0.22)');
  grad.addColorStop(1, 'rgba(120,76,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 14);

  return finalizeTex(c, 1, 1, true);
}

// 4. ルービックキューブ面テクスチャ
export function createRubiksFaceTexture(colorHex) {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 256, 256);

  const pad = 10;
  const cell = (256 - pad * 4) / 3;
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      const x = pad + col * (cell + pad);
      const y = pad + r * (cell + pad);
      ctx.fillStyle = colorHex;
      ctx.beginPath();
      ctx.roundRect(x, y, cell, cell, 10);
      ctx.fill();

      const hl = ctx.createLinearGradient(x, y, x + cell, y + cell);
      hl.addColorStop(0, 'rgba(255,255,255,0.28)');
      hl.addColorStop(0.5, 'rgba(255,255,255,0)');
      hl.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = hl;
      ctx.beginPath();
      ctx.roundRect(x, y, cell, cell, 10);
      ctx.fill();
    }
  }
  return finalizeTex(c, 1, 1, true);
}

// 5. ボードゲーム箱テクスチャ
export function createBoardGameTexture(title, bg1, bg2, accent) {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, bg1);
  grad.addColorStop(1, bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, 460, 460);

  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? accent : 'rgba(255,255,255,0.85)';
    ctx.fillRect(48 + i * 68, 355, 58, 58);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.arc(256, 200, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 185);

  ctx.fillStyle = accent;
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('FAMILY EDITION', 256, 245);

  return finalizeTex(c, 1, 1, true);
}

// 6. ハードカバー本の表紙＆ページ小口テクスチャ
export function createBookCoverTexture(color, stripeColor, label) {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(Math.random() * 512, Math.random() * 256, 2, 2);
  }

  ctx.fillStyle = stripeColor;
  ctx.fillRect(0, 24, 512, 16);
  ctx.fillRect(0, 216, 512, 16);

  ctx.fillStyle = '#fff9eb';
  ctx.font = 'bold 38px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 128);

  return finalizeTex(c, 1, 1, true);
}

export function createBookPagesTexture() {
  const c = makeCanvas(128, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f3ebd8';
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(155,140,112,0.28)' : 'rgba(255,255,255,0.35)';
    ctx.fillRect(0, y, 128, 2);
  }
  return finalizeTex(c, 1, 1, true);
}

// 7. 子供部屋の壁ポスター
export function createPosterTexture(theme = 'space') {
  const c = makeCanvas(512, 700);
  const ctx = c.getContext('2d');

  if (theme === 'space') {
    const g = ctx.createLinearGradient(0, 0, 0, 700);
    g.addColorStop(0, '#0e1b3c');
    g.addColorStop(1, '#26437a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 700);

    ctx.fillStyle = '#fff8d6';
    for (let i = 0; i < 90; i++) {
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 700, 1 + Math.random() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#f4a261';
    ctx.beginPath();
    ctx.arc(256, 310, 115, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.ellipse(256, 310, 195, 42, -0.25, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STAR RANGER', 256, 560);
  } else {
    const g = ctx.createLinearGradient(0, 0, 512, 700);
    g.addColorStop(0, '#ff8c42');
    g.addColorStop(1, '#ffd166');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 700);

    ctx.fillStyle = '#1d3557';
    ctx.beginPath();
    ctx.roundRect(116, 150, 280, 280, 36);
    ctx.fill();

    ctx.fillStyle = '#4cc9f0';
    ctx.fillRect(160, 210, 70, 50);
    ctx.fillRect(282, 210, 70, 50);
    ctx.fillStyle = '#ff4d6d';
    ctx.fillRect(190, 320, 132, 30);

    ctx.fillStyle = '#1d3557';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MEGA MECH', 256, 560);
  }

  ctx.strokeStyle = '#f8f9fa';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, 494, 682);

  return finalizeTex(c, 1, 1, true);
}

// 8. プレイマット／ラグテクスチャ
export function createRugTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3b6ea5';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, 512, 2);
  }

  ctx.strokeStyle = '#f4d35e';
  ctx.lineWidth = 16;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.strokeStyle = '#ee964b';
  ctx.lineWidth = 8;
  ctx.strokeRect(54, 54, 404, 404);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(256, 256, 150, 110, 0, 0, Math.PI * 2);
  ctx.stroke();

  return finalizeTex(c, 1, 1, true);
}

// 9. スプラトゥーン風の厚み・表面張力（メニスカス）付きリアルペンキスプラッター＆ノーマルマップ生成
let _splatVariantsCache = null;

function createSinglePaintSplatVariant(seed) {
  const S = 256;
  const field = new Float32Array(S * S);

  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const blobs = [];
  // 中央の有機的なペンキ溜まり（メタボール合成）
  blobs.push({ x: 128, y: 128, r: 44 + rand() * 8, w: 1.0 });
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rand() * 0.7;
    const dist = 16 + rand() * 24;
    blobs.push({
      x: 128 + Math.cos(ang) * dist,
      y: 128 + Math.sin(ang) * dist,
      r: 22 + rand() * 16,
      w: 0.9,
    });
  }

  // 放射状に飛び散るインクの筋＋先端のぷっくりした丸い液滴
  const streakCount = 7 + Math.floor(rand() * 4);
  for (let i = 0; i < streakCount; i++) {
    const ang = (i / streakCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const len = 52 + rand() * 46;
    const steps = 6;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const d = 24 + t * (len - 24);
      const r = k === steps ? 9 + rand() * 8 : (1 - t * 0.65) * 14 + 3;
      blobs.push({
        x: 128 + Math.cos(ang) * d,
        y: 128 + Math.sin(ang) * d,
        r,
        w: 0.85,
      });
    }
  }

  // 周囲に独立して飛び散る丸い衛星しぶき
  const dropCount = 14 + Math.floor(rand() * 8);
  for (let i = 0; i < dropCount; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 62 + rand() * 52;
    blobs.push({
      x: 128 + Math.cos(ang) * dist,
      y: 128 + Math.sin(ang) * dist,
      r: 4.5 + rand() * 9.5,
      w: 0.95,
    });
  }

  for (const b of blobs) {
    const maxR = b.r * 1.65;
    const x0 = Math.max(0, Math.floor(b.x - maxR));
    const x1 = Math.min(S - 1, Math.ceil(b.x + maxR));
    const y0 = Math.max(0, Math.floor(b.y - maxR));
    const y1 = Math.min(S - 1, Math.ceil(b.y + maxR));
    const invR2 = 1 / (maxR * maxR);

    for (let y = y0; y <= y1; y++) {
      const dy = y - b.y;
      for (let x = x0; x <= x1; x++) {
        const dx = x - b.x;
        const d2 = (dx * dx + dy * dy) * invR2;
        if (d2 < 1.0) {
          const falloff = 1.0 - d2;
          field[y * S + x] += falloff * falloff * b.w;
        }
      }
    }
  }

  const threshold = 0.28;
  const height = new Float32Array(S * S);
  const alphaArr = new Float32Array(S * S);

  for (let i = 0; i < S * S; i++) {
    const v = field[i];
    if (v <= threshold - 0.04) {
      height[i] = 0;
      alphaArr[i] = 0;
    } else {
      const edgeAlpha = Math.min(1, Math.max(0, (v - (threshold - 0.04)) / 0.07));
      alphaArr[i] = edgeAlpha;
      const depth = Math.min(1, Math.max(0, (v - threshold) / 0.55));
      const rimBump = Math.sin(Math.min(1, depth * 1.8) * Math.PI) * 0.28;
      height[i] = (Math.pow(depth, 0.42) * 0.82 + rimBump) * edgeAlpha;
    }
  }

  const colCanvas = makeCanvas(S, S);
  const colCtx = colCanvas.getContext('2d');
  const colImg = colCtx.createImageData(S, S);

  const nrmCanvas = makeCanvas(S, S);
  const nrmCtx = nrmCanvas.getContext('2d');
  const nrmImg = nrmCtx.createImageData(S, S);

  const strength = 5.5;
  for (let y = 0; y < S; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(S - 1, y + 1);
    for (let x = 0; x < S; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(S - 1, x + 1);
      const idx = y * S + x;
      const p4 = idx * 4;

      const a = alphaArr[idx];
      const shade = Math.round(238 + Math.min(17, height[idx] * 18));
      colImg.data[p4] = shade;
      colImg.data[p4 + 1] = shade;
      colImg.data[p4 + 2] = shade;
      colImg.data[p4 + 3] = Math.round(a * 255);

      const dhdx = (height[y * S + xp] - height[y * S + xm]) * strength;
      const dhdy = (height[yp * S + x] - height[ym * S + x]) * strength;
      let nx = -dhdx;
      let ny = dhdy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      nrmImg.data[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 3] = 255;
    }
  }

  colCtx.putImageData(colImg, 0, 0);
  nrmCtx.putImageData(nrmImg, 0, 0);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const normalMap = new THREE.CanvasTexture(nrmCanvas);
  normalMap.needsUpdate = true;

  return { map, normalMap };
}

export function getPaintSplatVariant(index = 0) {
  if (!_splatVariantsCache) {
    _splatVariantsCache = [
      createSinglePaintSplatVariant(11),
      createSinglePaintSplatVariant(37),
      createSinglePaintSplatVariant(73),
      createSinglePaintSplatVariant(109),
    ];
  }
  const i = Math.abs(Math.floor(index)) % _splatVariantsCache.length;
  return _splatVariantsCache[i];
}

// 10. 夢のおもちゃ王国：パステル＆白木のドリームプレイタイル床＋ラフネス
export function createDreamFloorTextures() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  const rc = makeCanvas(512, 512);
  const rctx = rc.getContext('2d');

  ctx.fillStyle = '#faf4e8';
  ctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#686868';
  rctx.fillRect(0, 0, 512, 512);

  const tiles = [
    ['#fdf7ec', '#eef6ff'],
    ['#fff1f5', '#f3fbf6'],
  ];
  const cell = 256;
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 2; col++) {
      const x = col * cell;
      const y = r * cell;
      ctx.fillStyle = tiles[r][col];
      ctx.fillRect(x, y, cell, cell);

      // 柔らかいタイルの面取り内枠
      ctx.strokeStyle = 'rgba(180, 170, 155, 0.25)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 8, y + 8, cell - 16, cell - 16);

      // 中央に控えめなパステル星
      ctx.fillStyle = (r + col) % 2 === 0 ? 'rgba(255, 212, 110, 0.34)' : 'rgba(150, 210, 255, 0.3)';
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? 22 : 10;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // 目地ラフネス
      rctx.fillStyle = '#d4d4d4';
      rctx.fillRect(x, y, cell, 4);
      rctx.fillRect(x, y, 4, cell);
    }
  }

  return {
    map: finalizeTex(c, 12, 12, true),
    roughnessMap: finalizeTex(rc, 12, 12, false),
  };
}

// 11. 夢のおもちゃ王国：パステル空＆ふわふわ雲の壁画テクスチャ
export function createDreamSkyWallTexture() {
  const c = makeCanvas(1024, 512);
  const ctx = c.getContext('2d');

  // 朝焼けパステル空のグラデーション（上が優しい空色、下が温かなピーチ＆クリーム）
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#a8dcff');
  grad.addColorStop(0.45, '#d6e9ff');
  grad.addColorStop(0.78, '#fce4ec');
  grad.addColorStop(1, '#fff3dc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // 遠くの淡いパステル虹の弧
  const rainbow = ['rgba(255,158,181,0.22)', 'rgba(255,214,130,0.22)', 'rgba(130,235,190,0.22)', 'rgba(135,210,255,0.22)', 'rgba(200,170,255,0.22)'];
  rainbow.forEach((col, i) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(512, 540, 390 - i * 24, Math.PI, Math.PI * 2);
    ctx.stroke();
  });

  // ふわふわの白い雲
  const drawCloud = (cx, cy, s) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
    const parts = [
      [0, 0, 42 * s],
      [-36 * s, 10 * s, 30 * s],
      [38 * s, 12 * s, 32 * s],
      [-18 * s, -14 * s, 28 * s],
      [20 * s, -12 * s, 26 * s],
    ];
    for (const [ox, oy, r] of parts) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  drawCloud(160, 140, 1.15);
  drawCloud(480, 105, 0.95);
  drawCloud(830, 155, 1.25);
  drawCloud(310, 255, 0.8);
  drawCloud(700, 265, 0.85);

  // きらめく淡い星
  ctx.fillStyle = 'rgba(255, 245, 170, 0.72)';
  const stars = [
    [95, 70, 11], [290, 60, 8], [620, 58, 12], [935, 85, 10],
    [130, 240, 7], [520, 210, 9], [890, 230, 8],
  ];
  for (const [sx, sy, sr] of stars) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? sr : sr * 0.45;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = sx + Math.cos(a) * rad;
      const py = sy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  return finalizeTex(c, 2, 1, true);
}

// 12. 夢のおもちゃ王国：パステル空＆雲の天井テクスチャ
export function createDreamCeilingTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b4e1ff';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 14; i++) {
    const cx = (i * 97) % 512;
    const cy = (i * 157) % 512;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.arc(cx, cy, 42 + (i % 3) * 16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 244, 175, 0.65)';
  for (let i = 0; i < 18; i++) {
    const sx = (i * 131 + 40) % 512;
    const sy = (i * 89 + 25) % 512;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.5 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTex(c, 3, 3, true);
}

// 13. 巨大おもちゃサイコロ面（1〜6のカラフルな目）
export function createDiceFaceTexture(dots, dotColor = '#ff7a90') {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(0, 0, 256, 256);

  // やわらかい角の丸み陰影
  ctx.strokeStyle = 'rgba(210, 195, 170, 0.45)';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);

  const posMap = {
    1: [[128, 128]],
    2: [[72, 72], [184, 184]],
    3: [[70, 70], [128, 128], [186, 186]],
    4: [[74, 74], [182, 74], [74, 182], [182, 182]],
    5: [[72, 72], [184, 72], [128, 128], [72, 184], [184, 184]],
    6: [[74, 62], [182, 62], [74, 128], [182, 128], [74, 194], [182, 194]],
  };
  const coords = posMap[dots] || posMap[1];
  const r = dots === 1 ? 30 : 21;
  for (const [dx, dy] of coords) {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
    // 凹みの光沢ハイライト
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(dx - r * 0.25, dy - r * 0.25, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTex(c, 1, 1, true);
}

// 14. お城・キャンディ柱用パステルストライプテクスチャ
export function createStripedToyTexture(col1 = '#ffd1dc', col2 = '#fff8ec') {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = col2;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = col1;
  for (let x = 0; x < 256; x += 64) {
    ctx.fillRect(x, 0, 32, 256);
  }
  return finalizeTex(c, 1, 1, true);
}

