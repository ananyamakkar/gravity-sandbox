const PIECES = 6;
const DEBRIS = [201, 162, 126];   // fragment colour, also means "already broken"

// Finds one body that is close enough to be torn apart, or returns null
export function findRocheBreak(w, scale) {
    if (w.n + PIECES > w.capacity) return null;
    for (let i = 0; i < w.n; i++) {
        const m = w.mass[i];
        if (m > 0.01 || m < 1e-10) continue;                 // not stars or dust
        if (String(w.color[i]) === String(DEBRIS)) continue; // break only once
        for (let j = 0; j < w.n; j++) {
            if (w.mass[j] < 10 * m) continue;                // needs a much heavier body
            const dx = w.px[i] - w.px[j], dy = w.py[i] - w.py[j], dz = w.pz[i] - w.pz[j];
            const d = Math.hypot(dx, dy, dz);

            // real Roche limit; with enlarged bodies, a bit before the two would touch
            const real = 2.44 * w.radius[i] * Math.cbrt(w.mass[j] / m);
            const touch = scale * (w.radius[i] + w.radius[j]);
            const limit = scale === 1 ? real : Math.max(real, 1.5 * touch);
            if (d >= limit || d === 0) continue;

            // string the pieces out along the direction of travel
            const u = w.vx[i] - w.vx[j], v = w.vy[i] - w.vy[j], q = w.vz[i] - w.vz[j];
            const speed = Math.hypot(u, v, q) || 1;
            const pieces = [];
            for (let k = 0; k < PIECES; k++) {
                const s = (k - (PIECES - 1) / 2) * 0.04 * d / speed;
                pieces.push({
                    pos: [w.px[i] + s * u, w.py[i] + s * v, w.pz[i] + s * q],
                    vel: [w.vx[i], w.vy[i], w.vz[i]],
                    mass: m / PIECES,
                    radius: w.radius[i] * 0.05,
                    color: DEBRIS,
                });
            }
            return { index: i, pieces };
        }
    }
    return null;
}