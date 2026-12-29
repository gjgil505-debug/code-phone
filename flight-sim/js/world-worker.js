// Carves the mountains on a second processor thread so the loading screen stays alive.
importScripts('world.js');
onmessage = e => { const w = World.generate(e.data, (p, t) => postMessage({ p, t })); Object.assign(w, World.prep(w.H)); postMessage({ w }); };
