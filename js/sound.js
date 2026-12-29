let ctx = null;
let last = {};
const SFX_VOLUME = 0.2;
const MUSIC_VOLUME = 0.12;

// player's sliders, from 0 to 1
const prefs = { sfx: 1, music: 1 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('tenebris-sound'))); } catch { /* use defaults */ }

// [start pitch, end pitch, seconds, wave shape]
const SOUNDS = {
    click:     [[600, 600, 0.05, 'square']],
    launch:    [[200, 800, 0.2, 'square']],
    collision: [[180, 40, 0.3, 'sawtooth']],
    bounce:    [[300, 500, 0.08, 'triangle']],
    torn:      [[500, 60, 0.5, 'sawtooth']],
    discovery: [[523, 523, 0.1, 'square'], [659, 659, 0.1, 'square'], [1046, 1046, 0.25, 'square']],
};

export function play(name) {
    const now = performance.now();
    if (!prefs.sfx || now - (last[name] || 0) < 80) return;
    last[name] = now;
    ctx ||= new AudioContext();
    ctx.resume();

    let t = ctx.currentTime;
    for (const [from, to, length, type] of SOUNDS[name]) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + length);
        vol.gain.setValueAtTime(SFX_VOLUME * prefs.sfx, t);
        vol.gain.exponentialRampToValueAtTime(0.001, t + length);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + length);
        t += length;
    }
}

// ---- Background music ----
const titleMusic = new Audio('audio/title.mp3');
const gameMusic = new Audio('audio/game.mp3');
for (const track of [titleMusic, gameMusic]) {
    track.loop = true;
    track.volume = MUSIC_VOLUME * prefs.music;
}
let music = titleMusic;

function startMusic() {
    if (prefs.music && music.paused) music.play().catch(() => {});
}

export const getVolume = (kind) => prefs[kind];

export function setVolume(kind, value) {
    prefs[kind] = value;
    try { localStorage.setItem('tenebris-sound', JSON.stringify(prefs)); } catch { /* not saved */ }
    if (kind === 'music') {
        titleMusic.volume = gameMusic.volume = MUSIC_VOLUME * value;
        if (value) startMusic();
        else music.pause();
    }
}

document.addEventListener('click', (e) => {
    if (e.target.closest('button')) play('click');
});

new MutationObserver(() => {
    const next = document.getElementById('title') ? titleMusic : gameMusic;
    if (next === music) return;
    music.pause();
    music = next;
    music.currentTime = 0;
    startMusic();
}).observe(document.body, { childList: true });

document.addEventListener('pointerdown', startMusic);