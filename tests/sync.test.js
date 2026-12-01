const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'dictionary_v11.html'), 'utf8');
const moduleCode = html.split('<script type="module">')[1].split('</script>')[0]
    .replace(/^\s*import .*;\s*$/gm, '');
const stored = new Map([
    ['word_cache_v10_md_apple', JSON.stringify({ content: '## Apple', model: 'deepseek-flash', prompt_version: 5 })]
]);
const localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: key => stored.delete(key),
    key: index => [...stored.keys()][index] ?? null,
    get length() { return stored.size; }
};
const elements = new Map();
function element(id) {
    if (!elements.has(id)) elements.set(id, {
        value: '', style: {}, hidden: false, textContent: '', classList: { contains: () => false, toggle() {} },
        setAttribute() {}, addEventListener() {}, focus() {}, replaceChildren() {},
        querySelector: () => ({ textContent: '' })
    });
    return elements.get(id);
}
const collections = { queries: new Map(), favorites: new Map(), history: new Map() };
const collection = (_, base, uid, group) => ({ uid, group });
const doc = (col, id) => ({ ...col, id });
const wrap = (ref, data) => ({ id: ref.id, ref, data: () => data });
const getDocs = async col => ({ docs: [...collections[col.group]].map(([id, data]) => wrap(doc(col, id), data)) });
let serverReadCount = 0;
let serverErrorAt = 0;
const getDocsFromServer = async col => {
    serverReadCount++;
    if (serverReadCount === serverErrorAt) throw new Error('cloud read failed');
    const after = col.constraints.find(item => item.kind === 'after')?.id;
    const pageSize = col.constraints.find(item => item.kind === 'limit')?.value || Infinity;
    const entries = [...collections[col.group]].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .filter(([id]) => !after || id > after).slice(0, pageSize);
    return { docs: entries.map(([id, data]) => wrap(doc(col, id), data)) };
};
const getDoc = async ref => ({ exists: () => collections[ref.group].has(ref.id),
    data: () => collections[ref.group].get(ref.id) });
const queryWrites = [];
const setDoc = async (ref, data) => {
    if (ref.group === 'queries') queryWrites.push({ uid: ref.uid, word: data.word });
    collections[ref.group].set(ref.id, data);
};
let nextId = 0;
const addDoc = async (col, data) => {
    const ref = doc(col, String(++nextId));
    await setDoc(ref, data);
    return ref;
};
const deleteDoc = async ref => { collections[ref.group].delete(ref.id); };
const query = (col, ...constraints) => ({ ...col, constraints });
const orderBy = () => ({ kind: 'orderBy' });
const limit = value => ({ kind: 'limit', value });
const documentId = () => '__name__';
const startAfter = item => ({ kind: 'after', id: item.id });
let onAuth;
const auth = { currentUser: null };
const context = vm.createContext({
    window: { addEventListener() {} },
    document: { getElementById: element },
    localStorage, TextEncoder, btoa, console, setTimeout,
    initializeApp: () => ({}), getAuth: () => auth,
    initializeFirestore: () => ({}), getFirestore: () => ({}),
    persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
    onAuthStateChanged: (_, callback) => { onAuth = callback; },
    createUserWithEmailAndPassword: async () => {}, signInWithEmailAndPassword: async () => {}, signOut: async () => {},
    collection, doc, getDoc, getDocs, getDocsFromServer, setDoc, addDoc, deleteDoc,
    query, orderBy, documentId, startAfter, limit, onSnapshot: () => () => {},
    STORAGE_KEYS: { MARKDOWN_CACHE_PREFIX: 'word_cache_v10_md_', STRUCTURED_CACHE_PREFIX: 'word_cache_v10_', WORD_CACHE_PREFIX: 'word_cache_v5_' },
    searchHistory: ['apple'], favoriteEntries: { apple: { added_at: 1, due_at: 1, level: 0 } },
    navStack: [], navIndex: -1, MAX_HISTORY_SIZE: 50,
    getAllCachedWords: () => [...stored.keys()].filter(key => key.startsWith('word_cache_v10_md_'))
        .map(key => key.slice('word_cache_v10_md_'.length)),
    getCachedResult: word => {
        const value = stored.get(`word_cache_v10_md_${word}`);
        return value ? { record: JSON.parse(value) } : null;
    },
    saveHistory() {}, renderHistory() {}, saveFavorites() {}, updateFavoriteButton() {},
    updateNavButtons() {}, saveNavStack() {}, updateRegenerateButton() {}, cancelActiveRequest() {},
    refreshVocabGrid() {}, deleteCachedRecord() {}
});
vm.runInContext(moduleCode, context);

(async () => {
    const user = { uid: 'user-1', email: 'test@example.com' };
    auth.currentUser = user;
    await onAuth(user);
    assert.strictEqual(collections.queries.size, 1, 'local result migrated');
    assert.strictEqual((await context.window.lexiconCloud.getQuery('apple')).status, 'found', 'single-word lookup reads the cloud record');
    assert.strictEqual((await context.window.lexiconCloud.getQuery('pear')).status, 'missing');
    assert.strictEqual(collections.favorites.size, 1, 'local favorite migrated');
    assert.strictEqual(collections.history.size, 1, 'local history migrated');
    assert.strictEqual(localStorage.getItem('lexicon_cloud_migrated_v1_user-1'), '1');
    await onAuth(user);
    assert.strictEqual(collections.history.size, 1, 'second login does not duplicate migration');
    context.window.lexiconCloud.saveFavorite('apple', null);
    await new Promise(resolve => setImmediate(resolve));
    assert.strictEqual([...collections.favorites.values()][0].deleted, true, 'deletion is stored as a tombstone');
    collections.queries.clear();
    const alpha = index => {
        let result = '';
        do { result = String.fromCharCode(97 + index % 26) + result; index = Math.floor(index / 26) - 1; }
        while (index >= 0);
        return `w${result}`;
    };
    for (let index = 0; index < 305; index++) {
        const word = alpha(index);
        collections.queries.set(Buffer.from(word).toString('base64url'),
            { word, record: { content: `## ${word}`, model: 'deepseek-flash', prompt_version: 5 }, updatedAt: index });
    }
    collections.queries.set('deleted', { word: 'deleted', deleted: true });
    collections.queries.set('phrase', { word: 'take off', record: { content: 'phrase' } });
    let exportedChunks = [];
    let aborted = false;
    context.window.showSaveFilePicker = async () => ({ createWritable: async () => ({
        write: async chunk => exportedChunks.push(chunk), close: async () => {},
        abort: async () => { aborted = true; }
    }) });
    const counts = [];
    const result = await context.window.lexiconCloud.exportDictionary(count => counts.push(count));
    const exported = JSON.parse(exportedChunks.join(''));
    assert.strictEqual(result.count, 305);
    assert.strictEqual(exported.entries.length, 305, 'all pages are exported');
    assert.strictEqual(exported.count, 305);
    assert.strictEqual(exported.entries[0].record.model, 'deepseek-flash');
    assert.strictEqual(serverReadCount, 3, 'export reads 150 documents per page');
    assert.strictEqual(counts.at(-1), 305);
    exportedChunks = [];
    serverReadCount = 0;
    serverErrorAt = 2;
    await assert.rejects(context.window.lexiconCloud.exportDictionary(), /cloud read failed/);
    assert.strictEqual(aborted, true, 'a failed export aborts the partial file');
    serverErrorAt = 0;
    serverReadCount = 0;
    aborted = false;
    let stopAfterPage = false;
    const cancelled = await context.window.lexiconCloud.exportDictionary(
        () => { stopAfterPage = true; }, () => stopAfterPage);
    assert.strictEqual(cancelled.cancelled, true);
    assert.strictEqual(serverReadCount, 1, 'cancel stops before the next page');
    assert.strictEqual(aborted, true, 'cancel aborts the partial file');
    context.window.showSaveFilePicker = undefined;
    let fallbackBlob;
    let clicked = false;
    context.Blob = Blob;
    context.URL = { createObjectURL: blob => { fallbackBlob = blob; return 'blob:export'; }, revokeObjectURL() {} };
    context.document.body = { appendChild() {} };
    context.document.createElement = () => ({ click() { clicked = true; }, remove() {} });
    context.setTimeout = callback => { callback(); return 0; };
    const fallback = await context.window.lexiconCloud.exportDictionary();
    assert.strictEqual(fallback.count, 305);
    assert.strictEqual(clicked, true, 'unsupported file picker falls back to a browser download');
    assert.strictEqual(JSON.parse(await fallbackBlob.text()).entries.length, 305);
    const secondUser = { uid: 'user-2', email: 'second@example.com' };
    auth.currentUser = secondUser;
    await onAuth(secondUser);
    assert.strictEqual(localStorage.getItem('word_cache_v10_md_apple'), null, 'account switch removes the old local dictionary');
    assert.strictEqual(queryWrites.some(item => item.uid === 'user-2' && item.word === 'apple'), false,
        'old account dictionary is not migrated into the second account');
    console.log('cloud migration, paginated dictionary export, cancel/failure cleanup, browser fallback, and account isolation: OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
