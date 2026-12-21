import { copyFile } from 'node:fs/promises';
await Promise.all(['app.js', 'app.css'].map(name => copyFile(new URL('../dist/' + name, import.meta.url), new URL('../' + name, import.meta.url))));
console.log('Offline index.html assets updated.');
