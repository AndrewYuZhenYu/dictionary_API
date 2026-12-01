const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.join(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'dictionary_v11.html'), 'utf8');
const companion = fs.readFileSync(path.join(root, 'dictionary_workspace_right.html'), 'utf8');
assert.equal(companion, original.replace('</body>', '<script src="workspace_bridge.js?v=12"></script>\n<script src="workspace_right_enhancements.js?v=12"></script>\n</body>'));
new vm.Script(fs.readFileSync(path.join(root, 'workspace_right_enhancements.js'), 'utf8'));

const html = fs.readFileSync(path.join(root, 'dictionary_workspace.html'), 'utf8');
const inline = [...html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]).filter(Boolean);
inline.forEach(source => new vm.Script(source));

const listeners = new Map();
const replies = [];
const parent = { postMessage: message => replies.push(message) };
const scrollCalls = [];
const input = { value: '', scrollIntoView: options => scrollCalls.push(options) };
const result = { style: { display: 'block' }, scrollIntoView: options => scrollCalls.push(options) };
const saved = new Set();
let searched = 0;
const context = {
    window: {
        parent,
        addEventListener: (event, handler) => listeners.set(event, handler),
        innerHeight: 800,
        matchMedia: () => ({ matches: false })
    },
    document: {
        readyState: 'complete', getElementById: id => id === 'result' ? result : input,
        querySelector: () => ({ getBoundingClientRect: () => ({ height: 500 }), scrollIntoView: options => scrollCalls.push(options) })
    },
    manualSearch: () => { searched++; },
    hasFavorite: word => saved.has(word),
    toggleFavoriteWord: word => saved.has(word) ? saved.delete(word) : saved.add(word)
};
vm.runInNewContext(fs.readFileSync(path.join(root, 'workspace_bridge.js'), 'utf8'), context);
assert.equal(replies[0].type, 'ready');
const send = data => listeners.get('message')({ source: parent, data: { channel: 'dictionary-workspace-v1', ...data } });
send({ type: 'query', word: 'resilient' });
assert.equal(input.value, 'resilient');
assert.equal(searched, 1);
assert.equal(scrollCalls.length, 0);
send({ type: 'focus-result' });
assert.equal(scrollCalls.at(-1).block, 'start');
send({ type: 'focus-search' });
assert.equal(scrollCalls.length, 2);
send({ type: 'set-favorite', word: 'resilient', desired: true });
assert(saved.has('resilient'));
assert.equal(replies.at(-1).type, 'favorite-state');
send({ type: 'get-favorites', words: ['resilient', 'apple'] });
assert.deepEqual(Array.from(replies.at(-1).entries, pair => Array.from(pair)), [['resilient', true], ['apple', false]]);
console.log('workspace companion and bridge: OK');
