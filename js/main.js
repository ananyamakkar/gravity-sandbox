import { createRenderer } from './renderer2d.js';
import { createWorld, addBody, removeBody, computeAccelerations, step, predictPath,
         diagnostics, radiusFromMass, handleCollisions, adaptiveDt } from './physics.js';
import { orbitalElements, sampleOrbit, findDominant, AU_YR_TO_KMS } from './orbits.js';
import { loadPreset } from './presets.js';
import { encodeScene, decodeScene } from './share.js';
import { findRocheBreak } from './roche.js';
import { discover, checkOrbits, checkSlingshot, resetLog, BODIES } from './discover.js';
import { play, getVolume, setVolume } from './sound.js';
import { createCamera, project, unproject } from './math3d.js';


const canvas = document.getElementById('view');
const renderer = createRenderer(canvas);


// ---- Camera ----
const cam = createCamera();
function resetCamera() {
    cam.target = [0, 0, 0];
    cam.yaw = 0.5;
    cam.pitch = Math.PI / 3;
    cam.distance = PRESET_DISTANCE;
}
let PRESET_DISTANCE = 8;
resetCamera();


// ---- World ----
const w = createWorld();
let currentPreset = 'earth';


// Loads the current scenario and returns it (so callers can read its defaults)
function initWorld() {
    const p = loadPreset(w, currentPreset);
    PRESET_DISTANCE = p.distance;
    cam.target = [0, 0, 0]; cam.distance = p.distance;
    renderer.clearTrails();
    return p;
}
initWorld();

window.addEventListener('resize', renderer.resize);
renderer.resize();
const W = () => window.innerWidth;
const H = () => window.innerHeight;


// ---- Conservation baseline ----
let base = diagnostics(w);
let lostE = 0;              // energy change caused by merges/bounces since the baseline
let lostL = [0, 0, 0];      // angular momentum change from merges/bounces
let merges = 0;
let bounces = 0;
function resetBaseline() {
    base = diagnostics(w);
    lostE = 0;
    lostL = [0, 0, 0];
    merges = 0;
    bounces = 0;
}


// ---- Time controls ----
const DT = 0.0005;
const MAX_SUBSTEPS = 1000; // raised from 200 so close encounters can use tiny steps
let speed = 0.5;             // simulated years per real second
let paused = false;
let stepOnce = false;
const playBtn = document.getElementById('btn-play');
const stepBtn = document.getElementById('btn-step');
const speedSlider = document.getElementById('speed');
const speedLabel = document.getElementById('speed-val');


function setPaused(p) {
    paused = p;
    playBtn.textContent = paused ? 'Play' : 'Pause';
}
playBtn.addEventListener('click', () => setPaused(!paused));
stepBtn.addEventListener('click', () => { setPaused(true); stepOnce = true; });


// Slider is log10(speed): -2 -> 0.01 yr/s, 2 -> 100 yr/s
function setSpeed(v) {
    speed = v;
    speedSlider.value = Math.log10(v);
    speedLabel.textContent = v.toFixed(v < 1 ? 2 : 1) + ' yr/s';
}
speedSlider.addEventListener('input', () => setSpeed(Math.pow(10, Number(speedSlider.value))));


// Selection (declared early because Restart and the scenario dropdown use it)
let selected = -1;
let followIdx = -1; // body the camera is locked onto, or -1


// ---- Tools: Launch / Select / Move / Delete ----
let tool = 'launch';
let moveIdx = -1;      // body currently being dragged by the Move tool
const toolBtns = document.querySelectorAll('#tools button');
toolBtns.forEach((b) => {
    b.addEventListener('click', () => {
        tool = b.dataset.tool;
        toolBtns.forEach((x) => x.classList.toggle('active', x === b));
        canvas.style.cursor =
            tool === 'delete' ? 'not-allowed' :
            tool === 'move'   ? 'grab' : 'crosshair';
    });
});


// Each scenario can set its natural scale mode, speed and launch strength
function applyPresetDefaults(p) {
    document.getElementById('relativity').checked = w.gr > 0;
    applyScale(p.trueScale === true);
    setSpeed(p.speed !== undefined ? p.speed : 0.5);
    setGain(p.gain !== undefined ? p.gain : 4);
    document.getElementById('chaos-note').hidden = !p.chaotic;
}


// Integrator choice, restart, and scenario choice
let method = 'verlet';
document.getElementById('method').addEventListener('change', (e) => {
    method = e.target.value;
    resetBaseline();
});
let collisionMode = 'merge';
document.getElementById('collide').addEventListener('change', (e) => {
    collisionMode = e.target.value;
});
document.getElementById('btn-restart').addEventListener('click', () => {
    applyPresetDefaults(initWorld());
    selected = -1;
    setFollow(-1);
    resetBaseline();
});
document.getElementById('preset').addEventListener('change', (e) => {
    currentPreset = e.target.value;
    applyPresetDefaults(initWorld());
    selected = -1;
    setFollow(-1);
    resetBaseline();
});


// Reverse time and adaptive timestep
let reversed = false;
let adaptive = true;
const revBtn = document.getElementById('btn-rev');
revBtn.addEventListener('click', () => {
    reversed = !reversed;
    revBtn.textContent = reversed ? 'Forward' : 'Reverse';
});
document.getElementById('adaptive').addEventListener('change', (e) => {
    adaptive = e.target.checked;
});


window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
        setPaused(!paused);
    }
});


// ---- UI: launch body type + mass ----
// Masses in solar masses (M☉)
const BODY_TYPES = {
    star: 1,           // Sun-like
    reddwarf: 0.2,
    giant: 9.5e-4,     // Jupiter
    rocky: 3e-6,       // Earth-ish
    moon: 3.7e-8,      // our Moon
    asteroid: 4.7e-10, // Ceres
    comet: 1e-16,      // tiny: gravitationally a test particle
};
let launchMass = BODY_TYPES.rocky;
const typeSelect = document.getElementById('body-type');
const massSlider = document.getElementById('mass');
const massLabel = document.getElementById('mass-val');


function fmtMass(m) {
    if (m >= 0.01) return m.toFixed(2) + ' M☉';
    const earth = m / 3.003e-6;
    if (earth >= 0.01) return earth.toFixed(earth < 10 ? 2 : 1) + ' M⊕';
    return m.toExponential(1) + ' M☉';
}
function setLaunchMass(m) {
    launchMass = m;
    massSlider.value = Math.log10(m);
    massLabel.textContent = fmtMass(m);
}
typeSelect.addEventListener('change', () => {
    const m = BODY_TYPES[typeSelect.value];
    if (m !== undefined) setLaunchMass(m); // "custom" keeps the current mass
});
// Slider is log10(mass): -17 -> 1e-17 M☉, 1.5 -> ~31 M☉
massSlider.addEventListener('input', () => {
    launchMass = Math.pow(10, Number(massSlider.value));
    massLabel.textContent = fmtMass(launchMass);
    typeSelect.value = 'custom';
});
setLaunchMass(launchMass);


// ---- UI: inclination slider ----
const inclSlider = document.getElementById('incl');
const inclLabel = document.getElementById('incl-val');
let inclination = 0;
inclSlider.addEventListener('input', () => {
    inclination = Number(inclSlider.value);
    inclLabel.textContent = inclination + '°';
});


// ---- UI: launch height slider ----
// The click is projected onto the horizontal plane z = launchHeight.
const heightSlider = document.getElementById('height');
const heightLabel = document.getElementById('height-val');
let launchHeight = 0;
heightSlider.addEventListener('input', () => {
    launchHeight = Number(heightSlider.value);
    heightLabel.textContent = launchHeight.toFixed(2) + ' AU';
});


// ---- UI: launch strength (drag distance in AU -> launch speed in AU/yr) ----
// Slider is log10(gain): 0 -> x1, 4 -> x10000. Small systems (Earth-Moon) need a big gain.
const gainSlider = document.getElementById('gain');
const gainLabel = document.getElementById('gain-val');
let launchGain = 4;
function setGain(g) {
    launchGain = g;
    gainSlider.value = Math.log10(g);
    gainLabel.textContent = '×' + (g >= 100 ? g.toFixed(0) : g.toFixed(1));
}
gainSlider.addEventListener('input', () => setGain(Math.pow(10, Number(gainSlider.value))));


// ---- UI: trail length (0 = off) ----
const trailSlider = document.getElementById('trail');
const trailLabel = document.getElementById('trail-val');
trailSlider.addEventListener('input', () => {
    const n = Number(trailSlider.value);
    renderer.setTrailLength(n);
    trailLabel.textContent = n === 0 ? 'off' : n;
});


// ---- UI: softening (log10 of ε in AU) ----
const softSlider = document.getElementById('soft');
const softLabel = document.getElementById('soft-val');
softSlider.addEventListener('input', () => {
    w.softening = Math.pow(10, Number(softSlider.value));
    softLabel.textContent = w.softening.toExponential(1) + ' AU';
    computeAccelerations(w); // keep Verlet's stored accelerations consistent
    resetBaseline();          // the potential energy formula just changed
});


// ---- Momentum zeroing ----
// Subtracts the centre-of-mass velocity from every body, so the system's
// total momentum is zero and it stops drifting across the screen.
function zeroMomentum() {
    let mx = 0, my = 0, mz = 0, m = 0;
    for (let i = 0; i < w.n; i++) {
        mx += w.mass[i] * w.vx[i];
        my += w.mass[i] * w.vy[i];
        mz += w.mass[i] * w.vz[i];
        m += w.mass[i];
    }
    if (m === 0) return;
    for (let i = 0; i < w.n; i++) {
        w.vx[i] -= mx / m;
        w.vy[i] -= my / m;
        w.vz[i] -= mz / m;
    }
    resetBaseline();
}
let autoZero = true;
document.getElementById('btn-zero').addEventListener('click', zeroMomentum);
document.getElementById('autozero').addEventListener('change', (e) => {
    autoZero = e.target.checked;
});


// ---- UI: camera buttons ----
document.getElementById('btn-top').addEventListener('click', () => { cam.pitch = Math.PI / 2; });
document.getElementById('btn-side').addEventListener('click', () => { cam.pitch = 0.05; });
document.getElementById('btn-bottom').addEventListener('click', () => { cam.pitch = -Math.PI / 2; });
document.getElementById('btn-reset').addEventListener('click', () => { setFollow(-1); resetCamera(); });


// ---- UI: slow auto-rotate ----
let autoRotate = false;
const AUTO_ROTATE_SPEED = 0.15;   // radians per real second (about 42 s per full turn)
document.getElementById('auto-rotate').addEventListener('change', (e) => {
    autoRotate = e.target.checked;
});


// ---- UI: follow camera ----
const followBtn = document.getElementById('btn-follow');
function setFollow(i) {
    followIdx = i;
    followBtn.textContent = i >= 0 ? 'Unfollow' : 'Follow selected';
}
followBtn.addEventListener('click', () => {
    if (followIdx >= 0) setFollow(-1);
    else if (selected >= 0 && selected < w.n) setFollow(selected);
});


const orthoBtn = document.getElementById('btn-ortho');
orthoBtn.addEventListener('click', () => {
    cam.ortho = !cam.ortho;
    orthoBtn.textContent = cam.ortho ? 'Orthographic' : 'Perspective';
});


// ---- UI: overlay toggles ----
document.getElementById('ov-com').addEventListener('change', (e) => {
    renderer.setShowCOM(e.target.checked);
});
document.getElementById('ov-vel').addEventListener('change', (e) => {
    renderer.setShowVel(e.target.checked);
});
document.getElementById('ov-acc').addEventListener('change', (e) => {
    renderer.setShowAcc(e.target.checked);
});
document.getElementById('ov-hill').addEventListener('change', (e) => {
    renderer.setShowHill(e.target.checked);
});
document.getElementById('ov-hz').addEventListener('change', (e) => {
    renderer.setShowHZ(e.target.checked);
});
document.getElementById('ov-plane').addEventListener('change', (e) => {
    renderer.setShowPlane(e.target.checked);
});
document.getElementById('ov-scale').addEventListener('change', (e) => {
    renderer.setShowScaleBar(e.target.checked);
});
document.getElementById('ov-field').addEventListener('change', (e) => {
    renderer.setShowField(e.target.checked);
});
document.getElementById('ov-gizmo').addEventListener('change', (e) => {
    renderer.setShowGizmo(e.target.checked);
});
document.getElementById('ov-edge').addEventListener('change', (e) => {
    renderer.setShowEdgeGlow(e.target.checked);
});
document.getElementById('ov-nebula').addEventListener('change', (e) => {
    renderer.setShowNebula(e.target.checked);
});


// ---- UI: visual vs true scale ----
let trueScale = false;
const scaleBtn = document.getElementById('btn-scale');
const scaleNote = document.getElementById('scale-note');
function applyScale(v) {
    trueScale = v;
    renderer.setTrueScale(v);
    scaleBtn.textContent = v ? 'True scale' : 'Visual scale';
    scaleNote.textContent = v
        ? 'True sizes · merges only on real contact'
        : 'Sizes exaggerated · merges at 30× radius';
}
scaleBtn.addEventListener('click', () => applyScale(!trueScale));


// ---- Launch velocity ----
function launchVelocity(start, current) {
    const dx = (start[0] - current[0]) * launchGain;
    const dy = (start[1] - current[1]) * launchGain;
    const spd = Math.hypot(dx, dy);
    const i = (inclination * Math.PI) / 180;
    const c = Math.cos(i);
    const v = [dx * c, dy * c, spd * Math.sin(i)];
    if (followIdx >= 0 && followIdx < w.n) { // launch velocity is relative to the followed body
        v[0] += w.vx[followIdx]; v[1] += w.vy[followIdx]; v[2] += w.vz[followIdx];
    }
    return v;
}


// ---- Picking: nearest body to the click, in screen space ----
function pickBody(sx, sy) {
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < w.n; i++) {
        const p = project(cam, [w.px[i], w.py[i], w.pz[i]], W(), H());
        if (!p) continue;
        const d = Math.hypot(p.x - sx, p.y - sy);
        const tolerance = 16;
        if (d > tolerance) continue;
        const score = d + p.depth * 0.01;
        if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
}


// ---- Info panel ----
const infoEl = document.getElementById('info');
const fmt = (x, d = 3) => (x === null || x === undefined ? '—' : Number(x).toFixed(d));
const row = (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`;


function updateInfo() {
    if (selected < 0 || selected >= w.n) {
        infoEl.hidden = true;
        return;
    }
    infoEl.hidden = false;
    const i = selected;
    const el = orbitalElements(w, i);
    let html = `<h3>Body #${i}</h3>`;
    html += row('Mass', fmtMass(w.mass[i]));
    html += row('Position (AU)', `${fmt(w.px[i], 2)}, ${fmt(w.py[i], 2)}, ${fmt(w.pz[i], 2)}`);
    if (!el) {
        html += '<div class="sec">No other bodies</div>';
        infoEl.innerHTML = html;
        return;
    }
    html += `<div class="sec">Around body #${el.dominant}</div>`;
    html += row('Distance', fmt(el.dist, 3) + ' AU');
    html += row('Speed', fmt(el.speed * AU_YR_TO_KMS, 2) + ' km/s');
    html += row('Circular speed', fmt(el.vCirc * AU_YR_TO_KMS, 2) + ' km/s');
    html += row('Escape speed', fmt(el.vEsc * AU_YR_TO_KMS, 2) + ' km/s');
    html += `<div class="sec">Orbit</div>`;
    html += row('Type', el.type + (el.bound ? ' (bound)' : ' (escaping)'));
    html += row('Eccentricity', fmt(el.ecc, 4));
    html += row('Semi-major axis', el.type === 'parabolic' ? '∞' : fmt(el.a, 3) + ' AU');
    html += row('Periapsis', fmt(el.peri, 3) + ' AU');
    html += row('Apoapsis', el.apo === null ? '—' : fmt(el.apo, 3) + ' AU');
    html += row('Period', el.period === null ? '—' : fmt(el.period, 3) + ' yr');
    html += `<div class="sec">Orientation</div>`;
    html += row('Inclination', fmt(el.incl, 1) + '°' + (el.retrograde ? ' (retrograde)' : ''));
    html += row('Ascending node Ω', el.node === null ? '—' : fmt(el.node, 1) + '°');
    html += row('Arg. periapsis ω', el.argPeri === null ? '—' : fmt(el.argPeri, 1) + '°');
    html += row('True anomaly ν', el.nu === null ? '—' : fmt(el.nu, 1) + '°');
    infoEl.innerHTML = html;
}


// ---- Edit panel: change mass and radius of the selected body ----
// The panel is built ONCE per selected body (not every refresh), otherwise
// rewriting its HTML would reset the sliders while you drag them.
const editEl = document.getElementById('edit');
const AU_KM = 149597870.7;
let editFor = -1;   // which body the panel is currently built for

function fmtRadius(r) {
    const km = r * AU_KM;
    return km >= 10 ? Math.round(km).toLocaleString() + ' km' : km.toPrecision(2) + ' km';
}

function buildEdit(i) {
    editEl.innerHTML = `
        <h3>Edit body #${i}</h3>
        <label>Mass: <span id="edit-mass-val"></span>
          <input id="edit-mass" type="range" min="-17" max="1.5" step="0.01">
        </label>
        <label>Radius: <span id="edit-rad-val"></span>
          <input id="edit-rad" type="range" min="-9" max="-1" step="0.01">
        </label>
        <label>Color:
          <input id="edit-color" type="color" value="#cccccc">
        </label>
        <button id="edit-color-auto">Auto color</button>
        <div class="hint">Changing mass resets radius to match (constant density).
        Radius affects collisions and True-scale drawing.</div>`;

    const massIn  = document.getElementById('edit-mass');
    const massVal = document.getElementById('edit-mass-val');
    const radIn   = document.getElementById('edit-rad');
    const radVal  = document.getElementById('edit-rad-val');
    const colIn   = document.getElementById('edit-color');

    const showMass = () => {
        massVal.textContent = fmtMass(w.mass[i]);
        massIn.value = Math.log10(Math.max(w.mass[i], 1e-30));
    };
    const showRad = () => {
        radVal.textContent = fmtRadius(w.radius[i]);
        radIn.value = Math.log10(Math.max(w.radius[i], 1e-12));
    };
    showMass();
    showRad();

    massIn.addEventListener('input', () => {
        if (selected !== i || i >= w.n) return;
        w.mass[i] = Math.pow(10, Number(massIn.value));
        w.radius[i] = radiusFromMass(w.mass[i]);
        computeAccelerations(w);   // forces changed, so refresh stored accelerations
        resetBaseline();           // total energy changed on purpose
        showMass();
        showRad();
    });

    radIn.addEventListener('input', () => {
        if (selected !== i || i >= w.n) return;
        w.radius[i] = Math.pow(10, Number(radIn.value));
        showRad();
    });

    // ---- color ----
    const hexToRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
    const rgbToHex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    if (w.color[i]) colIn.value = rgbToHex(w.color[i]);

    colIn.addEventListener('input', () => {
        if (selected !== i || i >= w.n) return;
        w.color[i] = hexToRgb(colIn.value);
    });

    document.getElementById('edit-color-auto').addEventListener('click', () => {
        if (selected !== i || i >= w.n) return;
        w.color[i] = null;
        colIn.value = '#cccccc';
    });
}

function updateEdit() {
    if (selected < 0 || selected >= w.n) {
        editEl.hidden = true;
        editFor = -1;
        return;
    }
    editEl.hidden = false;
    if (editFor !== selected) {
        editFor = selected;
        buildEdit(selected);
    }
}


// ---- Simulated clock ----
const clockEl = document.getElementById('clock');
function updateClock() {
    const t = w.time;
    const days = t * 365.25;
    const text = Math.abs(t) >= 1
      ? `t = ${t.toFixed(3)} yr`
      : `t = ${days.toFixed(1)} days`;
    clockEl.textContent = text + (reversed ? '     ⏪' : '');
}


// ---- Conservation panel ----
const consEl = document.getElementById('cons');
const vmag = (v) => Math.hypot(v[0], v[1], v[2]);
const pct = (x) => {
    const p = x * 100;
    return (Math.abs(p) < 1e-12 ? '0' : p.toExponential(2)) + ' %';
};
function updateConservation() {
    const d = diagnostics(w);
    const E0 = Math.abs(base.energy);

    // add the merge/bounce ledger back, so only real integration error shows as drift
    const dE = E0 > 0 ? (d.energy + lostE - base.energy) / E0 : 0;
    const dPvec = [d.P[0] - base.P[0], d.P[1] - base.P[1], d.P[2] - base.P[2]];
    const dP = base.pscale > 0 ? vmag(dPvec) / base.pscale : 0;
    const dLvec = [d.L[0] + lostL[0] - base.L[0],
                   d.L[1] + lostL[1] - base.L[1],
                   d.L[2] + lostL[2] - base.L[2]];
    const L0 = vmag(base.L);
    const dL = L0 > 0 ? vmag(dLvec) / L0 : 0;

    let html = '<h3>Conservation</h3>';
    html += row('Total energy', d.energy.toExponential(4) + ' M☉AU²/yr²');
    html += row('Energy drift', pct(dE));
    html += row('Momentum |P|', vmag(d.P).toExponential(3));
    html += row('Momentum drift', pct(dP));
    html += row('Ang. momentum |L|', vmag(d.L).toExponential(4));
    html += row('Ang. mom. drift', pct(dL));
    if (merges > 0 || bounces > 0) {
        html += `<div class="sec">Merges: ${merges} · Bounces: ${bounces}</div>`;
        html += row('Energy offset', pct(E0 > 0 ? lostE / E0 : 0));
        html += row('Ang. mom. offset', pct(L0 > 0 ? vmag(lostL) / L0 : 0));
    }
    html += `<div class="sec">Baseline resets on launch, delete, move or edit</div>`;
    consEl.innerHTML = html;
}


// ---- Deleting a body ----
function deleteBody(i) {
    const { removed, moved } = removeBody(w, i);
    renderer.removeTrail(removed, moved);

    if (selected === removed) selected = -1;
    else if (selected === moved) selected = removed;

    if (followIdx === removed) setFollow(-1);
    else if (followIdx === moved) followIdx = removed;

    resetBaseline();
}


// ---- Ghost orbit plane while aiming ----
// Which body pulls hardest at point p? (largest m / d²)
function dominantAt(p) {
    let best = -1, bestPull = 0;
    for (let j = 0; j < w.n; j++) {
        const dx = w.px[j] - p[0], dy = w.py[j] - p[1], dz = w.pz[j] - p[2];
        const pull = w.mass[j] / (dx * dx + dy * dy + dz * dz + 1e-12);
        if (pull > bestPull) { bestPull = pull; best = j; }
    }
    return best;
}

// The orbital plane a body launched from `start` with velocity `vel` would have
function aimPlane(start, vel) {
    const j = dominantAt(start);
    if (j < 0) return null;
    const r = [start[0] - w.px[j], start[1] - w.py[j], start[2] - w.pz[j]];
    const v = [vel[0] - w.vx[j], vel[1] - w.vy[j], vel[2] - w.vz[j]];
    const h = [r[1] * v[2] - r[2] * v[1],
               r[2] * v[0] - r[0] * v[2],
               r[0] * v[1] - r[1] * v[0]];          // h = r × v (plane normal)
    const rl = Math.hypot(r[0], r[1], r[2]);
    const hl = Math.hypot(h[0], h[1], h[2]);
    if (rl < 1e-12 || hl < 1e-12) return null;
    const pHat = r.map((x) => x / rl);
    const hHat = h.map((x) => x / hl);
    const qHat = [hHat[1] * pHat[2] - hHat[2] * pHat[1],
                  hHat[2] * pHat[0] - hHat[0] * pHat[2],
                  hHat[0] * pHat[1] - hHat[1] * pHat[0]];   // qHat = hHat × pHat
    return { center: [w.px[j], w.py[j], w.pz[j]], pHat, qHat, R: rl * 1.3 };
}


// ---- Input ----
let mode = null;
let lastX = 0, lastY = 0;
let downX = 0, downY = 0;
let aim = null;
const CLICK_THRESHOLD = 5;


canvas.addEventListener('contextmenu', (e) => e.preventDefault());


canvas.addEventListener('pointerdown', (e) => {
    lastX = downX = e.clientX;
    lastY = downY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
        e.preventDefault();
        setFollow(-1);
        mode = 'pan';
    } else if (e.button === 0) {
        if (tool === 'launch') {
            const p = unproject(cam, e.clientX, e.clientY, W(), H(), launchHeight);
            if (p) {
                mode = 'launch';
                aim = { start: p, current: p, path: null };
            }
        } else if (tool === 'move') {
            const i = pickBody(e.clientX, e.clientY);
            if (i >= 0) {
                moveIdx = i;
                selected = i;
                mode = 'move';
                canvas.style.cursor = 'grabbing';
            }
        } else {
            mode = 'pick';   // Select / Delete start by clicking a body
        }
    } else {
        mode = 'rotate';
    }
});


canvas.addEventListener('pointermove', (e) => {
    if (mode === 'rotate') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        cam.yaw -= dx * 0.005;
        cam.pitch = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, cam.pitch + dy * 0.005));
    } else if (mode === 'pan') {
        const p0 = unproject(cam, lastX, lastY, W(), H(), 0);
        const p1 = unproject(cam, e.clientX, e.clientY, W(), H(), 0);
        if (p0 && p1) {
            cam.target = [
                cam.target[0] + (p0[0] - p1[0]),
                cam.target[1] + (p0[1] - p1[1]),
                cam.target[2],
            ];
        }
    } else if (mode === 'launch') {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved >= CLICK_THRESHOLD) {
            const p = unproject(cam, e.clientX, e.clientY, W(), H(), launchHeight);
            if (p) {
                aim.current = p;
                const vel = launchVelocity(aim.start, p);
                aim.path = predictPath(w, aim.start, vel, launchMass, Math.round(previewYears / 0.002), 0.002, followIdx);
                aim.plane = aimPlane(aim.start, vel);
                // guess the outcome, judged against the heaviest body
let s = 0;
for (let i = 1; i < w.n; i++) if (w.mass[i] > w.mass[s]) s = i;
const rel = [aim.start[0] - w.px[s], aim.start[1] - w.py[s], aim.start[2] - w.pz[s]];
const v = [vel[0] - w.vx[s], vel[1] - w.vy[s], vel[2] - w.vz[s]];
const r = Math.hypot(...rel), speedNow = Math.hypot(...v), mu = 39.478 * w.mass[s];
const energy = speedNow * speedNow / 2 - mu / r;
const h = Math.hypot(rel[1] * v[2] - rel[2] * v[1], rel[2] * v[0] - rel[0] * v[2],
                     rel[0] * v[1] - rel[1] * v[0]);
const ecc = Math.sqrt(Math.max(0, 1 + 2 * energy * h * h / (mu * mu)));
const closest = h * h / (mu * (1 + ecc));
const inward = rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2] < 0;
const hit = (trueScale ? 1 : COLLISION_SCALE) * (w.radius[s] + radiusFromMass(launchMass));

aim.verdict = closest < hit && (energy < 0 || inward) ? 'CRASH!'
            : energy >= 0 ? 'ESCAPE!' : 'ORBIT!';
aim.power = Math.min(1, speedNow / (1.6 * Math.sqrt(mu / r)));
            }
        }
    } else if (mode === 'move' && moveIdx >= 0 && moveIdx < w.n) {
        // slide along the horizontal plane at the body's own height
        const p = unproject(cam, e.clientX, e.clientY, W(), H(), w.pz[moveIdx]);
        if (p) {
            w.px[moveIdx] = p[0];
            w.py[moveIdx] = p[1];
            computeAccelerations(w);
        }
    }
    lastX = e.clientX;
    lastY = e.clientY;
});


canvas.addEventListener('pointerup', (e) => {
    if (mode === 'pick') {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved < CLICK_THRESHOLD) {
            const i = pickBody(e.clientX, e.clientY);
            if (tool === 'select') selected = i;
            else if (tool === 'delete' && i >= 0) { const isSun = w.mass[i] > 0.05; deleteBody(i); rakaSay(isSun ? 'sun' : 'delete'); }
        }
    }
    if (mode === 'move') {
        moveIdx = -1;
        canvas.style.cursor = 'grab';
        resetBaseline();   // moving a body changes total energy
    }
    if (mode === 'launch' && aim) {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved < CLICK_THRESHOLD) {
            selected = pickBody(e.clientX, e.clientY);
        } else {
            const vel = launchVelocity(aim.start, aim.current);
            const id = addBody(w, { pos: aim.start, vel, mass: launchMass, radius: radiusFromMass(launchMass) });
            w.mine[id] = w.time;
            play('launch');
            explainBody(typeSelect.value);
            countLaunch(typeSelect.value);
            computeAccelerations(w);
            if (autoZero) zeroMomentum();
            resetBaseline();
        }
    }
    mode = null;
    aim = null;
    canvas.releasePointerCapture(e.pointerId);
});


canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.distance *= Math.exp(e.deltaY * 0.001);
    cam.distance = Math.min(200, Math.max(0.004, cam.distance));
}, { passive: false });

// ---- Share links ----
const shareBtn = document.getElementById('btn-share');
shareBtn.addEventListener('click', async () => {
    location.hash = encodeScene(w, {
        speed, gain: launchGain, trueScale, method, collisionMode,
        cam: { target: cam.target, yaw: cam.yaw, pitch: cam.pitch,
               distance: cam.distance },
    });
    try {
        await navigator.clipboard.writeText(location.href);
        shareBtn.textContent = 'Copied!';
    } catch {
        shareBtn.textContent = 'Copy it from the address bar';
    }
    setTimeout(() => { shareBtn.textContent = 'Copy share link'; }, 2000);
});

function loadFromHash() {
    if (!location.hash) return;
    const s = decodeScene(w, location.hash.slice(1));
    if (!s) return;
    applyScale(s.trueScale);
    setSpeed(s.speed);
    setGain(s.gain);
    method = document.getElementById('method').value = s.method;
    collisionMode = document.getElementById('collide').value = s.collisionMode;
    Object.assign(cam, s.cam);
    selected = -1;
    setFollow(-1);
    renderer.clearTrails();
    resetBaseline();
}
window.addEventListener('hashchange', loadFromHash);
loadFromHash();

// ---- Save / Load in this browser ----
const saveBtn = document.getElementById('btn-save');
const loadBtn = document.getElementById('btn-load');
const SAVE_KEY = 'gravity-sandbox-save';

function flash(btn, text) {
    const original = btn.id === 'btn-save' ? 'Save' : 'Load';
    btn.textContent = text;
    setTimeout(() => { btn.textContent = original; }, 1500);
}

saveBtn.addEventListener('click', () => {
    const scene = encodeScene(w, {
        speed, gain: launchGain, trueScale, method, collisionMode,
        cam: { target: cam.target, yaw: cam.yaw, pitch: cam.pitch,
               distance: cam.distance },
    });
    try {
        localStorage.setItem(SAVE_KEY, scene);
        flash(saveBtn, 'Saved!');
    } catch {
        flash(saveBtn, 'Could not save');
    }
});

loadBtn.addEventListener('click', () => {
    const scene = localStorage.getItem(SAVE_KEY);
    if (!scene) {
        flash(loadBtn, 'Nothing saved');
        return;
    }
    history.replaceState(null, '', '#' + scene);
    loadFromHash();
    flash(loadBtn, 'Loaded!');
});

// ---- Screenshot ----
document.getElementById('btn-shot').addEventListener('click', () => {
    canvas.toBlob((blob) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'gravity-sandbox.png';
        link.click();
        URL.revokeObjectURL(link.href);
    });
});

// ---- Touch: pinch to zoom, two-finger drag to rotate ----
const fingers = new Map();   // fingers currently on the screen
let gesture = false;         // true once a second finger touches

function fingerInfo() {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
             d: Math.hypot(a.x - b.x, a.y - b.y) };
}

function onTouch(e) {
    if (e.pointerType !== 'touch') return;   // leave the mouse alone

    if (e.type === 'pointerdown') {
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size >= 2) {             // cancel the one-finger action
            gesture = true;
            mode = null;
            aim = null;
            moveIdx = -1;
        }
    } else if (e.type === 'pointermove') {
        if (!fingers.has(e.pointerId)) return;
        const before = fingers.size === 2 ? fingerInfo() : null;
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (before) {
            const now = fingerInfo();
            if (now.d > 0) {
                cam.distance = Math.min(200, Math.max(0.004, cam.distance * before.d / now.d));
            }
            cam.yaw -= (now.x - before.x) * 0.005;
            cam.pitch = Math.min(Math.PI / 2,
                        Math.max(-Math.PI / 2, cam.pitch + (now.y - before.y) * 0.005));
        }
    } else {                                 // finger lifted or cancelled
        fingers.delete(e.pointerId);
    }

    // while pinching, stop the normal launch/select code from running
    if (gesture) e.stopImmediatePropagation();
    if (fingers.size === 0) gesture = false;
}

for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    canvas.addEventListener(type, onTouch, { capture: true });
}

// ---- Phone menu button ----
const toolbar = document.getElementById('toolbar');
document.getElementById('btn-menu').addEventListener('click', () => {
    toolbar.classList.toggle('closed');
});
if (window.innerWidth <= 700) toolbar.classList.add('closed');

// ---- Tooltips ----
const TIPS = {
    speed: 'How many simulated years pass each real second',
    method: 'How motion is calculated. Verlet keeps energy steady; Euler drifts',
    adaptive: 'Takes smaller steps when bodies get close, for accuracy',
    collide: 'Merge: bodies combine. Bounce: they rebound',
    incl: 'Tilts the launch out of the flat reference plane',
    height: 'Starts the body above or below the reference plane',
    gain: 'How fast a body launches for the same drag length',
    soft: 'Weakens gravity at very short range to avoid extreme forces',
    'btn-zero': 'Stops the whole system from drifting across the screen',
    'ov-com': 'Center of mass: the balance point of the system',
    'ov-hill': "Hill sphere: where a body's own gravity can hold a moon",
    'ov-hz': 'Habitable zone: where liquid water could exist',
    'btn-ortho': 'Switch between perspective and true-proportion views',
};

for (const [id, tip] of Object.entries(TIPS)) {
    const el = document.getElementById(id);
    if (el) (el.closest('label') || el).title = tip;
}

// ---- Relativity toggle ----
document.getElementById('relativity').addEventListener('change', (e) => {
    w.gr = e.target.checked ? 100000 : 0;
    computeAccelerations(w);
    resetBaseline();
});

// ---- Preview length ----
var previewYears = 0.8;
document.getElementById('preview').addEventListener('input', (e) => {
    previewYears = Number(e.target.value);
    document.getElementById('preview-val').textContent = previewYears;
});

// ---- Flatten: rotate the system so an orbit lies on the grid ----
document.getElementById('btn-flatten').addEventListener('click', () => {
    let total = 0, c = [0, 0, 0], cv = [0, 0, 0];
    for (let i = 0; i < w.n; i++) {
        const m = w.mass[i];
        total += m;
        c[0] += m * w.px[i]; c[1] += m * w.py[i]; c[2] += m * w.pz[i];
        cv[0] += m * w.vx[i]; cv[1] += m * w.vy[i]; cv[2] += m * w.vz[i];
    }
    if (!total) return;
    c = c.map((x) => x / total);
    cv = cv.map((x) => x / total);

    // Which spin should point "up"? The selected orbit, or the whole system
    const parent = selected >= 0 && selected < w.n ? findDominant(w, selected) : -1;
    let hx = 0, hy = 0, hz = 0;
    for (let i = 0; i < w.n; i++) {
        if (parent >= 0 && i !== selected) continue;
        const o = parent >= 0 ? [w.px[parent], w.py[parent], w.pz[parent]] : c;
        const ov = parent >= 0 ? [w.vx[parent], w.vy[parent], w.vz[parent]] : cv;
        const x = w.px[i] - o[0], y = w.py[i] - o[1], z = w.pz[i] - o[2];
        const u = w.vx[i] - ov[0], v = w.vy[i] - ov[1], q = w.vz[i] - ov[2];
        hx += w.mass[i] * (y * q - z * v);
        hy += w.mass[i] * (z * u - x * q);
        hz += w.mass[i] * (x * v - y * u);
    }
    const len = Math.hypot(hx, hy, hz);
    if (!len) return;

    const cos = hz / len;
    const sin = Math.hypot(hx, hy) / len;
    const kx = sin > 1e-12 ? hy / len / sin : 1;   // axis to turn around
    const ky = sin > 1e-12 ? -hx / len / sin : 0;

    function turn(x, y, z) {
        const d = (kx * x + ky * y) * (1 - cos);
        return [x * cos + ky * z * sin + kx * d,
                y * cos - kx * z * sin + ky * d,
                z * cos + (kx * y - ky * x) * sin];
    }

    for (let i = 0; i < w.n; i++) {
        const p = turn(w.px[i] - c[0], w.py[i] - c[1], w.pz[i] - c[2]);
        w.px[i] = c[0] + p[0]; w.py[i] = c[1] + p[1]; w.pz[i] = c[2] + p[2];
        [w.vx[i], w.vy[i], w.vz[i]] = turn(w.vx[i], w.vy[i], w.vz[i]);
    }
    computeAccelerations(w);
    renderer.clearTrails();
    resetBaseline();
});

// ---- Settings menu with fold-out categories ----
const $ = (id) => document.getElementById(id);
const field = (id) => $(id).closest('label');

function buttonRow(...ids) {
    const row = document.createElement('div');
    row.className = 'btn-row';
    row.append(...ids.map($));
    return row;
}

function section(title, items) {
    const box = document.createElement('details');
    box.name = 'settings';              // only one stays open at a time
    const head = document.createElement('summary');
    head.textContent = title;
    box.append(head, ...items);
    return box;
}

const drawer = document.createElement('div');
drawer.id = 'drawer';
drawer.hidden = true;

const advanced = section('Advanced', [
    field('preset'),
    buttonRow('btn-step', 'btn-rev', 'btn-zero', 'btn-flatten'),
    ...['method', 'adaptive', 'soft', 'collide', 'relativity', 'roche', 'autozero',
        'ov-vel', 'ov-acc', 'ov-hill', 'ov-hz', 'ov-plane', 'ov-field'].map(field),
]);

drawer.append(
    section('Launch', ['height', 'gain', 'preview'].map(field)),
    section('View', [
        buttonRow('btn-top', 'btn-side', 'btn-bottom', 'btn-reset',
                  'btn-ortho', 'btn-scale', 'btn-follow'),
        field('auto-rotate'), $('scale-note'),
    ]),
    section('Display', ['trail', 'ov-com', 'ov-scale', 'ov-gizmo',
                        'ov-edge', 'ov-nebula'].map(field)),
    section('Save & Share', [buttonRow('btn-save', 'btn-load', 'btn-share', 'btn-shot')]),
    advanced,
);

document.querySelector('#toolbar .sec-title').remove();

const gearBtn = document.createElement('button');
gearBtn.textContent = 'Settings';
gearBtn.id = 'btn-gear';
$('toolbar').append(gearBtn, drawer);

function showReadouts() {
    $('cons').hidden = !advanced.open;
}
gearBtn.addEventListener('click', () => {
    drawer.hidden = !drawer.hidden;
    showReadouts();
});
advanced.addEventListener('toggle', showReadouts);
showReadouts();

// ---- Bottom hotbar ----
document.body.append(document.getElementById('tools'));

setInterval(() => { if (!paused) checkOrbits(w, orbitalElements); }, 500);

setInterval(() => { if (!paused) checkSlingshot(w); }, 100);

// ---- Title screen ----
const title = document.createElement('div');
title.id = 'title';
title.innerHTML = `
  <h1>TENEBRIS</h1>
  <p id="t-sub">A gravity sandbox game developed by someone nerdy about space and the physics behind it</p>
  <button id="t-play">Play</button>
  <button id="t-log">Star Log</button>
  <button id="t-help">How to play</button>
  <blockquote id="t-quote">
    <p>"Space is big. Really big. You just won't believe how vastly, hugely, mind-bogglingly big it is. 
    I mean, you may think it's a long way down the road to the chemist's, but that's just peanuts to space."</p>
    <cite>Douglas Adams, The Hitchhiker’s Guide to the Galaxy</cite>
  </blockquote>
</div>`;
document.body.append(title);

document.getElementById('t-play').addEventListener('click', () => {
    const preset = document.getElementById('preset');
    preset.value = 'empty';
    preset.dispatchEvent(new Event('change'));
    title.remove();
});
document.getElementById('t-log').addEventListener('click', () => {
    document.getElementById('starlog').hidden = false;
});
const help = document.createElement('div');
help.id = 'help';
help.hidden = true;
help.innerHTML = `
  <div class="help-box">
    <h2>HOW TO PLAY</h2>
    <h3>Your goal</h3>
    <p>Experiment with gravity and unlock all entries in your Star Log.</p>
    <h3>Launch a body</h3>
    <p>Pick a type and mass on the left. Press on empty space, drag, and release.
       It flies opposite to your drag, like a slingshot. A longer drag means more speed.
       The dashed line shows where it will go.</p>
    <h3>Tools (bottom bar)</h3>
    <p><b>Launch:</b> create bodies.<br><b>Select:</b> click a body to see its details.<br>
       <b>Move:</b> drag a body somewhere else.<br><b>Delete:</b> click a body to remove it.</p>
    <h3>Mouse and keyboard</h3>
    <p>Scroll to zoom. Right-drag to rotate. Shift+drag to move the view. Space to pause.</p>
    <h3>Touchscreen</h3>
    <p>One finger uses your tool. Pinch to zoom. Drag two fingers to rotate.</p>
    <h3>Tips</h3>
    <p>For an orbit, launch sideways to the Sun, not towards it. Tilt the launch with
       Inclination. Stuck? Locked Star Log cards give you hints.</p>
    <button id="help-close">Got it!</button>
  </div>`;
document.body.append(help);

document.getElementById('t-help').addEventListener('click', () => { help.hidden = false; });
document.getElementById('help-close').addEventListener('click', () => { help.hidden = true; });
if (location.hash) title.remove();   // share links open straight into the scene

// ---- Keep the Sun fixed in the centre ----
function pinSun() {
    let sun = -1, stars = 0;
    for (let i = 0; i < w.n; i++) {
        if (w.mass[i] > 0.05) { sun = i; stars++; }
    }
    if (stars !== 1) return;          // binary stars still need to move
    w.px[sun] = w.py[sun] = w.pz[sun] = 0;
    w.vx[sun] = w.vy[sun] = w.vz[sun] = 0;
}

// ---- Settings lives in the bottom-right corner ----
document.body.append(gearBtn, drawer);

// ---- Icon buttons in the top-right corner ----
const corner = document.createElement('div');
corner.id = 'corner';
const icons = ['btn-shot', 'btn-share', 'btn-save', 'btn-load']
    .map((id) => document.getElementById(id));
const oldSection = icons[0].closest('details');
corner.append(...icons);
oldSection.remove();                 // no more "Save & Share" category
document.body.append(corner);

for (const btn of icons) {
    const name = btn.textContent;
    btn.dataset.tip = name;
    btn.setAttribute('aria-label', name);
    // show messages like "Saved!" or "Copied!" next to the icon
    new MutationObserver(() => {
        btn.dataset.tip = btn.textContent;
        btn.classList.toggle('show', btn.textContent !== name);
    }).observe(btn, { childList: true });
}

// ---- Home button ----
const homeBtn = document.createElement('button');
homeBtn.id = 'btn-home';
homeBtn.dataset.tip = 'Home';
homeBtn.setAttribute('aria-label', 'Home');
corner.prepend(homeBtn);

homeBtn.addEventListener('click', () => {
    drawer.hidden = true;
    showReadouts();
    history.replaceState(null, '', location.pathname);   // forget any share link
    document.body.append(title);                         // show the title screen
});


// ---- Pause and restart as icons under the clock ----
const controls = document.createElement('div');
controls.id = 'controls';
const restartBtn = document.getElementById('btn-restart');
controls.append(playBtn, restartBtn);
document.body.append(controls);

function showPlayState() {
    const label = playBtn.textContent;            // "Play" or "Pause"
    playBtn.classList.toggle('is-play', label === 'Play');
    playBtn.title = label;
    playBtn.setAttribute('aria-label', label);
}
new MutationObserver(showPlayState).observe(playBtn, { childList: true });
showPlayState();
restartBtn.title = 'Restart';
restartBtn.setAttribute('aria-label', 'Restart');

// ---- Heading for the left panel ----
const panelTitle = document.createElement('h2');
panelTitle.id = 'panel-title';
panelTitle.textContent = 'Control Panel';
document.getElementById('toolbar').prepend(panelTitle);

// ---- Launch and View move into the Control Panel ----
const launchBox = document.getElementById('height').closest('details');
const viewBox = document.getElementById('btn-top').closest('details');
launchBox.querySelector('summary').textContent = 'Launch conditions';
viewBox.querySelector('summary').textContent = 'Adjust view';
launchBox.name = viewBox.name = 'panel';     // one open at a time
document.getElementById('toolbar').append(launchBox, viewBox);

// ---- Display moves in above Launch settings ----
const displayBox = document.getElementById('trail').closest('details');
displayBox.name = 'panel';                       // one open at a time
document.getElementById('toolbar').insertBefore(displayBox, launchBox);

// ---- Advanced moves to the Control Panel; Settings holds preferences ----
advanced.name = 'panel';
document.getElementById('toolbar').append(advanced);
drawer.replaceChildren();

for (const [kind, text] of [['sfx', 'Sound effects'], ['music', 'Music']]) {
    const label = document.createElement('label');
    const slider = document.createElement('input');
    Object.assign(slider, { type: 'range', min: 0, max: 1, step: 0.05 });
    slider.value = getVolume(kind);
    slider.dataset.kind = kind;
    slider.addEventListener('input', () => setVolume(kind, Number(slider.value)));
    label.append(text, slider);
    drawer.append(label);
}

// ---- Preferences ----
function addToggle(text, key, flag, onWhenChecked) {
    const label = document.createElement('label');
    label.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    let saved = null;
    try { saved = localStorage.getItem(key); } catch { /* use default */ }
    window[flag] = saved === '1';
    box.checked = onWhenChecked ? window[flag] : !window[flag];
    box.addEventListener('change', () => {
        window[flag] = onWhenChecked ? box.checked : !box.checked;
        try { localStorage.setItem(key, window[flag] ? '1' : '0'); } catch { /* not saved */ }
    });
    label.append(box, ' ' + text);
    drawer.append(label);
}
addToggle('Discovery pop-ups', 'tenebris-nopopups', 'noPopups', false);
addToggle('Reduce motion', 'tenebris-calm', 'calm', true);

function addButton(text, action) {
    const button = document.createElement('button');
    button.textContent = text;
    button.addEventListener('click', action);
    drawer.append(button);
}
addButton('Reset Star Log', () => {
    if (confirm('Erase all your discoveries?')) resetLog();
});

// ---- Home button moves to the top left ----
homeBtn.textContent = 'Return to Home';
document.body.append(homeBtn);

// ---- Display options aren't needed by players ----
displayBox.hidden = true;

// ---- Detailed help and credits ----
function fillPopup(box, heading, parts, onClose) {
    box.innerHTML = `<h2>${heading}</h2>` +
        parts.map(([name, text]) => `<h3>${name}</h3><p>${text}</p>`).join('') +
        '<button>Got it!</button>';
    box.querySelector('button').addEventListener('click', onClose);
}

fillPopup(help.querySelector('.help-box'), 'HOW TO PLAY', [
    ['Basic Controls', [
        '★ Launch: Press on empty space, drag and release.',
        '★ Zoom: Scroll or pinch.',
        '★ Rotate the view: Right-drag, or drag with two fingers.',
        '★ Move the view: Shift+drag with a mouse.',
        '★ Pause or play: Space key.',
    ].join('<br>')],
    ['Control Panel', [
        '★ Speed: How fast time passes.',
        '★ Launch body: Choose a celestial body.',
        '★ Mass: Controls how heavy the selected body is. Heavier bodies pull harder.',
        '★ Inclination: Tilts the launch above or below the grid.',
        '★ Launch settings: Change the starting height, launch strength and aim line length.',
        '★ Adjust view: Change the camera angle.',
        '★ Specific scenarios: Simulate advanced ready-made conditions.',
    ].join('<br>')],
    ['Star Log', [
        '★ Discoveries: Unlocked by experimenting. Locked cards provide hints.',
        '★ Encyclopaedia: Teaches about different celestial bodies and astronomical phenomena.',
    ].join('<br>')],
], () => { help.hidden = true; });

const credits = document.createElement('div');
credits.id = 'credits';
credits.hidden = true;
credits.innerHTML = '<div class="help-box"></div>';
document.body.append(credits);

fillPopup(credits.firstElementChild, 'CREDITS', [
    ['Made by', 'Ananya Makkar'],
    ['Icons', 'Pixelarticons'],
    ['Fonts', 'Press Start 2P and VT323, from Google Fonts'],
    ['Music', 'ADD YOUR MUSIC CREDIT HERE'],
    ['Built with', 'HTML, CSS, JavaScript'],
], () => { credits.hidden = true; });

addButton('Help', () => { help.hidden = false; });
addButton('Credits', () => { credits.hidden = false; });

// ---- "Click to start" screen (also lets the title music play) ----
if (!location.hash) {
    const splash = document.createElement('div');
    splash.id = 'splash';
    splash.innerHTML = '<h1>TENEBRIS</h1><p>Click to start</p>';
    document.body.append(splash);
    splash.addEventListener('click', () => {
        splash.classList.add('gone');
        setTimeout(() => splash.remove(), 800);
    });
}

// ---- Short tutorial ----
// [what to say, which buttons to show, which control to outline]
const STEPS = [
    ['Welcome! This is your Sun. Everything you launch will feel its gravity.'],
    ['This is the Control Panel. Let’s look around it.', '#toolbar'],
    ['Pick what to launch here: planets, moons, comets, even stars.', '#toolbar', '#body-type'],
    ['Make your body heavier or lighter with Mass.', '#toolbar', '#mass'],
    ['Inclination tilts the launch, for orbits that rise above and below the grid.', '#toolbar', '#incl'],
    ['Speed controls how fast time passes.', '#toolbar', '#speed'],
    ['Want something special? Figure-eights, twin suns and more are waiting in here.', '#toolbar', '#btn-sim'],
    ['Now try it! Press on empty space, drag and let go. Aim for ORBIT.', ''],
    ['Use these to launch, select, move or delete bodies.', '#tools', '#tools'],
    ['Pause or restart here.', '#controls', '#controls'],
    ['Take a screenshot, share a link, save or load.', '#corner', '#corner'],
    ['The Star Log holds your discoveries and an encyclopaedia.', '#btn-log', '#btn-log'],
    ['Settings has sound, help and a tutorial replay.', '#btn-gear', '#btn-gear'],
    ['Home takes you back to the title screen.', '#btn-home', '#btn-home'],
    ['Have fun exploring and learning!'],
];
const tutorial = document.createElement('div');
tutorial.id = 'tutorial';

function clearMarks() {
    document.querySelectorAll('.spot, .focus').forEach((el) => el.classList.remove('spot', 'focus'));
}

function showStep(i) {
    const [text, spot, focus] = STEPS[i];
    const last = i === STEPS.length - 1;
    document.body.classList.add('tutoring');
    clearMarks();
    if (spot) document.querySelectorAll(spot).forEach((el) => el.classList.add('spot'));
    const target = focus && document.querySelector(focus);
    if (target) {
        target.classList.add('focus');
        target.scrollIntoView({ block: 'nearest' });
    }

    tutorial.innerHTML = `<p>${text}</p>
        <small>${i + 1} / ${STEPS.length}</small><br>
        <button id="tut-next">${last ? 'Let’s go!' : 'Next'}</button>
        ${last ? '' : '<button id="tut-skip">Skip</button>'}`;
    document.body.append(tutorial);
    tutorial.querySelector('#tut-next').onclick = () => (last ? tutorial.remove() : showStep(i + 1));
    if (!last) tutorial.querySelector('#tut-skip').onclick = () => tutorial.remove();
}

// when the tutorial closes, bring every button back
new MutationObserver(() => {
    if (!tutorial.isConnected) {
        document.body.classList.remove('tutoring');
        clearMarks();
    }
}).observe(document.body, { childList: true });

// ---- Fade from the title into the game ----
const fade = document.createElement('div');
fade.id = 'fade';
document.body.append(fade);
let fading = false;

title.addEventListener('click', (e) => {
    const play = e.target.closest('#t-play');
    if (!play || fading) return;
    e.stopPropagation();                 // wait until the screen is dark
    fading = true;
    fade.classList.add('dark');
    setTimeout(() => {
        play.click();                    // now actually start the game
        fading = false;
        fade.classList.remove('dark');
        let seen = false;
        try {
            seen = localStorage.getItem('tenebris-tutorial') === '1';
            localStorage.setItem('tenebris-tutorial', '1');
        } catch { /* show it again next time */ }
        if (!seen) showStep(0);
    }, 700);
}, true);

homeBtn.addEventListener('click', () => tutorial.remove());
addButton('Replay tutorial', () => showStep(0));

// ---- Hide the buttons after 5 quiet seconds ----
let idleTimer;
function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        const busy = !drawer.hidden || !document.getElementById('starlog').hidden;
        if (busy) wake();
        else document.body.classList.add('idle');
    }, 5000);
}
for (const type of ['pointerdown', 'pointerup', 'keydown', 'wheel', 'input']) {
    window.addEventListener(type, wake, true);
}
wake();

// ---- Advanced becomes a popup ----
const sim = document.createElement('div');
sim.id = 'sim';
sim.hidden = true;
sim.innerHTML = '<div class="help-box"><h2>SPECIFIC SCENARIOS</h2></div>';
document.body.append(sim);
const simBox = sim.firstElementChild;

// move everything except the old dropdown heading into the popup
simBox.append(...[...advanced.children].filter((el) => el.tagName !== 'SUMMARY'));
advanced.open = true;                      // keeps the readouts switched on
simBox.append(document.getElementById('cons'));
document.getElementById('cons').hidden = false;
advanced.remove();

const closeSim = document.createElement('button');
closeSim.textContent = 'Close';
closeSim.addEventListener('click', () => { sim.hidden = true; });
simBox.append(closeSim);

const simBtn = document.createElement('button');
simBtn.id = 'btn-sim';
simBtn.textContent = 'Specific Scenarios';
simBtn.addEventListener('click', () => { sim.hidden = false; });
document.getElementById('toolbar').append(simBtn);

// picking a scenario closes the popup so you can watch it
document.getElementById('preset').addEventListener('change', () => { sim.hidden = true; });

// ---- Explain each body the first time it's launched ----
function explainBody(type) {
    const key = 'tenebris-seen-' + type;
    if (window.noPopups || !BODIES[type]) return;
    try {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, '1');
    } catch { /* show it anyway */ }

    document.getElementById('caption')?.remove();   // only one at a time
    const caption = document.createElement('p');
    caption.id = 'caption';
    caption.textContent = BODIES[type][1];
    document.body.append(caption);
    caption.addEventListener('animationend', () => caption.remove());
}

// ---- Extra discoveries ----
function countLaunch(type) {
    discover('t_' + type);
    let n = 1;
    try {
        n += Number(localStorage.getItem('tenebris-launches')) || 0;
        localStorage.setItem('tenebris-launches', n);
    } catch { /* count not saved */ }
    for (const [need, id] of [[5, 'five'], [10, 'ten'], [25, 'many']]) if (n >= need) discover(id);
}

const BUTTONS = { 'btn-play': 'pause', 'btn-rev': 'rewind', 'btn-step': 'step', 'btn-side': 'side',
    'btn-scale': 'scale', 'btn-shot': 'photo', 'btn-save': 'keeper', 'btn-share': 'sharer',
    'btn-flatten': 'flat' };
document.addEventListener('click', (e) => {
    const id = BUTTONS[e.target.closest('button')?.id];
    if (id) discover(id);
}, true);
document.getElementById('preset').addEventListener('change', (e) => {
    if (e.target.value !== 'empty' && e.target.value !== 'earth') discover('s_' + e.target.value);
});

setInterval(() => {
    if (paused) return;
    for (let i = 0; i < w.n; i++) {
        if (w.mine[i] === undefined) continue;
        const o = orbitalElements(w, i);
        if (!o || !o.bound) continue;
        const laps = Math.abs(w.time - w.mine[i]) / o.period;
        if (laps < 1) continue;
        if (laps >= 10) discover('lap10');
        if (laps >= 50) discover('lap50');
        if (o.ecc < 0.05) discover('circle');
        if (o.ecc > 0.8) discover('stretched');
        if (o.incl > 10 && o.incl < 50) discover('tilted');
        if (o.incl >= 50 && o.incl < 75) discover('steep');
        if (o.period < 0.3) discover('quick');
        if (o.period > 8) discover('slow');
        if (o.dist > 6) discover('far');
        if (o.dist < 0.4) discover('near');
    }
}, 500);

setInterval(() => {
    if (paused) return;
    const suns = [], moons = {};
    for (let i = 0; i < w.n; i++) {
        if (w.mine[i] === undefined) continue;
        const o = orbitalElements(w, i);
        if (!o || !o.bound) continue;
        const laps = Math.abs(w.time - w.mine[i]) / o.period;
        if (laps < 1) continue;
        const m = w.mass[i], b = { ...o, m };
        if (laps >= 100) discover('lap100');
        if (o.ecc < 0.01) discover('perfect');
        if (o.incl > 150 && o.ecc > 0.6) discover('rebel');
        if (m >= 5e-4 && m < 0.01 && laps >= 10) discover('king');
        if (m < 1e-12 && o.ecc > 0.8 && o.peri < 0.4) discover('sungrazer');
        if (w.mass[o.dominant] > 0.05) suns.push(b);
        else if (w.mass[o.dominant] < 0.01) {
            (moons[o.dominant] ||= []).push(b);
            if (o.incl > 150) discover('retromoon');
            if (o.incl > 75 && o.incl < 105) discover('polarmoon');
            if (laps >= 10) discover('longmoon');
        }
    }
    for (const [need, id] of [[3, 'trio'], [5, 'family'], [8, 'court']]) if (suns.length >= need) discover(id);
    for (const list of Object.values(moons)) {
        if (list.length >= 2) discover('twomoons');
        if (list.length >= 3) discover('threemoons');
    }
    const double = (a, b) => Math.abs(b.period / a.period - 2) < 0.04;
    for (const a of suns) for (const b of suns) {
        if (a === b) continue;
        if (a.incl < 30 && b.incl > 150) discover('traffic');
        if (a.incl < 10 && b.incl > 75 && b.incl < 105) discover('cross');
        if (Math.abs(a.a - b.a) / a.a < 0.02) discover('shared');
        if (double(a, b)) {
            discover('resonance');
            if (suns.some((c) => double(b, c))) discover('chain');
        }
    }
}, 500);

// ---- Zoom slider in Settings ----
const zoomLabel = document.createElement('label');
const zoom = document.createElement('input');
Object.assign(zoom, { type: 'range', min: -1.8, max: 1, step: 0.02 });
zoomLabel.append('Zoom', zoom);
drawer.prepend(zoomLabel);

zoom.addEventListener('input', () => {
    cam.distance = Math.pow(10, -Number(zoom.value));
});

// keep the slider matching scroll and pinch zoom
function syncZoom() {
    zoom.value = -Math.log10(cam.distance);
}
gearBtn.addEventListener('click', syncZoom);
window.addEventListener('wheel', () => setTimeout(syncZoom), { passive: true });
syncZoom();


// ---- Raka, the space guide ----
STEPS.unshift(['I’m Raka. I’ll show you around. Something tells me you’ll manage.']);

const raka = document.createElement('img');
raka.id = 'raka';
raka.src = 'sprites/raka_neutral.png';
raka.alt = 'Raka';
raka.onerror = () => { raka.style.display = 'none'; };   // hide until the file exists

// the box is redrawn at each step, so put Raka back each time
new MutationObserver(() => {
    if (!tutorial.contains(raka)) tutorial.prepend(raka);
}).observe(tutorial, { childList: true });

// ---- Raka reacts to first-time moments ----
const LINES = {
    discovery: ['happy', 'Your first discovery. Right on schedule.'],
    delete: ['neutral', 'Ah. You chose that one.'],
    restart: ['neutral', 'A new universe. Let’s see if this one goes differently.'],
    save: ['happy', 'Keep that one. Some universes don’t come twice.'],
    load: ['neutral', 'Back again. I thought you might be.'],
    wipe: ['neutral', 'Erasing the Log. That’s all right. I remember it.'],
};
let rakaTimer;

function rakaSay(key) {
    const seenKey = 'tenebris-raka-' + key;
    if (window.noPopups || tutorial.isConnected) return;
    try {
        if (localStorage.getItem(seenKey)) return;
        localStorage.setItem(seenKey, '1');
    } catch { /* say it anyway */ }

    document.getElementById('raka-says')?.remove();
    clearTimeout(rakaTimer);
    const [face, line] = LINES[key];
    const box = document.createElement('div');
    box.id = 'raka-says';
    box.innerHTML = `<img src="sprites/raka_${face}.png" alt="Raka"><p>${line}</p>`;
    document.body.append(box);
    rakaTimer = setTimeout(() => box.remove(), 6000);
}

document.addEventListener('discovery', (e) => {
    if (e.detail === 1) rakaSay('discovery');   // only for the very first one ever
});
for (const [id, key] of [['btn-restart', 'restart'], ['btn-save', 'save'], ['btn-load', 'load']]) {
    document.getElementById(id).addEventListener('click', () => rakaSay(key));
}
document.addEventListener('click', (e) => {
    if (e.target.textContent === 'Reset Star Log') rakaSay('wipe');
});

// ---- More Raka moments ----
Object.assign(LINES, {
    sun: ['surprised', 'The Sun. Bold. Even I didn’t expect that so soon.'],
    escape: ['neutral', 'It won’t be back. Most things that leave don’t.'],
    collision: ['neutral', 'Right on time.'],
    torn: ['sad', 'Too close. Closeness does that sometimes.'],
    idle: ['neutral', 'Take your time. Or drag sideways to the Sun.'],
    crashes: ['neutral', 'A consistent method. Try farther out, and sideways.'],
    ten: ['happy', 'Ten discoveries. You’re following the plan nicely.'],
    quarter: ['happy', 'Twenty-five. Halfway. I almost told you sooner.'],
    fifty: ['happy', 'All fifty. Now you know what I know. Almost.'],
});

let crashTimes = [];
let lastLaunch = Date.now();

document.addEventListener('moment', (e) => {
    const id = e.detail;
    if (id.startsWith('t_')) lastLaunch = Date.now();          // a body was launched
    if (id === 'escape' || id === 'torn') rakaSay(id);
    if (id === 'collision') {
        const now = Date.now();
        crashTimes = [...crashTimes.filter((t) => now - t < 40000), now];
        rakaSay(crashTimes.length >= 3 ? 'crashes' : 'collision');
    }
});

document.addEventListener('discovery', () => setTimeout(() => {
    let count = 0;
    try { count = JSON.parse(localStorage.getItem('gravity-sandbox-starlog')).length; } catch { /* none yet */ }
    if (count >= 50) rakaSay('fifty');
    else if (count >= 25) rakaSay('quarter');
    else if (count >= 10) rakaSay('ten');
}, 6500));

setInterval(() => {
    if (title.isConnected || paused) lastLaunch = Date.now();  // only count game time
    else if (Date.now() - lastLaunch > 30000) rakaSay('idle');
}, 1000);

// Raka on the title screen and in How to play
function rakaPicture(id, face) {
    const img = document.createElement('img');
    img.id = id;
    img.src = `sprites/raka_${face}.png`;
    img.alt = 'Raka';
    return img;
}
const GREETINGS = [
    'You’re back. I expected you.',
    'Don’t look so surprised. I always wait.',
    'The universe missed you. I merely noticed.',
    'Your Star Log still has secrets. So do I.',
    'Do be gentle with the Sun. Or don’t. I have a plan either way.',
];
const wave = document.createElement('div');
wave.id = 'raka-wave';
const bubble = document.createElement('p');
wave.append(bubble, rakaPicture('raka-wave-img', 'neutral'));
title.append(wave);

let titleShowing = false;
function greet() {
    if (title.isConnected === titleShowing) return;
    titleShowing = title.isConnected;
    if (!titleShowing) return;
    let played = false;
    try { played = localStorage.getItem('tenebris-tutorial') === '1'; } catch { /* treat as new */ }
    wave.hidden = !played;                      // not on the very first visit
    bubble.textContent = GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
}
new MutationObserver(greet).observe(document.body, { childList: true });
greet();


// ---- My Universes: several named saves ----
const UNI_KEY = 'tenebris-universes';

function readUniverses() {
    try {
        const list = JSON.parse(localStorage.getItem(UNI_KEY));
        if (list) return list;
        const old = localStorage.getItem('gravity-sandbox-save');   // your earlier single save
        return old ? [{ name: 'My first universe', scene: old }] : [];
    } catch { return []; }
}

const uni = document.createElement('div');
uni.id = 'universes';
uni.hidden = true;
uni.innerHTML = `<div class="help-box"><h2>MY UNIVERSES</h2>
  <div class="uni-new"><input id="uni-name" maxlength="30" placeholder="Name this universe">
  <button id="uni-save">Save current</button></div>
  <div id="uni-list"></div>
  <button id="uni-fresh">+ New sandbox</button> <button id="uni-close">Close</button></div>`;
document.body.append(uni);
const $u = (id) => uni.querySelector('#' + id);

function writeUniverses(list) {
    try { localStorage.setItem(UNI_KEY, JSON.stringify(list)); }
    catch { alert('Sorry, this browser could not save.'); }
    showUniverses();
}

function showUniverses() {
    const list = readUniverses();
    $u('uni-list').replaceChildren(...list.map((u, i) => {
        const row = document.createElement('div');
        row.className = 'uni-row';
        const name = document.createElement('span');
        name.textContent = u.name;
        const open = document.createElement('button');
        open.textContent = 'Open';
        open.onclick = () => {
            history.replaceState(null, '', '#' + u.scene);
            loadFromHash();
            uni.hidden = true;
            rakaSay('load');
        };
        const del = document.createElement('button');
        del.textContent = 'Delete';
        del.onclick = () => {
            if (confirm(`Delete "${u.name}"?`)) writeUniverses(list.filter((_, k) => k !== i));
        };
        row.append(name, open, del);
        return row;
    }));
}

$u('uni-save').onclick = () => {
    const list = readUniverses();
    const name = $u('uni-name').value.trim() || `Universe ${list.length + 1}`;
    const scene = encodeScene(w, {
        speed, gain: launchGain, trueScale, method, collisionMode,
        cam: { target: cam.target, yaw: cam.yaw, pitch: cam.pitch, distance: cam.distance },
    });
    const same = list.findIndex((u) => u.name === name);
    if (same >= 0 && !confirm(`Replace "${name}"?`)) return;
    if (same >= 0) list[same] = { name, scene };
    else list.push({ name, scene });
    $u('uni-name').value = '';
    writeUniverses(list);
    discover('keeper');
    rakaSay('save');
};

$u('uni-fresh').onclick = () => {
    if (!confirm('Start a new sandbox? Unsaved changes will be lost.')) return;
    history.replaceState(null, '', location.pathname);
    const preset = document.getElementById('preset');
    preset.value = 'empty';
    preset.dispatchEvent(new Event('change'));
    uni.hidden = true;
};
$u('uni-close').onclick = () => { uni.hidden = true; };

// typing a name must not pause the game
$u('uni-name').addEventListener('keydown', (e) => e.stopPropagation());

const uniBtn = document.createElement('button');
uniBtn.id = 'btn-uni';
uniBtn.dataset.tip = 'My Universes';
uniBtn.setAttribute('aria-label', 'My Universes');
uniBtn.onclick = () => { showUniverses(); uni.hidden = false; };
corner.append(uniBtn);
document.getElementById('btn-save').hidden = true;
document.getElementById('btn-load').hidden = true;

// ---- Main loop ----
let last = performance.now();
let acc = 0;
let lastInfo = 0;
const flashes = []; // visual events from merges, consumed by the renderer
const COLLISION_SCALE = 30; // physical radii are tiny; this makes merges happen at visible distances


// A merge renumbers bodies: j is removed, and the last body moves into slot j.
// Keep any stored index (selection, follow target) pointing at the right body.
function remapIndex(idx, ev) {
    if (idx === ev.removed) return ev.kept;
    if (idx === ev.moved) return ev.removed;
    return idx;
}


function runCollisions() {
        if (document.getElementById('roche').checked) {
        const hit = findRocheBreak(w, trueScale ? 1 : COLLISION_SCALE);
        if (hit) {
            deleteBody(hit.index);
                     discover('torn');
                     play('torn');
            for (const piece of hit.pieces) addBody(w, piece);
            computeAccelerations(w);
            resetBaseline();
        }
    }
    const events = handleCollisions(w, trueScale ? 1 : COLLISION_SCALE, collisionMode);
    if (events.length > 0) {
        for (const ev of events) {
            flashes.push(ev);
                        discover(ev.bounce ? 'bounce' : 'collision');
                        play(ev.bounce ? 'bounce' : 'collision');

            lostE += ev.dE;                 // ledger for both merges and bounces
            lostL[0] += ev.dL[0];
            lostL[1] += ev.dL[1];
            lostL[2] += ev.dL[2];

            if (ev.bounce) { bounces++; continue; }   // a bounce removes nothing

            renderer.removeTrail(ev.removed, ev.moved);
            selected = remapIndex(selected, ev);
            if (followIdx >= 0) followIdx = remapIndex(followIdx, ev);
            merges++;
        }
        if (selected >= w.n) selected = -1;
    }
}


function frame(now) {
    pinSun();
    const real = Math.min((now - last) / 1000, 0.1);
    last = now;
    // the simulation holds still while a body is being dragged with the Move tool
    if (!paused && mode !== 'move') acc += real * speed;


    const dir = reversed ? -1 : 1;
    const stepDt = () => (adaptive ? Math.min(DT, adaptiveDt(w)) : DT);
    let substeps = 0;


    if (stepOnce && mode !== 'move') {
        step(w, dir * stepDt(), method);
        pinSun();
        renderer.recordTrails(w);
        if (!reversed) runCollisions();
        stepOnce = false;
    }


    while (substeps < MAX_SUBSTEPS) {
        const dt = stepDt();
        if (acc < dt) break;
        step(w, dir * dt, method);
        pinSun();
        renderer.recordTrails(w);
        if (!reversed) runCollisions();
        acc -= dt;
        substeps++;
    }
    if (substeps === MAX_SUBSTEPS) acc = 0;


    // drift the camera around, but never fight the user while they are dragging
    if (autoRotate && mode === null) cam.yaw += real * AUTO_ROTATE_SPEED;

    const orbit = (selected >= 0 && selected < w.n) ? sampleOrbit(w, selected) : null;


    if (followIdx >= 0) {
        if (followIdx < w.n) cam.target = [w.px[followIdx], w.py[followIdx], w.pz[followIdx]];
        else setFollow(-1);
    }


    renderer.render(cam, w, aim, selected, orbit, flashes, followIdx);
    flashes.length = 0;


    if (now - lastInfo > 100) {
        updateInfo();
        updateEdit();
        updateConservation();
        updateClock();
        lastInfo = now;
    }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// ---- Settings on the title screen ----
const titleGear = document.createElement('button');
titleGear.id = 't-gear';
titleGear.setAttribute('aria-label', 'Settings');

const titleSettings = document.createElement('div');
titleSettings.id = 't-settings';
titleSettings.hidden = true;
titleSettings.innerHTML = `
  <div class="help-box">
    <h2>Settings</h2>
    <label>Music <input type="range" data-kind="music" min="0" max="1" step="0.05"></label>
    <label>Sound effects <input type="range" data-kind="sfx" min="0" max="1" step="0.05"></label>
    <button>Close</button>
  </div>`;
title.append(titleGear, titleSettings);

const titleSliders = titleSettings.querySelectorAll('input[type="range"]');
for (const slider of titleSliders) {
    slider.addEventListener('input', () => setVolume(slider.dataset.kind, Number(slider.value)));
}

// keep both sets of controls showing the same values
titleGear.addEventListener('click', () => {
    for (const slider of titleSliders) slider.value = getVolume(slider.dataset.kind);
    titleSettings.hidden = false;
});
titleSettings.querySelector('button').addEventListener('click', () => {
    titleSettings.hidden = true;
    const gameSliders = drawer.querySelectorAll('input[type="range"]');
    for (const slider of gameSliders) {
        if (slider.dataset.kind) slider.value = getVolume(slider.dataset.kind);
    }
});

// ---- My Universes on the title screen ----
const titleUni = document.createElement('button');
titleUni.id = 't-uni';
titleUni.title = 'My Universes';
titleUni.setAttribute('aria-label', 'My Universes');
title.append(titleUni);

const saveRow = uni.querySelector('.uni-new');
titleUni.addEventListener('click', () => {
    showUniverses();
    saveRow.hidden = true;      // nothing to save from the title screen
    uni.hidden = false;
});
uniBtn.addEventListener('click', () => { saveRow.hidden = false; });

// after opening or creating a universe, leave the title screen
uni.addEventListener('click', (e) => {
    if (uni.hidden && e.target.id !== 'uni-close') title.remove();
});

// ---- Full screen icons, under My Universes ----
const fullBtns = [['btn-full', corner], ['t-full', title]].map(([id, parent]) => {
    const button = document.createElement('button');
    button.id = id;
    button.setAttribute('aria-label', 'Full screen');
    if (parent === corner) button.dataset.tip = 'Full screen';
    else button.title = 'Full screen';
    button.addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
    });
    parent.append(button);
    return button;
});
document.addEventListener('fullscreenchange', () => {
    for (const button of fullBtns) button.classList.toggle('on', !!document.fullscreenElement);
});