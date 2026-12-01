const assert = require('node:assert/strict');
const core = require('../workspace_sync_core');

const now = Date.now();
const makeList = (id, count) => ({
    id, name: '导入后的词表', createdAt: now, nameUpdatedAt: now, updatedAt: now,
    entries: Array.from({ length: count }, (_, order) => ({ id: `${id}-${order}`, word: `word${order}`,
        note: `释义 ${order}`, group: order < count / 2 ? '第一组' : '第二组', order, createdAt: now, updatedAt: now }))
});
const source = { schemaVersion: 1, lists: [makeList('large', 15000)],
    deleted: { lists: [], entries: [] }, selected: 'large' };
const packed = core.pack(source);
assert(packed.buckets.size <= core.BUCKETS);
assert(packed.buckets.size > 0);
assert.deepEqual(core.unpack(packed, 'large').lists[0].entries.map(entry => entry.word),
    source.lists[0].entries.map(entry => entry.word), 'all imported entries retain their order');
for (const value of packed.buckets.values()) {
    assert(Buffer.byteLength(JSON.stringify(value)) < core.MAX_DOCUMENT_BYTES, 'chunk is below safety limit');
}

const local = structuredClone(source);
const remote = structuredClone(source);
local.lists[0].entries[0].marked = true;
local.lists[0].entries[0].updatedAt = now + 10;
remote.lists[0].entries[1].note = '跨设备修改';
remote.lists[0].entries[1].updatedAt = now + 20;
const merged = core.unpack(core.mergePacked(core.pack(local), core.pack(remote)), 'large');
assert.equal(merged.lists[0].entries[0].marked, true);
assert.equal(merged.lists[0].entries[1].note, '跨设备修改');
local.lists[0].entries[8000].viewedAt = now + 50;
local.lists[0].entries[8000].updatedAt = now + 50;
remote.lists[0].entries[8000].note = '另一设备的备注';
remote.lists[0].entries[8000].updatedAt = now + 60;
local.lists[0].browseRoundStartedAt = now + 10;
remote.lists[0].browseRoundStartedAt = now + 20;
const browsed = core.unpack(core.mergePacked(core.pack(local), core.pack(remote)), 'large').lists[0];
assert.equal(browsed.entries[8000].viewedAt, now + 50, 'browsing survives a later note edit on another device');
assert.equal(browsed.entries[8000].note, '另一设备的备注');
assert.equal(browsed.browseRoundStartedAt, now + 20, 'the latest browsing round wins across devices');

local.deleted.entries.push({ listId: 'large', entryId: 'large-1', deletedAt: now + 30 });
local.lists[0].entries.splice(1, 1);
const deleted = core.unpack(core.mergePacked(core.pack(local), core.pack(remote)), 'large');
assert.equal(deleted.lists[0].entries.length, 14999, 'deletion survives a stale remote edit');
assert(deleted.deleted.entries.some(item => item.entryId === 'large-1'));

remote.lists[0].name = '云端新名称';
remote.lists[0].nameUpdatedAt = now + 40;
const renamed = core.unpack(core.mergePacked(core.pack(local), core.pack(remote)), 'large');
assert.equal(renamed.lists[0].name, '云端新名称');
const vocabularySnapshot = core.empty();
const vocabulary = core.ensureVocabularyList(vocabularySnapshot, now).list;
assert.equal(vocabularySnapshot.selected, core.VOCAB_LIST_ID);
assert.equal(vocabulary.kind, 'vocabulary');
assert.equal(core.ensureVocabularyList(vocabularySnapshot, now).changed, false, 'special list is created once');
vocabulary.entries.push({ id: 'saved-word', word: 'resilient', note: '有韧性的', order: 0,
    createdAt: now, updatedAt: now, savedAt: now, sources: [{ listId: 'large', listName: '导入后的词表', addedAt: now }] });
vocabularySnapshot.deleted.lists.push({ listId: core.VOCAB_LIST_ID, deletedAt: now + 1 });
assert.equal(core.pack(vocabularySnapshot).lists.get(core.VOCAB_LIST_ID).deletedAt, 0, 'special list cannot be deleted');
const restoredVocabulary = core.unpack(core.pack(vocabularySnapshot), core.VOCAB_LIST_ID).lists[0];
assert.equal(restoredVocabulary.kind, 'vocabulary');
assert.equal(restoredVocabulary.entries[0].savedAt, now);
assert.equal(restoredVocabulary.entries[0].sources[0].listId, 'large');
const remoteTombstone = { lists: new Map([[core.VOCAB_LIST_ID, { id: core.VOCAB_LIST_ID, name: '',
    nameUpdatedAt: now + 2, deletedAt: now + 2 }]]), buckets: new Map() };
const recovered = core.unpack(core.mergePacked(core.pack(vocabularySnapshot), remoteTombstone), core.VOCAB_LIST_ID);
assert.equal(recovered.lists[0].name, '生词表');
assert.equal(recovered.lists[0].entries.length, 1);
const guestDefault = core.empty();
core.ensureVocabularyList(guestDefault, now + 100);
const accountRenamed = core.empty();
core.ensureVocabularyList(accountRenamed, now - 100).list.name = '重点生词';
accountRenamed.lists[0].nameUpdatedAt = now - 50;
const nameAfterLogin = core.unpack(core.mergePacked(core.pack(guestDefault), core.pack(accountRenamed)));
assert.equal(nameAfterLogin.lists[0].name, '重点生词', 'an empty guest list cannot replace an account rename');
const deviceA = core.empty();
const deviceB = core.empty();
const wordId = core.vocabularyEntryId('resilient');
for (const [snapshot, sourceId, recordedAt] of [[deviceA, 'list-a', now], [deviceB, 'list-b', now + 5]]) {
    const list = core.ensureVocabularyList(snapshot, recordedAt).list;
    list.entries.push({ id: wordId, word: 'resilient', order: 0, createdAt: recordedAt,
        updatedAt: recordedAt, savedAt: recordedAt,
        sources: [{ listId: sourceId, listName: sourceId, addedAt: recordedAt }] });
}
const joined = core.unpack(core.mergePacked(core.pack(deviceA), core.pack(deviceB)));
assert.equal(joined.lists[0].entries.length, 1, 'the same saved word stays unique across devices');
assert.equal(joined.lists[0].entries[0].sources.length, 2, 'both source lists survive cloud merge');
assert.equal(joined.lists[0].entries[0].savedAt, now, 'the first collection time is retained');
const removedWord = structuredClone(deviceA);
removedWord.lists[0].entries = [];
removedWord.deleted.entries.push({ listId: core.VOCAB_LIST_ID, entryId: wordId, deletedAt: now + 10 });
assert.equal(core.unpack(core.mergePacked(core.pack(deviceA), core.pack(removedWord))).lists[0].entries.length, 0,
    'deleting a saved word wins over an older copy');
const staleEdited = structuredClone(deviceA);
staleEdited.lists[0].entries[0].updatedAt = now + 30;
assert.equal(core.unpack(core.mergePacked(core.pack(removedWord), core.pack(staleEdited))).lists[0].entries.length, 0,
    'a later edit of an old save does not undo deletion');
const addedAgain = structuredClone(deviceA);
addedAgain.lists[0].entries[0].updatedAt = now + 20;
addedAgain.lists[0].entries[0].savedAt = now + 20;
addedAgain.lists[0].entries[0].sources = [{ listId: 'list-c', listName: '新词表', addedAt: now + 20 }];
const rebornWord = core.unpack(core.mergePacked(core.pack(removedWord), core.pack(addedAgain))).lists[0].entries[0];
assert.equal(!!rebornWord, true,
    'a deliberate later addition restores the saved word');
assert.equal(rebornWord.savedAt, now + 20, 'a new save starts a new collection history');
assert.deepEqual(rebornWord.sources.map(source => source.listId), ['list-c'], 'deleted sources do not return');
console.log('15,000-entry cloud packing, order, conflict merge and deletion: OK');
