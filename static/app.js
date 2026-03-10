// =================================================================
//  app.js  —  AR Virtual Try-On Mirror
//
//  Glasses  : classic / sunglasses / nerd / heart / star
//  Masks    : cat / dog / bear / frog / bunny / robot /
//             crown / hat / mustache / beard / devil
//  Lighting : warm / cool / neon / rainbow / fire / halo
//  Particles: stars / hearts / snow / rain / confetti / bubbles
// =================================================================

// ── DOM ───────────────────────────────────────────────────────
const video      = document.getElementById('video');
const canvas     = document.getElementById('canvas');
const ctx        = canvas.getContext('2d');
const statusDot  = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const faceBadge  = document.getElementById('face-badge');
const fpsBadge   = document.getElementById('fps-badge');
const noCam      = document.getElementById('no-cam');

// ── State ─────────────────────────────────────────────────────
let state         = { glasses:'classic', mask:'none', lighting:'none', particles:'none' };
let showMesh      = false;
let cameraRunning = false;
let cameraObj     = null;
let photoCount    = 0;
let particles     = [];
let raindrops     = [];
let lastFaceTime  = 0;
let fpsCount      = 0;
let fpsTimer      = performance.now();
let tick          = 0; // global animation tick

// ── MediaPipe Landmark Indices ────────────────────────────────
const LM = {
  NOSE_TIP:         4,
  NOSE_BRIDGE:      6,
  LEFT_EYE_OUTER:   33,
  LEFT_EYE_INNER:   133,
  RIGHT_EYE_INNER:  362,
  RIGHT_EYE_OUTER:  263,
  LEFT_EYE_TOP:     159,
  LEFT_EYE_BOT:     145,
  RIGHT_EYE_TOP:    386,
  RIGHT_EYE_BOT:    374,
  LEFT_TEMPLE:      234,
  RIGHT_TEMPLE:     454,
  FOREHEAD:         10,
  CHIN:             152,
  LEFT_CHEEK:       116,
  RIGHT_CHEEK:      345,
  MOUTH_LEFT:       61,
  MOUTH_RIGHT:      291,
  MOUTH_TOP:        13,
  MOUTH_BOT:        14,
  LEFT_BROW_INNER:  107,
  LEFT_BROW_OUTER:  70,
  RIGHT_BROW_INNER: 336,
  RIGHT_BROW_OUTER: 300,
};

// ── Helpers ───────────────────────────────────────────────────
function px(lm, idx) {
  const p = lm[idx];
  return { x: p.x * canvas.width, y: p.y * canvas.height };
}
function dist(a, b)     { return Math.hypot(b.x - a.x, b.y - a.y); }
function mid(a, b)      { return { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }; }
function ang(a, b)      { return Math.atan2(b.y - a.y, b.x - a.x); }

// =================================================================
//  MediaPipe Setup
// =================================================================
const faceMesh = new FaceMesh({
  locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${f}`
});
faceMesh.setOptions({
  maxNumFaces: 1, refineLandmarks: true,
  minDetectionConfidence: 0.6, minTrackingConfidence: 0.6
});
faceMesh.onResults(onResults);

// =================================================================
//  MAIN RENDER
// =================================================================
function onResults(results) {
  canvas.width  = video.videoWidth  || 640;
  canvas.height = video.videoHeight || 480;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  tick++;

  const faces = results.multiFaceLandmarks;

  if (faces && faces.length > 0) {
    lastFaceTime = Date.now();
    faceBadge.classList.remove('hidden');
    const lm = faces[0];

    if (showMesh) {
      drawConnectors(ctx, lm, FACEMESH_TESSELATION, { color:'rgba(155,89,255,0.1)', lineWidth:0.5 });
      drawConnectors(ctx, lm, FACEMESH_RIGHT_EYE,   { color:'rgba(255,110,180,0.6)', lineWidth:1.2 });
      drawConnectors(ctx, lm, FACEMESH_LEFT_EYE,    { color:'rgba(77,184,255,0.6)',  lineWidth:1.2 });
      drawConnectors(ctx, lm, FACEMESH_FACE_OVAL,   { color:'rgba(155,89,255,0.4)',  lineWidth:1.5 });
    }

    if (state.lighting  !== 'none') drawLighting(lm, state.lighting);
    if (state.glasses   !== 'none') drawGlasses(lm, state.glasses);
    if (state.mask      !== 'none') drawMask(lm, state.mask);
    if (state.particles !== 'none') spawnParticles(lm, state.particles);

  } else {
    if (Date.now() - lastFaceTime > 800) faceBadge.classList.add('hidden');
  }

  updateParticles();

  // Rain doesn't need face
  if (state.particles === 'rain') updateRain();

  fpsCount++;
  if (performance.now() - fpsTimer > 1000) {
    fpsBadge.textContent = `${fpsCount} FPS`;
    document.getElementById('s-fps').textContent = fpsCount;
    fpsCount = 0; fpsTimer = performance.now();
  }
}

// =================================================================
//  GLASSES — Fixed landmark anchoring using eye corner points
// =================================================================
function drawGlasses(lm, type) {
  const lOuter = px(lm, LM.LEFT_EYE_OUTER);
  const lInner = px(lm, LM.LEFT_EYE_INNER);
  const rInner = px(lm, LM.RIGHT_EYE_INNER);
  const rOuter = px(lm, LM.RIGHT_EYE_OUTER);
  const lTop   = px(lm, LM.LEFT_EYE_TOP);
  const lBot   = px(lm, LM.LEFT_EYE_BOT);
  const rTop   = px(lm, LM.RIGHT_EYE_TOP);
  const rBot   = px(lm, LM.RIGHT_EYE_BOT);
  const lTemp  = px(lm, LM.LEFT_TEMPLE);
  const rTemp  = px(lm, LM.RIGHT_TEMPLE);

  // Lens centers = midpoint of each eye's outer/inner corners
  const lc = mid(lOuter, lInner);
  const rc = mid(rInner, rOuter);

  // Lens size based on actual eye measurements
  const llw = dist(lOuter, lInner) * 0.68;
  const llh = dist(lTop,   lBot)   * 1.65;
  const rlw = dist(rInner, rOuter) * 0.68;
  const rlh = dist(rTop,   rBot)   * 1.65;
  const tilt = ang(lc, rc);

  ctx.save();
  if      (type === 'classic')    classicGlasses(lc, rc, llw, llh, rlw, rlh, lTemp, rTemp, tilt);
  else if (type === 'sunglasses') sunGlasses(lc, rc, llw, llh, rlw, rlh, lTemp, rTemp, tilt);
  else if (type === 'nerd')       nerdGlasses(lc, rc, llw, llh, rlw, rlh, lTemp, rTemp, tilt);
  else if (type === 'heart')      heartGlasses(lc, rc, llw, llh, rlw, rlh, lTemp, rTemp, tilt);
  else if (type === 'star')       starGlasses(lc, rc, llw, llh, rlw, rlh, lTemp, rTemp, tilt);
  ctx.restore();
}

function lens(cx, cy, rw, rh, tilt, fill, stroke, lw) {
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(tilt);
  ctx.beginPath(); ctx.ellipse(0, 0, rw, rh, 0, 0, Math.PI*2);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();
}

function arms(lc, rc, llw, rlw, lTemp, rTemp, tilt, color, lw) {
  const lArm = { x: lc.x - Math.cos(tilt)*llw, y: lc.y - Math.sin(tilt)*llw };
  const rArm = { x: rc.x + Math.cos(tilt)*rlw, y: rc.y + Math.sin(tilt)*rlw };
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(lArm.x, lArm.y); ctx.lineTo(lTemp.x, lTemp.y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(rArm.x, rArm.y); ctx.lineTo(rTemp.x, rTemp.y); ctx.stroke();
}

function bridge(lc, rc, llw, rlw, tilt, oy, color, lw) {
  const bL = { x: lc.x + Math.cos(tilt)*llw, y: lc.y + Math.sin(tilt)*llw };
  const bR = { x: rc.x - Math.cos(tilt)*rlw, y: rc.y - Math.sin(tilt)*rlw };
  const mY = (bL.y + bR.y)/2;
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(bL.x, bL.y);
  ctx.quadraticCurveTo((bL.x+bR.x)/2, mY - oy, bR.x, bR.y);
  ctx.stroke();
}

function classicGlasses(lc, rc, llw, llh, rlw, rlh, lt, rt, tilt) {
  lens(lc.x,lc.y,llw,llh,tilt,'rgba(200,220,255,0.15)','#2a2a5a',2.5);
  lens(rc.x,rc.y,rlw,rlh,tilt,'rgba(200,220,255,0.15)','#2a2a5a',2.5);
  bridge(lc,rc,llw,rlw,tilt,llh*0.4,'#2a2a5a',2);
  arms(lc,rc,llw,rlw,lt,rt,tilt,'#2a2a5a',2.5);
}

function sunGlasses(lc, rc, llw, llh, rlw, rlh, lt, rt, tilt) {
  lens(lc.x,lc.y,llw,llh,tilt,'rgba(0,0,0,0.82)','#333',3);
  lens(rc.x,rc.y,rlw,rlh,tilt,'rgba(0,0,0,0.82)','#333',3);
  // Glare
  [lc,rc].forEach((c,i) => {
    const w = i===0?llw:rlw, h = i===0?llh:rlh;
    ctx.save(); ctx.translate(c.x,c.y); ctx.rotate(tilt);
    ctx.beginPath(); ctx.ellipse(0,0,w,h,0,0,Math.PI*2); ctx.clip();
    ctx.fillStyle='rgba(255,255,255,0.13)'; ctx.fillRect(-w,-h,w*0.85,h*0.65);
    ctx.restore();
  });
  bridge(lc,rc,llw,rlw,tilt,0,'#555',3);
  arms(lc,rc,llw,rlw,lt,rt,tilt,'#444',3);
}

function nerdGlasses(lc, rc, llw, llh, rlw, rlh, lt, rt, tilt) {
  lens(lc.x,lc.y,llw*1.05,llh*1.05,tilt,'rgba(180,220,255,0.18)','#4a2000',4);
  lens(rc.x,rc.y,rlw*1.05,rlh*1.05,tilt,'rgba(180,220,255,0.18)','#4a2000',4);
  // Tape
  const m = mid(lc,rc);
  ctx.save(); ctx.translate(m.x,m.y); ctx.rotate(tilt);
  ctx.fillStyle='#f5f5dc'; ctx.strokeStyle='#aaa'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.roundRect(-9,-4,18,8,2); ctx.fill(); ctx.stroke();
  ctx.restore();
  bridge(lc,rc,llw*1.05,rlw*1.05,tilt,llh*0.4,'#4a2000',3);
  arms(lc,rc,llw*1.05,rlw*1.05,lt,rt,tilt,'#4a2000',3);
}

function heartGlasses(lc, rc, llw, llh, rlw, rlh, lt, rt, tilt) {
  // Draw heart shape lens using bezier curves
  [lc,rc].forEach((c,i)=>{
    const w = (i===0?llw:rlw)*1.1, h = (i===0?llh:rlh)*1.1;
    ctx.save();
    ctx.translate(c.x, c.y); ctx.rotate(tilt);
    ctx.scale(w/28, h/24);
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.bezierCurveTo(-2,2,-10,2,-10,8);
    ctx.bezierCurveTo(-10,16,0,22,0,26);
    ctx.bezierCurveTo(0,22,10,16,10,8);
    ctx.bezierCurveTo(10,2,2,2,0,6);
    ctx.fillStyle   = 'rgba(255,100,150,0.35)';
    ctx.fill();
    ctx.strokeStyle = '#ff3375';
    ctx.lineWidth   = 1.5/Math.max(w/28,h/24);
    ctx.stroke();
    ctx.restore();
  });
  bridge(lc,rc,llw,rlw,tilt,llh*0.4,'#ff3375',2);
  arms(lc,rc,llw,rlw,lt,rt,tilt,'#ff3375',2.5);
}

function starGlasses(lc, rc, llw, llh, rlw, rlh, lt, rt, tilt) {
  function drawStar(cx, cy, r, fill, stroke) {
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(tilt);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const radius = i%2===0 ? r : r*0.45;
      const a = (Math.PI/5)*i - Math.PI/2;
      i===0 ? ctx.moveTo(Math.cos(a)*radius, Math.sin(a)*radius)
            : ctx.lineTo(Math.cos(a)*radius, Math.sin(a)*radius);
    }
    ctx.closePath();
    ctx.fillStyle   = fill;   ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth=2.5; ctx.stroke();
    ctx.restore();
  }
  drawStar(lc.x,lc.y,Math.max(llw,llh),'rgba(255,215,0,0.3)','#ffa500');
  drawStar(rc.x,rc.y,Math.max(rlw,rlh),'rgba(255,215,0,0.3)','#ffa500');
  bridge(lc,rc,llw,rlw,tilt,llh*0.4,'#ffa500',2);
  arms(lc,rc,llw,rlw,lt,rt,tilt,'#ffa500',2.5);
}

// =================================================================
//  MASKS
// =================================================================
function drawMask(lm, type) {
  const forehead = px(lm, LM.FOREHEAD);
  const chin     = px(lm, LM.CHIN);
  const lTemp    = px(lm, LM.LEFT_TEMPLE);
  const rTemp    = px(lm, LM.RIGHT_TEMPLE);
  const noseTip  = px(lm, LM.NOSE_TIP);

  const fW  = dist(lTemp, rTemp);
  const fH  = dist(forehead, chin);
  const cx  = (lTemp.x + rTemp.x) / 2;
  const cy  = (forehead.y + chin.y) / 2;
  const tlt = ang(lTemp, rTemp);
  const nOY = noseTip.y - cy;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tlt);

  switch(type) {
    case 'cat':      catMask(fW, fH, nOY);      break;
    case 'dog':      dogMask(fW, fH, nOY);      break;
    case 'bear':     bearMask(fW, fH, nOY);     break;
    case 'frog':     frogMask(fW, fH, nOY);     break;
    case 'bunny':    bunnyEars(fW, fH);          break;
    case 'robot':    robotMask(fW, fH, nOY);    break;
    case 'crown':    crown(fW, fH);              break;
    case 'hat':      topHat(fW, fH);             break;
    case 'mustache': mustache(fW, nOY);          break;
    case 'beard':    beard(fW, fH, nOY);         break;
    case 'devil':    devilHorns(fW, fH);         break;
  }
  ctx.restore();
}

// ── Cat ───────────────────────────────────────────────────────
function catMask(fw, fh, nOY) {
  const hw=fw*0.5, hh=fh*0.5;
  // Ears
  [[-hw*0.55,-hw*0.78,-hw*0.28],[hw*0.55,hw*0.78,hw*0.28]].forEach(([bx,tx,ix])=>{
    ctx.beginPath(); ctx.moveTo(bx,-hh*0.6); ctx.lineTo(tx,-hh*1.15); ctx.lineTo(ix,-hh*0.65); ctx.closePath();
    ctx.fillStyle='#ff69b4'; ctx.fill(); ctx.strokeStyle='#c0106c'; ctx.lineWidth=2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx*0.96,-hh*0.64); ctx.lineTo(tx*0.9,-hh*1.02); ctx.lineTo(ix*0.92,-hh*0.68); ctx.closePath();
    ctx.fillStyle='#ffb6e8'; ctx.fill();
  });
  const nr=fw*0.052;
  ctx.beginPath(); ctx.arc(0,nOY,nr,0,Math.PI*2); ctx.fillStyle='#ff69b4'; ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,0.85)'; ctx.lineWidth=1.5;
  [-1,0,1].forEach(i=>{
    ctx.beginPath(); ctx.moveTo(-nr*1.5,nOY+i*nr*1.4); ctx.lineTo(-fw*0.46,nOY+i*nr*2.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(nr*1.5,nOY+i*nr*1.4);  ctx.lineTo(fw*0.46,nOY+i*nr*2.8);  ctx.stroke();
  });
  const eY=nOY-fh*0.22;
  catEye(-fw*0.22,eY,fw*0.09); catEye(fw*0.22,eY,fw*0.09);
}
function catEye(ex,ey,r) {
  ctx.beginPath(); ctx.ellipse(ex,ey,r*1.1,r,0,0,Math.PI*2); ctx.fillStyle='#aaeeff'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(ex,ey,r*0.22,r*0.95,0,0,Math.PI*2); ctx.fillStyle='#111'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(ex-r*0.3,ey-r*0.3,r*0.18,r*0.22,0,0,Math.PI*2); ctx.fillStyle='rgba(255,255,255,0.75)'; ctx.fill();
}

// ── Dog ───────────────────────────────────────────────────────
function dogMask(fw, fh, nOY) {
  const hw=fw*0.5, hh=fh*0.5;
  // Floppy ears
  [[-hw*0.7],[hw*0.7]].forEach(([ex])=>{
    ctx.beginPath();
    ctx.ellipse(ex, -hh*0.3, fw*0.2, fh*0.38, ex<0?-0.3:0.3, 0, Math.PI*2);
    ctx.fillStyle='#c8860a'; ctx.fill(); ctx.strokeStyle='#8b5e0a'; ctx.lineWidth=2; ctx.stroke();
  });
  // Nose
  ctx.beginPath(); ctx.ellipse(0,nOY,fw*0.1,fw*0.07,0,0,Math.PI*2);
  ctx.fillStyle='#222'; ctx.fill();
  // Nostrils
  ctx.beginPath(); ctx.ellipse(-fw*0.04,nOY,fw*0.025,fw*0.02,0,0,Math.PI*2); ctx.fillStyle='#111'; ctx.fill();
  ctx.beginPath(); ctx.ellipse( fw*0.04,nOY,fw*0.025,fw*0.02,0,0,Math.PI*2); ctx.fillStyle='#111'; ctx.fill();
  // Tongue
  ctx.beginPath(); ctx.ellipse(0,nOY+fw*0.18,fw*0.1,fw*0.12,0,0,Math.PI*2);
  ctx.fillStyle='#ff6688'; ctx.fill(); ctx.strokeStyle='#cc3355'; ctx.lineWidth=1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0,nOY+fw*0.07); ctx.lineTo(0,nOY+fw*0.3); ctx.strokeStyle='#cc3355'; ctx.lineWidth=1.5; ctx.stroke();
  // Dog eyes
  const eY=nOY-fh*0.25;
  [-fw*0.2,fw*0.2].forEach(ex=>{
    ctx.beginPath(); ctx.arc(ex,eY,fw*0.065,0,Math.PI*2); ctx.fillStyle='#5c3a1e'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex,eY,fw*0.03,0,Math.PI*2); ctx.fillStyle='#111'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex+fw*0.02,eY-fw*0.025,fw*0.015,0,Math.PI*2); ctx.fillStyle='white'; ctx.fill();
  });
}

// ── Bear ──────────────────────────────────────────────────────
function bearMask(fw, fh, nOY) {
  const hw=fw*0.5, hh=fh*0.5;
  // Round ears
  [[-hw*0.6],[hw*0.6]].forEach(([ex])=>{
    ctx.beginPath(); ctx.arc(ex,-hh*0.8,fw*0.17,0,Math.PI*2); ctx.fillStyle='#8B4513'; ctx.fill(); ctx.strokeStyle='#5a2d0c'; ctx.lineWidth=2; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex,-hh*0.8,fw*0.1,0,Math.PI*2); ctx.fillStyle='#c07040'; ctx.fill();
  });
  // Snout
  ctx.beginPath(); ctx.ellipse(0,nOY+fw*0.05,fw*0.22,fw*0.16,0,0,Math.PI*2);
  ctx.fillStyle='#c07040'; ctx.fill(); ctx.strokeStyle='#8B4513'; ctx.lineWidth=1.5; ctx.stroke();
  // Nose
  ctx.beginPath(); ctx.ellipse(0,nOY-fw*0.02,fw*0.08,fw*0.06,0,0,Math.PI*2); ctx.fillStyle='#222'; ctx.fill();
  // Bear eyes
  const eY=nOY-fh*0.24;
  [-fw*0.18,fw*0.18].forEach(ex=>{
    ctx.beginPath(); ctx.arc(ex,eY,fw*0.065,0,Math.PI*2); ctx.fillStyle='#1a0a00'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex+fw*0.02,eY-fw*0.02,fw*0.02,0,Math.PI*2); ctx.fillStyle='white'; ctx.fill();
  });
}

// ── Frog ──────────────────────────────────────────────────────
function frogMask(fw, fh, nOY) {
  const hh=fh*0.5;
  // Big frog eyes on top of head
  [-fw*0.28, fw*0.28].forEach(ex=>{
    ctx.beginPath(); ctx.arc(ex,-hh*0.85,fw*0.18,0,Math.PI*2); ctx.fillStyle='#4aaa44'; ctx.fill(); ctx.strokeStyle='#2a7a24'; ctx.lineWidth=2; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex,-hh*0.85,fw*0.1,0,Math.PI*2); ctx.fillStyle='#ffd700'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex,-hh*0.85,fw*0.055,0,Math.PI*2); ctx.fillStyle='#111'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex+fw*0.025,-hh*0.87,fw*0.018,0,Math.PI*2); ctx.fillStyle='white'; ctx.fill();
  });
  // Nostrils
  ctx.beginPath(); ctx.arc(-fw*0.06,nOY,fw*0.03,0,Math.PI*2); ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fill();
  ctx.beginPath(); ctx.arc( fw*0.06,nOY,fw*0.03,0,Math.PI*2); ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fill();
  // Wide mouth
  ctx.beginPath();
  ctx.moveTo(-fw*0.35, nOY+fh*0.12);
  ctx.quadraticCurveTo(0, nOY+fh*0.22, fw*0.35, nOY+fh*0.12);
  ctx.strokeStyle='#2a7a24'; ctx.lineWidth=3; ctx.stroke();
}

// ── Bunny ─────────────────────────────────────────────────────
function bunnyEars(fw, fh) {
  const hw=fw*0.5, hh=fh*0.5;
  [-hw*0.38, hw*0.38].forEach(ex=>{
    ctx.beginPath(); ctx.ellipse(ex,-hh*0.85-fh*0.38,fw*0.11,fh*0.38,ex<0?-0.08:0.08,0,Math.PI*2);
    ctx.fillStyle='#f8d0e0'; ctx.fill(); ctx.strokeStyle='#e0a0b8'; ctx.lineWidth=2; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(ex,-hh*0.85-fh*0.38,fw*0.055,fh*0.28,ex<0?-0.08:0.08,0,Math.PI*2);
    ctx.fillStyle='#ff9ab8'; ctx.fill();
  });
}

// ── Robot ─────────────────────────────────────────────────────
function robotMask(fw, fh, nOY) {
  const hw=fw*0.5, hh=fh*0.5;
  ctx.beginPath(); ctx.roundRect(-hw*0.95,-hh*0.85,fw*0.95,fh*0.9,8);
  ctx.fillStyle='rgba(15,30,50,0.85)'; ctx.fill(); ctx.strokeStyle='#00d4ff'; ctx.lineWidth=2.5; ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-hw*0.85,-hh*0.55,fw*0.85,fh*0.22,4);
  ctx.fillStyle='rgba(0,212,255,0.2)'; ctx.fill(); ctx.strokeStyle='#00d4ff'; ctx.lineWidth=1.5; ctx.stroke();
  robotEye(-fw*0.22,-hh*0.44,fw*0.08); robotEye(fw*0.22,-hh*0.44,fw*0.08);
  const mY=nOY+fh*0.1,mW=fw*0.5,mH=fh*0.12;
  ctx.beginPath(); ctx.roundRect(-mW/2,mY,mW,mH,3);
  ctx.fillStyle='rgba(0,0,0,0.6)'; ctx.fill(); ctx.strokeStyle='#00d4ff'; ctx.lineWidth=1.5; ctx.stroke();
  for(let i=1;i<6;i++){const sx=-mW/2+(mW/6)*i; ctx.beginPath(); ctx.moveTo(sx,mY); ctx.lineTo(sx,mY+mH); ctx.strokeStyle='rgba(0,212,255,0.4)'; ctx.lineWidth=1; ctx.stroke();}
  [[-hw*0.88,-hh*0.82],[hw*0.82,-hh*0.82],[-hw*0.88,hh*0.0],[hw*0.82,hh*0.0]].forEach(([bx,by])=>{ctx.beginPath();ctx.arc(bx,by,fw*0.025,0,Math.PI*2);ctx.fillStyle='#00d4ff';ctx.fill();});
}
function robotEye(ex,ey,r){
  ctx.beginPath();ctx.arc(ex,ey,r,0,Math.PI*2);ctx.fillStyle='#000c14';ctx.fill();ctx.strokeStyle='#00d4ff';ctx.lineWidth=2;ctx.stroke();
  const g=ctx.createRadialGradient(ex,ey,0,ex,ey,r*0.7);g.addColorStop(0,'#00ffff');g.addColorStop(1,'rgba(0,180,220,0)');
  ctx.beginPath();ctx.arc(ex,ey,r*0.7,0,Math.PI*2);ctx.fillStyle=g;ctx.fill();
}

// ── Crown ─────────────────────────────────────────────────────
function crown(fw, fh) {
  const hh=fh*0.5, cw=fw*0.6, ch=fh*0.3, cy=-hh*0.92;
  ctx.beginPath();
  ctx.moveTo(-cw/2,cy+ch); ctx.lineTo(-cw/2,cy);
  ctx.lineTo(-cw*0.22,cy+ch*0.5); ctx.lineTo(0,cy-ch*0.35);
  ctx.lineTo(cw*0.22,cy+ch*0.5);  ctx.lineTo(cw/2,cy);
  ctx.lineTo(cw/2,cy+ch); ctx.closePath();
  const g=ctx.createLinearGradient(0,cy-ch,0,cy+ch);
  g.addColorStop(0,'#fff176'); g.addColorStop(0.5,'#ffd700'); g.addColorStop(1,'#f9a825');
  ctx.fillStyle=g; ctx.fill(); ctx.strokeStyle='#b8860b'; ctx.lineWidth=2; ctx.stroke();
  [[-cw*0.28,cy+ch*0.3,'#ff4444'],[0,cy-ch*0.12,'#4488ff'],[cw*0.28,cy+ch*0.3,'#44ff88']].forEach(([gx,gy,gc])=>{
    ctx.beginPath(); ctx.arc(gx,gy,fw*0.035,0,Math.PI*2); ctx.fillStyle=gc; ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.6)'; ctx.lineWidth=1; ctx.stroke();
  });
}

// ── Top Hat ───────────────────────────────────────────────────
function topHat(fw, fh) {
  const hh=fh*0.5, hw=fw*0.5;
  const brim=fw*0.58, brimH=fh*0.06;
  const hatW=fw*0.38, hatH=fh*0.5;
  const topY=-hh*0.82;
  // Brim
  ctx.beginPath(); ctx.ellipse(0,topY,brim/2,brimH,0,0,Math.PI*2);
  ctx.fillStyle='#111'; ctx.fill(); ctx.strokeStyle='#333'; ctx.lineWidth=2; ctx.stroke();
  // Hat body
  ctx.beginPath(); ctx.roundRect(-hatW/2,topY-hatH,hatW,hatH,4);
  ctx.fillStyle='#111'; ctx.fill(); ctx.strokeStyle='#333'; ctx.lineWidth=2; ctx.stroke();
  // Band
  ctx.beginPath(); ctx.roundRect(-hatW/2,topY-hatH*0.22,hatW,hatH*0.14,2);
  ctx.fillStyle='#8b0000'; ctx.fill();
}

// ── Mustache ──────────────────────────────────────────────────
function mustache(fw, nOY) {
  const mY=nOY+fw*0.09, mW=fw*0.32, mH=fw*0.1;
  ctx.fillStyle='#2a1a00'; ctx.strokeStyle='#1a0a00'; ctx.lineWidth=1.5;
  [-1,1].forEach(side=>{
    ctx.beginPath();
    ctx.moveTo(0,mY);
    ctx.bezierCurveTo(side*mW*0.3,mY-mH*0.5,side*mW,mY-mH,side*mW,mY+mH*0.3);
    ctx.bezierCurveTo(side*mW,mY+mH*0.8,side*mW*0.5,mY+mH*0.6,0,mY+mH*0.3);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  });
}

// ── Beard ─────────────────────────────────────────────────────
function beard(fw, fh, nOY) {
  const mL=px({[LM.MOUTH_LEFT]:{x:0.35,y:0.65}}, LM.MOUTH_LEFT); // fallback shape
  const bY=nOY+fh*0.12, bW=fw*0.52, bH=fh*0.38;
  ctx.beginPath();
  ctx.moveTo(-bW/2, bY);
  ctx.bezierCurveTo(-bW*0.6, bY+bH*0.4, -bW*0.5, bY+bH, 0, bY+bH);
  ctx.bezierCurveTo(bW*0.5, bY+bH, bW*0.6, bY+bH*0.4, bW/2, bY);
  ctx.closePath();
  ctx.fillStyle='rgba(60,35,10,0.88)'; ctx.fill(); ctx.strokeStyle='#1a0a00'; ctx.lineWidth=1.5; ctx.stroke();
  // Beard lines for texture
  ctx.strokeStyle='rgba(255,255,255,0.08)'; ctx.lineWidth=1;
  for(let i=-3;i<=3;i++){
    ctx.beginPath(); ctx.moveTo(i*fw*0.07,bY+bH*0.1); ctx.lineTo(i*fw*0.06,bY+bH*0.9); ctx.stroke();
  }
}

// ── Devil Horns ───────────────────────────────────────────────
function devilHorns(fw, fh) {
  const hh=fh*0.5;
  [-fw*0.42, fw*0.42].forEach(hx=>{
    ctx.beginPath();
    ctx.moveTo(hx-fw*0.12,-hh*0.75); ctx.lineTo(hx,-hh*1.32); ctx.lineTo(hx+fw*0.12,-hh*0.75);
    ctx.closePath();
    const g=ctx.createLinearGradient(hx,-hh*1.32,hx,-hh*0.75);
    g.addColorStop(0,'#ff3300'); g.addColorStop(1,'#880000');
    ctx.fillStyle=g; ctx.fill(); ctx.strokeStyle='#550000'; ctx.lineWidth=2; ctx.stroke();
  });
}

// =================================================================
//  DYNAMIC LIGHTING
// =================================================================
function drawLighting(lm, type) {
  const forehead=px(lm,LM.FOREHEAD), chin=px(lm,LM.CHIN);
  const lt=px(lm,LM.LEFT_TEMPLE),    rt=px(lm,LM.RIGHT_TEMPLE);
  const cx=(lt.x+rt.x)/2, cy=(forehead.y+chin.y)/2;
  const radX=dist(lt,rt)*0.58, radY=dist(forehead,chin)*0.54;

  ctx.save();
  ctx.translate(cx,cy); ctx.scale(1,radY/radX);

  if (type==='rainbow') {
    for(let i=0;i<6;i++){
      const hue=(tick*2+i*60)%360;
      const g=ctx.createRadialGradient(0,0,radX*0.35,0,0,radX*1.05);
      g.addColorStop(0,`hsla(${hue},100%,65%,0.22)`);
      g.addColorStop(1,`hsla(${hue},100%,65%,0)`);
      ctx.beginPath(); ctx.arc(0,0,radX,0,Math.PI*2); ctx.fillStyle=g; ctx.fill();
    }
  } else if (type==='fire') {
    const g=ctx.createRadialGradient(0,radX*0.3,0,0,radX*0.3,radX*1.1);
    g.addColorStop(0,'rgba(255,130,0,0.5)'); g.addColorStop(0.5,'rgba(255,40,0,0.2)'); g.addColorStop(1,'rgba(255,0,0,0)');
    ctx.beginPath(); ctx.arc(0,0,radX,0,Math.PI*2); ctx.fillStyle=g; ctx.fill();
    // Flicker
    const flicker=Math.sin(tick*0.3)*0.08+0.22;
    const g2=ctx.createRadialGradient(0,radX*0.1,0,0,radX*0.1,radX*0.7);
    g2.addColorStop(0,`rgba(255,200,0,${flicker})`); g2.addColorStop(1,'rgba(255,80,0,0)');
    ctx.beginPath(); ctx.arc(0,0,radX*0.7,0,Math.PI*2); ctx.fillStyle=g2; ctx.fill();
  } else if (type==='halo') {
    // Sunray halo above head
    ctx.restore(); // exit scale context
    ctx.save();
    const haloX=cx, haloY=forehead.y-radY*0.25;
    const rays=16;
    for(let i=0;i<rays;i++){
      const a=(Math.PI*2/rays)*i + (tick*0.01);
      const inner=radX*0.6, outer=radX*1.4;
      const glow=ctx.createLinearGradient(
        haloX+Math.cos(a)*inner, haloY+Math.sin(a)*inner*0.35,
        haloX+Math.cos(a)*outer, haloY+Math.sin(a)*outer*0.35
      );
      glow.addColorStop(0,'rgba(255,220,50,0.55)');
      glow.addColorStop(1,'rgba(255,220,50,0)');
      ctx.beginPath();
      ctx.moveTo(haloX+Math.cos(a)*inner,    haloY+Math.sin(a)*inner*0.35);
      ctx.lineTo(haloX+Math.cos(a+0.15)*inner*1.05, haloY+Math.sin(a+0.15)*inner*0.35);
      ctx.lineTo(haloX+Math.cos(a+0.08)*outer,haloY+Math.sin(a+0.08)*outer*0.35);
      ctx.closePath();
      ctx.fillStyle=glow; ctx.fill();
    }
    // Halo ring
    ctx.beginPath(); ctx.ellipse(haloX,haloY,radX*0.75,radX*0.25,0,0,Math.PI*2);
    ctx.strokeStyle='rgba(255,215,0,0.8)'; ctx.lineWidth=4; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(haloX,haloY,radX*0.75,radX*0.25,0,0,Math.PI*2);
    ctx.strokeStyle='rgba(255,255,200,0.3)'; ctx.lineWidth=10; ctx.stroke();
    ctx.restore();
    return;
  } else {
    const map={warm:['rgba(255,160,60,0.38)','rgba(255,100,30,0)'],cool:['rgba(60,180,255,0.35)','rgba(30,100,220,0)'],neon:['rgba(200,0,255,0.40)','rgba(100,0,200,0)']};
    const [inner,outer]=map[type]||map.warm;
    const g=ctx.createRadialGradient(0,0,radX*0.1,0,0,radX);
    g.addColorStop(0,inner); g.addColorStop(1,outer);
    ctx.beginPath(); ctx.arc(0,0,radX,0,Math.PI*2); ctx.fillStyle=g; ctx.fill();
  }

  ctx.restore();
}

// =================================================================
//  PARTICLES
// =================================================================
function spawnParticles(lm, type) {
  if (type==='rain') { spawnRain(); return; }
  if (Math.random()>0.4) return;

  const forehead=px(lm,LM.FOREHEAD);
  const lt=px(lm,LM.LEFT_TEMPLE), rt=px(lm,LM.RIGHT_TEMPLE);

  const emojiMap={
    stars:   ['✨','⭐','🌟','💫'],
    hearts:  ['💖','💗','💕','❤️'],
    snow:    ['❄️','❅','❆','🌨️'],
    confetti:['🎊','🎉','🎈','🎀','🎁'],
    bubbles: ['🫧','⚪','🔵','🟣'],
  };
  const list = emojiMap[type]||['✨'];
  const emoji = list[Math.floor(Math.random()*list.length)];

  particles.push({
    x:    lt.x + Math.random()*(rt.x-lt.x),
    y:    forehead.y - 10,
    vx:   (Math.random()-0.5)*2.8,
    vy:   type==='snow' ? (0.3+Math.random()*0.8) : type==='bubbles' ? (-0.5-Math.random()) : (-1.8-Math.random()*2.2),
    size: 13+Math.random()*14,
    life: 1.0,
    decay:0.015+Math.random()*0.018,
    emoji,
    rot:  Math.random()*Math.PI*2,
    rotV: (Math.random()-0.5)*0.12,
  });
}

function updateParticles() {
  particles=particles.filter(p=>p.life>0);
  for(const p of particles){
    p.x+=p.vx; p.y+=p.vy; p.vy+=0.045; p.life-=p.decay; p.rot+=p.rotV;
    ctx.save(); ctx.globalAlpha=p.life;
    ctx.translate(p.x,p.y); ctx.rotate(p.rot);
    ctx.font=`${p.size}px serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(p.emoji,0,0);
    ctx.restore();
  }
}

// ── Rain ──────────────────────────────────────────────────────
function spawnRain() {
  if (Math.random()>0.6) return;
  raindrops.push({
    x: Math.random()*canvas.width, y:-10,
    vy: 8+Math.random()*6, vx: -1+Math.random()*2,
    len: 12+Math.random()*16,
    alpha: 0.4+Math.random()*0.4,
  });
}
function updateRain() {
  raindrops=raindrops.filter(r=>r.y<canvas.height);
  for(const r of raindrops){
    r.x+=r.vx; r.y+=r.vy;
    ctx.save();
    ctx.strokeStyle=`rgba(100,180,255,${r.alpha})`;
    ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(r.x,r.y); ctx.lineTo(r.x+r.vx*2,r.y+r.len); ctx.stroke();
    ctx.restore();
  }
}

// =================================================================
//  CAMERA
// =================================================================
async function startCamera() {
  setStatus('loading','Starting camera...');
  noCam.classList.add('hidden');
  try {
    const stream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,facingMode:'user'}});
    video.srcObject=stream;
    await new Promise(r=>video.onloadedmetadata=r);
    video.play();
    setStatus('loading','Loading Face Mesh model...');
    cameraObj=new Camera(video,{onFrame:async()=>{await faceMesh.send({image:video});},width:640,height:480});
    cameraObj.start(); cameraRunning=true;
    document.getElementById('btnStart').classList.add('hidden');
    document.getElementById('btnStop').classList.remove('hidden');
    setStatus('active','Face Mesh Active — 468 points!');
  } catch(e){
    noCam.classList.remove('hidden');
    setStatus('grey','Camera access denied');
    alert('Camera permission denied. Please allow camera access and reload.');
  }
}

function stopCamera(){
  cameraObj?.stop();
  video.srcObject?.getTracks().forEach(t=>t.stop());
  video.srcObject=null; cameraObj=null; cameraRunning=false;
  particles=[]; raindrops=[];
  ctx.clearRect(0,0,canvas.width,canvas.height);
  faceBadge.classList.add('hidden');
  noCam.classList.remove('hidden');
  document.getElementById('btnStart').classList.remove('hidden');
  document.getElementById('btnStop').classList.add('hidden');
  setStatus('grey','Camera stopped');
  fpsBadge.textContent='-- FPS';
}

// =================================================================
//  CAPTURE
// =================================================================
async function capturePhoto(){
  if(!cameraRunning){alert('Start the camera first!');return;}
  const snap=document.createElement('canvas');
  snap.width=canvas.width; snap.height=canvas.height;
  const sc=snap.getContext('2d');
  sc.save();sc.scale(-1,1);sc.drawImage(video,-snap.width,0,snap.width,snap.height);sc.restore();
  sc.save();sc.scale(-1,1);sc.drawImage(canvas,-snap.width,0,snap.width,snap.height);sc.restore();
  const imageData=snap.toDataURL('image/png');
  try{
    const res=await fetch('/save-photo',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({image:imageData,glasses:state.glasses,mask:state.mask,lighting:state.lighting,particles:state.particles})});
    const r=await res.json();
    if(r.success){photoCount++;document.getElementById('s-ph').textContent=photoCount;toast('📸 Photo saved!');loadGallery();}
    else throw new Error(r.error);
  }catch(e){
    const a=document.createElement('a');a.download=`ar-tryon-${Date.now()}.png`;a.href=imageData;a.click();
    toast('📸 Saved locally!');
  }
}

// =================================================================
//  GALLERY & DB
// =================================================================
async function loadGallery(){
  try{
    const data=await fetch('/photos').then(r=>r.json());
    const g=document.getElementById('gallery');
    if(!data.photos||data.photos.length===0){g.innerHTML='<p class="empty-msg">😮 No photos yet! Capture one!</p>';return;}
    g.innerHTML=data.photos.map(p=>`
      <div class="photo-card">
        <img src="/photos/${p.filename}" alt=""/>
        <div class="photo-info"><p>${p.filename.slice(0,14)}...</p><small>${p.glasses} | ${p.mask}</small></div>
        <button class="photo-del" onclick="deletePhoto('${p.filename}')">✕</button>
      </div>`).join('');
  }catch(e){}
}
async function deletePhoto(fn){
  try{await fetch(`/photos/${fn}`,{method:'DELETE'});loadGallery();toast('🗑️ Deleted!');}catch(e){}
}
async function loadDbStats(){
  try{
    const data=await fetch('/stats').then(r=>r.json());
    if(data.success){
      document.getElementById('db-sessions').textContent=data.total_sessions;
      document.getElementById('db-photos').textContent=data.total_photos;
      document.getElementById('db-top-gl').textContent=data.top_glasses?.glasses||'--';
      document.getElementById('db-top-mk').textContent=data.top_mask?.mask||'--';
    }
  }catch(e){}
}
async function logSession(){
  try{await fetch('/log-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(state)});}catch(e){}
}

// =================================================================
//  UI
// =================================================================
function setStatus(type,text){statusDot.className=`sdot ${type}`;statusText.textContent=text;}

function pick(el){
  const cat=el.dataset.cat, val=el.dataset.val;
  document.querySelectorAll(`.chip[data-cat="${cat}"]`).forEach(c=>c.classList.remove('active'));
  el.classList.add('active');
  state[cat]=val;
  if(cat==='particles'&&val==='none'){particles=[];raindrops=[];}
  document.getElementById('s-gl').textContent=state.glasses;
  document.getElementById('s-mk').textContent=state.mask;
  document.getElementById('s-lt').textContent=state.lighting;
  logSession();
}

function toggleMesh(cb){showMesh=cb.checked;}

function toast(msg){
  const t=document.getElementById('toast');
  t.textContent=msg; t.classList.remove('hidden');
  clearTimeout(t._t); t._t=setTimeout(()=>t.classList.add('hidden'),3000);
}

window.addEventListener('load',()=>{loadGallery();loadDbStats();});