import { play } from './sound.js';

const DISCOVERIES = {
    orbit: { title: 'First orbit', hint: 'Go sideways, not straight.', fact: 'The space station circles Earth about 16 times a day.' },
    oval: { title: 'Oval orbit', hint: 'A bit too fast, or too slow.', fact: 'Halley’s comet has a very stretched orbit, about 76 years long.' },
    escape: { title: 'Escape', hint: 'Never come back.', fact: 'Voyager 1 is moving fast enough to leave the Solar System.' },
    collision: { title: 'Collision', hint: 'Two become one.', fact: 'Our Moon probably formed after something huge hit the early Earth.' },
    bounce: { title: 'Bounce', hint: 'Change the collision rules.', fact: 'Saturn’s ring particles gently bump into each other all the time.' },
    torn: { title: 'Torn apart', hint: 'Don’t get too close.', fact: 'In 1992, Jupiter’s gravity pulled comet Shoemaker-Levy 9 into pieces.' },
    backwards: { title: 'Backwards orbit', hint: 'Go against the flow.', fact: 'Neptune’s big moon Triton orbits backwards.' },
    polar: { title: 'Over the poles', hint: 'Tilt it all the way.', fact: 'Many Earth-watching satellites fly over the poles to see the whole planet.' },
    moon: { title: 'Moon', hint: 'A planet needs a friend.', fact: 'Our Moon drifts about 3.8 cm farther away every year.' },
    slingshot: { title: 'Slingshot', hint: 'Borrow speed from a giant.', fact: 'Voyager 2 used planets as slingshots to reach Neptune.' },
};

const KEY = 'gravity-sandbox-starlog';
let found = [];
try { found = JSON.parse(localStorage.getItem(KEY)) || []; } catch { found = []; }

const make = (tag, props) => Object.assign(document.createElement(tag), props);
const total = Object.keys(DISCOVERIES).length;

const logBtn = make('button', { id: 'btn-log' });
const panel = make('div', { id: 'starlog', hidden: true });
const stack = make('div', { id: 'cards' });
document.body.append(logBtn, panel, stack);

function render() {
    logBtn.textContent = `Star Log ${found.length}/${total}`;
    const close = make('button', { textContent: 'Close', onclick: () => { panel.hidden = true; } });
    const entries = Object.entries(DISCOVERIES).map(([id, d]) => {
        const open = found.includes(id);
        const box = make('div', { className: open ? 'card' : 'card locked' });
        box.append(make('h3', { textContent: open ? d.title : '???' }),
                   make('p', { textContent: open ? d.fact : d.hint }));
        return box;
    });
    panel.replaceChildren(close, ...entries);
}

logBtn.addEventListener('click', () => { panel.hidden = !panel.hidden; });
render();

export function discover(id) {
    if (found.includes(id)) return;        // each card appears only once
    found.push(id);
    try { localStorage.setItem(KEY, JSON.stringify(found)); } catch { /* not saved */ }
    render();
    play('discovery');
        if (window.noPopups) return;       // still saved, just no card

    const card = make('div', { className: 'card' });
    card.append(make('h3', { textContent: 'NEW DISCOVERY!' }),
                make('b', { textContent: DISCOVERIES[id].title }),
                make('p', { textContent: DISCOVERIES[id].fact }));
    stack.append(card);
    setTimeout(() => card.remove(), 8000);
}

export function checkOrbits(w, orbitalElements) {
    for (let i = 0; i < w.n; i++) {
        if (w.mine[i] === undefined) continue;      // only bodies you launched
        const o = orbitalElements(w, i);
        if (!o) continue;
        if (!o.bound && o.dist > 3) discover('escape');

        // an orbit only counts after one full lap
        if (!o.bound || Math.abs(w.time - w.mine[i]) < o.period) continue;
        discover('orbit');
        if (o.ecc > 0.4) discover('oval');
        if (o.incl > 150) discover('backwards');
        if (o.incl > 75 && o.incl < 105) discover('polar');
        if (w.mass[o.dominant] < 0.01) discover('moon');
    }
}

const flybys = new Map();   // energy each body had when it met a giant

export function checkSlingshot(w) {
    let star = 0;
    for (let i = 1; i < w.n; i++) if (w.mass[i] > w.mass[star]) star = i;
    const gap = (a, b) => Math.hypot(w.px[a] - w.px[b], w.py[a] - w.py[b], w.pz[a] - w.pz[b]);
    const mu = 39.478 * w.mass[star];

    for (let i = 0; i < w.n; i++) {
        if (w.mine[i] === undefined || i === star) continue;
        const speed = Math.hypot(w.vx[i] - w.vx[star], w.vy[i] - w.vy[star], w.vz[i] - w.vz[star]);
        const energy = speed * speed / 2 - mu / gap(i, star);

        let near = false;
        for (let g = 0; g < w.n; g++) {
            const m = w.mass[g];
            if (g === i || g === star || m < 1e-4 || m < 10 * w.mass[i]) continue;
            if (gap(i, g) < gap(g, star) * Math.cbrt(m / (3 * w.mass[star]))) near = true;
        }

        const key = w.mine[i];
        if (near && !flybys.has(key)) flybys.set(key, energy);
        if (!near && flybys.has(key)) {
            if (energy - flybys.get(key) > 0.15 * mu / gap(i, star)) discover('slingshot');
            flybys.delete(key);
        }
    }
}

export function resetLog() {
    found = [];
    try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ }
    render();
}