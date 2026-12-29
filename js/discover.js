const DISCOVERIES = {
    collision: { title: 'Collision', fact: 'Our Moon probably formed after something huge hit the early Earth.' },
    bounce: { title: 'Bounce', fact: 'Saturn’s ring particles gently bump into each other all the time.' },
    torn: { title: 'Torn apart', fact: 'In 1992, Jupiter’s gravity pulled comet Shoemaker-Levy 9 into pieces.' },
};

const KEY = 'gravity-sandbox-starlog';
let found = [];
try { found = JSON.parse(localStorage.getItem(KEY)) || []; } catch { found = []; }

export function discover(id) {
    if (found.includes(id)) return;        // each card appears only once
    found.push(id);
    try { localStorage.setItem(KEY, JSON.stringify(found)); } catch { /* not saved */ }

    let stack = document.getElementById('cards');
    if (!stack) {
        stack = document.createElement('div');
        stack.id = 'cards';
        document.body.append(stack);
    }
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<h3>NEW DISCOVERY!</h3><b>${DISCOVERIES[id].title}</b><p>${DISCOVERIES[id].fact}</p>`;
    stack.append(card);
    setTimeout(() => card.remove(), 8000);
}