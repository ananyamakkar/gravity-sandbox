# TENEBRIS, A Gravity Sandbox game

A pixel-art browser game where the user builds their own universe by launching stars, planets, moons and comets, then watching gravity decide what happens. Raka, their space guide, shows them around.

**Play:** https://ananyamakkar.github.io/gravity-sandbox/

## Features

- **Launch, select, move and delete** bodies: stars, red dwarfs, gas giants, rocky planets, moons, asteroids, comets or custom masses
- **Ready-made scenarios**, including the figure-eight three-body orbit, Sun–Jupiter trojans, Kozai–Lidov oscillation and a hyperbolic flyby
- **Star Log** of discoveries to unlock
- **Time controls**: pause, step, reverse and change speed
- **Save universes**, share them as links and take screenshots

## Physics

- Choice of integrators: Verlet (symplectic), RK4 and Euler (deliberately bad, for comparison)
- Adaptive timestep
- Collisions that merge or bounce
- Roche breakup
- Optional relativity effect, exaggerated 100,000×

## Controls

To launch a body, press on empty space, drag and release. `Space` pauses and resumes, and the in-game **How to play** screen covers the rest.

## Run it locally

No build step or dependencies to install. The game uses JavaScript modules, so serve it over HTTP instead of opening the file directly:

```bash
git clone https://github.com/ananyamakkar/gravity-sandbox.git
cd gravity-sandbox
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Built with

HTML, CSS and JavaScript.

## Credits

Made by **Ananya Makkar**.

**Graphics**
- Raka’s character sprites: Spaceyyy (itch)
- Home screen background: SirAndriy (itch)
- Planet sprites: 冬角 / Tokaku (itch), PixelartIcons

**Music**
- Tutorial and home screen: *Punch Stone* by CloudSystem (Pixabay)
- Game screen: *Empty Dream* by 9JackJack8 (Pixabay)
