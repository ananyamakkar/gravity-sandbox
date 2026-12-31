// Encyclopaedia text. Body entries add to the short captions in BODIES (discover.js).
export const BODY_MORE = {
    star: 'Its gravity holds its planets in orbit. The Sun has about 333,000 times the mass of Earth.',
    reddwarf: 'Red dwarfs are the most common stars in our galaxy. They burn fuel so slowly that they can last far longer than the Sun.',
    giant: 'Its strong gravity can fling, capture or herd smaller bodies. Jupiter is about 318 times the mass of Earth.',
    rocky: 'Mercury, Venus, Earth and Mars are the rocky planets of our Solar System.',
    moon: 'Moons can orbit forwards, over the poles or backwards. Our Moon raises most of the ocean tides on Earth.',
    asteroid: 'Most known asteroids travel between Mars and Jupiter. Some, called trojans, share a planet’s orbit.',
    comet: 'The tail always points away from the Sun, pushed by sunlight and the solar wind.',
};

export const SCENARIOS = [
    ['Sun + Earth', 'One planet on a nearly circular orbit, 1 AU from its star. A good place to practise launching.', 'earth'],
    ['Inner solar system', 'Mercury, Venus, Earth and Mars, with Jupiter and Saturn further out. Inner planets lap the Sun much faster than outer ones.', 'solar'],
    ['Inclined orbits', 'Four planets on orbits tilted by different amounts. The outermost one is tilted so far that it travels backwards.', 'inclined'],
    ['Polar orbit', 'An inner planet tilted 90 degrees circles over the poles of the flat plane used by the outer planet.', 'polar'],
    ['Binary star + planet', 'Two half-Sun stars circle each other while a distant planet orbits both of them.', 'binary'],
    ['Figure-eight (3 stars)', 'Three equal stars follow one another around a single figure-eight. Found numerically in 1993 and proved to exist in 2000.', 'figure8'],
    ['Earth + Moon (true scale)', 'Sizes and distance are to scale, showing how much empty space lies between the two.', 'earthmoon'],
    ['Moons: prograde, polar, retrograde', 'Three moons of one planet: one goes forwards, one over the poles and one backwards.', 'moons'],
    ['Sun–Jupiter + trojans', 'Small asteroids gather 60 degrees ahead of and behind Jupiter and stay close to those spots.', 'trojans'],
    ['Kozai–Lidov oscillation', 'A tilted red dwarf companion slowly makes the inner planet trade tilt for a more stretched orbit, over hundreds of years.', 'kozai'],
    ['Inclined asteroid belt', 'A thick ring of 60 asteroids, stirred by Jupiter’s gravity.', 'belt'],
    ['Hyperbolic flyby', 'A visitor swings past the Sun too fast to be captured and never returns.', 'flyby'],
    ['Chaotic three-body', 'Three stars fall together and scatter. A tiny change at the start can give a very different ending.', 'chaos'],
    ['Empty space + one star', 'A blank canvas with a single star, ready for your own system.', 'empty'],
];

export const PHENOMENA = [
    ['Orbit', 'A body in orbit is always falling towards another, but moves sideways fast enough to keep missing it.'],
    ['Kepler’s laws', 'Orbits are ellipses, bodies speed up when closer in, and wider orbits take longer to complete.'],
    ['Eccentricity', 'How stretched an orbit is. 0 is a circle, close to 1 is a long thin oval, and above 1 is an escape path.'],
    ['Inclination', 'The tilt of an orbit. 90 degrees is polar, and more than 90 degrees means it goes backwards.'],
    ['Escape velocity', 'The speed needed to leave for good, about 1.41 times the circular orbit speed at the same distance.'],
    ['Barycentre', 'The shared centre of mass. Both bodies circle it, though the heavier one moves less.'],
    ['Hill sphere', 'The region around a planet where it can hold on to moons despite the pull of its star.'],
    ['Roche limit', 'Closer than this, tidal forces can overcome a body’s own gravity and pull it apart.'],
    ['Lagrange points', 'Five places where a small body can keep step with two large ones. L4 and L5 hold the trojans.'],
    ['Gravity assist', 'A craft passing a moving planet can gain or lose speed relative to the Sun.'],
    ['Orbital resonance', 'Orbit times in a simple ratio, such as 2 : 1, so the same tugs repeat again and again.'],
    ['Collisions', 'A merge keeps momentum but loses some motion energy. A perfectly elastic bounce keeps both.'],
    ['Chaos', 'Extreme sensitivity to the starting conditions, which makes long-range prediction very hard.'],
    ['Precession', 'The slow turning of an orbit. Other bodies cause it, and so do the effects of general relativity.'],
];

// Discovery id -> name of the related entry in PHENOMENA
export const RELATED = {
    orbit: 'Orbit', oval: 'Eccentricity', escape: 'Escape velocity', collision: 'Collisions',
    bounce: 'Collisions', torn: 'Roche limit', backwards: 'Inclination', polar: 'Inclination',
    moon: 'Hill sphere', slingshot: 'Gravity assist', lap50: 'Kepler’s laws', stretched: 'Eccentricity',
    tilted: 'Inclination', steep: 'Inclination', quick: 'Kepler’s laws', slow: 'Kepler’s laws',
    s_binary: 'Barycentre', s_earthmoon: 'Barycentre', s_trojans: 'Lagrange points', s_kozai: 'Precession',
    s_flyby: 'Escape velocity', s_chaos: 'Chaos', resonance: 'Orbital resonance', chain: 'Orbital resonance',
};