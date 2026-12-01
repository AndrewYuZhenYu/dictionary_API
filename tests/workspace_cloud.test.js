const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const core = require('../workspace_sync_core');

const source = fs.readFileSync(path.join(__dirname, '..', 'workspace_cloud.js'), 'utf8')
    .replace(/^import[\s\S]*?;\s*$/gm, '');
const now = Date.now();
const guest = { schemaVersion: 1, selected: 'list-1', deleted: { lists: [], entries: [] }, lists: [{
    id: 'list-1', name: '处理后的词表', createdAt: now, nameUpdatedAt: now, updatedAt: now,
    entries: [{ id: 'entry-1', word: 'resilient', note: '有韧性的', group: '雅思', order: 0,
        marked: false, createdAt: now, updatedAt: now }]
}] };
const copy = value => structuredClone(value);
const archives = new Map([['workspace', copy(guest)]]);
let active = copy(guest);
let archiveKey = 'workspace';
const api = {
    getSnapshot: () => copy(active),
    readArchive: async key => copy(archives.get(key) || {}),
    writeArchive: async (key, value) => archives.set(key, copy(value)),
    applySnapshot: async value => { active = copy(value); archives.set(archiveKey, copy(value)); return true; },
    activateArchive: async (key, seed) => {
        archiveKey = key;
        return api.applySnapshot(archives.get(key) || seed || core.empty());
    }
};
const windowListeners = new Map();
const window = { WorkspaceSyncCore: core, WordlistWorkspace: api,
    addEventListener: (name, callback) => windowListeners.set(name, callback) };
const status = { textContent: '', dataset: {}, title: '' };
const document = { getElementById: () => status, addEventListener() {}, visibilityState: 'visible' };
const stored = new Map();
const localStorage = { getItem: key => stored.get(key) || null, setItem: (key, value) => stored.set(key, value) };
const collections = { wordlists: new Map(), wordlistChunks: new Map() };
const collection = (_db, _users, uid, id) => ({ uid, id });
const doc = (ref, id) => ({ ...ref, documentId: id });
let failFirstRead = true;
const getDocsFromServer = async ref => {
    if (ref.id === 'wordlists' && failFirstRead) {
        failFirstRead = false;
        throw Object.assign(new Error('Failed to get documents from server.'), { code: 'unavailable' });
    }
    return { docs: [...collections[ref.id]].map(([id, value]) => ({ id, data: () => copy(value) })) };
};
let retryCallback;
const scheduleTimer = (callback, delay) => {
    if (delay === 5000) { retryCallback = callback; return 1; }
    return setTimeout(callback, delay);
};
const cancelTimer = handle => {
    if (handle === 1) retryCallback = undefined;
    else clearTimeout(handle);
};
const runTransaction = async (_db, callback) => callback({
    get: async ref => ({ exists: () => collections[ref.id].has(ref.documentId),
        data: () => copy(collections[ref.id].get(ref.documentId)) }),
    set: (ref, value) => collections[ref.id].set(ref.documentId, copy(value))
});
let onAuth;
const auth = { currentUser: null };
vm.runInNewContext(source, {
    window, document, localStorage, TextEncoder, setTimeout: scheduleTimer, clearTimeout: cancelTimer, console,
    initializeApp: () => ({}), getAuth: () => auth, onAuthStateChanged: (_auth, callback) => { onAuth = callback; },
    initializeFirestore: () => ({}), getFirestore: () => ({}), persistentLocalCache: () => ({}),
    persistentMultipleTabManager: () => ({}), collection, doc, getDocsFromServer, runTransaction,
    onSnapshot: () => () => {}
});

(async () => {
    const user = { uid: 'account-1' };
    auth.currentUser = user;
    await onAuth(user);
    assert.equal(status.dataset.state, 'error');
    assert.match(status.textContent, /5 秒后重试/);
    assert.equal(collections.wordlists.size, 0, 'a failed server read must not start an upload');
    assert.equal(archives.get('workspace').lists.length, 1, 'guest data remains until server confirmation');
    assert.equal(typeof retryCallback, 'function');
    retryCallback();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(status.dataset.state, 'synced');
    assert.equal(collections.wordlists.size, 1);
    assert.equal(collections.wordlistChunks.size, 1);
    assert.equal(archives.get('workspace').lists.length, 0, 'guest data is claimed after upload');
    assert.equal(archives.get('user:account-1').lists[0].entries[0].note, '有韧性的');

    active.lists[0].entries[0].marked = true;
    active.lists[0].entries[0].updatedAt = now + 1;
    windowListeners.get('wordlist:changed')();
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.equal([...collections.wordlistChunks.values()][0].records['entry-1'].marked, true);

    auth.currentUser = null;
    await onAuth(null);
    assert.equal(active.lists.length, 0, 'signed-out view has no account data');
    auth.currentUser = user;
    await onAuth(user);
    assert.equal(active.lists[0].entries[0].marked, true, 'account archive is restored');
    console.log('server retry, guest migration, cloud upload, local edit and account isolation: OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
