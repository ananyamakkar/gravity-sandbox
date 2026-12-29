let ctx = null;
let muted = false;
let last = {};

const SFX_VOLUME = 0.2;
const MUSIC_VOLUME = 0.12;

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
    if (muted || now - (last[name] || 0) < 80) return;   // avoid a noisy pile-up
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
        vol.gain.setValueAtTime(SFX_VOLUME, t);
        vol.gain.exponentialRampToValueAtTime(0.001, t + length);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + length);
        t += length;
    }
}

export function toggleMute() {
    muted = !muted;
    if (muted) music.pause();
    else startMusic();
    return muted;
}

// every button clicks
document.addEventListener('click', (e) => {
    if (e.target.closest('button')) play('click');
});

// ---- Background music ----
const titleMusic = new Audio('audio/title.mp3');
const gameMusic = new Audio('audio/game.mp3');
for (const track of [titleMusic, gameMusic]) {
    track.loop = true;
    track.volume = MUSIC_VOLUME;
}
let music = titleMusic;   // the track that should be playing now

function startMusic() {
    if (!muted && music.paused) music.play().catch(() => {});
}

// the title screen is added to and removed from <body>, so watch for that
new MutationObserver(() => {
    const next = document.getElementById('title') ? titleMusic : gameMusic;
    if (next === music) return;
    music.pause();
    music = next;
    music.currentTime = 0;   // start the new track from the beginning
    startMusic();
}).observe(document.body, { childList: true });

// browsers only allow sound after the player clicks something
document.addEventListener('pointerdown', startMusic);