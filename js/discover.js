import { play } from './sound.js';
import { DISCOVERIES } from './discoveries.js';

export const BODIES = {
    star: ['Sun-like star', 'A Sun-like star is a huge ball of hot gas that shines by fusing hydrogen into helium. Our Sun is one.'],
    reddwarf: ['Red dwarf', 'A red dwarf is a small, cool, dim star. Proxima Centauri, our nearest neighbouring star, is a red dwarf.'],
    giant: ['Gas giant', 'A gas giant is a large planet made mostly of hydrogen and helium, with no solid surface. Jupiter is a gas giant.'],
    rocky: ['Rocky planet', 'A rocky planet is made mainly of rock and metal, with a solid surface. Earth is a rocky planet.'],
    moon: ['Moon', 'A moon is a natural body that orbits a planet or another small world. Earth has one moon.'],
    asteroid: ['Asteroid', 'An asteroid is a rocky or metallic leftover from the early Solar System. Vesta is an asteroid.'],
    comet: ['Comet', 'A comet is a body of ice and dust that grows a glowing tail near the Sun. Halley’s is a famous comet.'],
    custom: ['Custom body', 'A custom body has the mass you chose. The more mass it has, the harder it pulls.'],
};
let tab = 'discoveries';

const KEY = 'gravity-sandbox-starlog';
let found = [];
try { found = JSON.parse(localStorage.getItem(KEY)) || []; } catch { found = []; }

const make = (tag, props) => Object.assign(document.createElement(tag), props);
found = found.filter((id) => DISCOVERIES[id]);
const total = Object.keys(DISCOVERIES).length;

const logBtn = make('button', { id: 'btn-log' });
const panel = make('div', { id: 'starlog', hidden: true });
const stack = make('div', { id: 'cards' });
document.body.append(logBtn, panel, stack);

let unseen = false;

const detail = make('div', { id: 'detail', hidden: true });
document.body.append(detail);

function openDetail(id) {
    const d = DISCOVERIES[id];
    const box = make('div', { className: 'help-box' });
    box.append(make('h2', { textContent: d.title }),
               make('p', { textContent: d.detail || '' }),
               make('h3', { textContent: 'Did you know?' }),
               make('p', { textContent: d.fact }),
               make('button', { textContent: 'Close', onclick: () => { detail.hidden = true; } }));
    detail.replaceChildren(box);
    detail.hidden = false;
}

function popupsOff() {
    const box = [...document.querySelectorAll('#drawer label.check')]
        .find((l) => l.textContent.includes('Discovery pop-ups'))?.querySelector('input');
    if (box?.checked) box.click();     // also saves the setting
    stack.replaceChildren();
}

function render() {
    logBtn.textContent = `Star Log ${found.length}/${total}`;
    logBtn.classList.toggle('new', unseen);

    const bar = make('div', { className: 'tabs' });
    for (const [id, text] of [['discoveries', 'Discoveries'], ['book', 'Encyclopaedia']]) {
        bar.append(make('button', { textContent: text, className: tab === id ? 'on' : '',
            onclick: () => { tab = id; render(); } }));
    }
    bar.append(make('button', { textContent: 'Close', onclick: () => { panel.hidden = true; } }));

    const card = (heading, text, locked) => {
        const box = make('div', { className: locked ? 'card locked' : 'card' });
        box.append(make('h3', { textContent: heading }), make('p', { textContent: text }));
        return box;
    };
    const entries = tab === 'book'
        ? Object.values(BODIES).map(([name, text]) => card(name, text, false))
        : Object.entries(DISCOVERIES).map(([id, d]) => {
            if (!found.includes(id)) return card('???', d.hint, true);
            const box = card(d.title, d.fact, false);
            box.classList.add('open');
            box.tabIndex = 0;
            box.onclick = () => openDetail(id);
            box.onkeydown = (e) => { if (e.key === 'Enter') openDetail(id); };
            return box;
        });
    panel.replaceChildren(bar, ...entries);
}

logBtn.addEventListener('click', () => { panel.hidden = !panel.hidden; unseen = false; render(); });
render();

let lastUnlock = 0;
export function discover(id) {
    document.dispatchEvent(new CustomEvent('moment', { detail: id }));
    if (!DISCOVERIES[id] || found.includes(id)) return;
    if (Date.now() - lastUnlock < 20000) return;
    lastUnlock = Date.now();
    found.push(id);
    document.dispatchEvent(new CustomEvent('discovery', { detail: found.length }));
    try { localStorage.setItem(KEY, JSON.stringify(found)); } catch { /* not saved */ }
    render();
    play('discovery');
    if (window.noPopups) {             // still saved and dings, but no card
        unseen = true;                 // puts the ! on the Star Log button
        render();
        return;
    }

    const card = make('div', { className: 'card' });
    card.append(make('h3', { textContent: 'NEW DISCOVERY!' }),
                make('b', { textContent: DISCOVERIES[id].title }),
                make('p', { textContent: DISCOVERIES[id].fact }));
    card.append(
        make('button', { textContent: 'Hide discovery popups?', onclick: popupsOff }));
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