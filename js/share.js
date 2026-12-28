import { addBody, computeAccelerations } from './physics.js';

// Turns the world (plus a few settings) into URL-safe text
export function encodeScene(w, settings) {
    const bodies = [];
    for (let i = 0; i < w.n; i++) {
        bodies.push([w.px[i], w.py[i], w.pz[i], w.vx[i], w.vy[i], w.vz[i],
                     w.mass[i], w.radius[i]].map((x) => Number(x.toPrecision(10)))
                    .concat([w.color[i]]));
    }
    const json = JSON.stringify({ v: 1, soft: w.softening, gr: w.gr, time: w.time, settings, bodies });
    return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Rebuilds the world from that text. Returns the settings, or null if the link is broken.
export function decodeScene(w, text) {
    try {
        const data = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')));
        const ok = data.v === 1 && data.bodies.length <= w.capacity &&
            data.bodies.every((b) => b.slice(0, 8).every(Number.isFinite) && b[6] > 0);
        if (!ok) return null;
        w.n = 0;
        w.color.fill(null);
        w.softening = data.soft;
        w.gr = data.gr || 0;
        w.time = data.time;
        for (const [px, py, pz, vx, vy, vz, mass, radius, color] of data.bodies) {
            addBody(w, { pos: [px, py, pz], vel: [vx, vy, vz], mass, radius, color });
        }
        computeAccelerations(w);
        return data.settings;
    } catch {
        return null;
    }
}