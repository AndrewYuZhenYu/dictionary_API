const assert = require('node:assert/strict');
const { File } = require('node:buffer');
const WordList = require('../wordlist.js');

const csv = 'word,meaning,example\r\n"in spite of","尽管","In spite of the rain"\r\n"apple","苹果","red, ripe"\r\n';
assert.deepEqual(WordList.parseCsv(csv, 'verbs.csv').map(entry => entry.word), ['in spite of', 'apple']);
assert.equal(WordList.parseCsv(csv)[1].note, '苹果 · red, ripe');

const numbered = '# Unit 1\n1. resilient — 有韧性\n2. in a nutshell — 简言之\n';
assert.deepEqual(WordList.parseTxt(numbered).map(entry => [entry.word, entry.group]), [
    ['resilient', 'Unit 1'], ['in a nutshell', 'Unit 1']
]);
assert.deepEqual(WordList.parseTxt('单词\t释义\napple\t苹果\npear\t梨').map(entry => entry.word), ['apple', 'pear']);
assert.deepEqual(WordList.parseTxt('word,meaning\napple,苹果\npear,梨').map(entry => entry.word), ['apple', 'pear']);
assert.deepEqual(WordList.parseTxt('apple:苹果\nin a nutshell 简言之').map(entry => entry.note), ['苹果', '简言之']);
assert.equal(WordList.parseCsv('序号,单词,释义\n1,apple,苹果')[0].note, '苹果');
assert.deepEqual(WordList.parseCsv('单词,释义\n雅思词汇,\napple,苹果\n翻译,\npear,梨').map(entry => entry.word), ['apple', 'pear']);
assert.deepEqual(WordList.parseCsv('IELTS_Vocabulary_Master\n序号,单词,释义\n1,apple,苹果\n2,pear,梨').map(entry => entry.word), ['apple', 'pear']);
assert.deepEqual(WordList.parseCsv('词条,释义\n勇气,courage\n坚持,perseverance').map(entry => entry.word), ['勇气', '坚持']);
assert.deepEqual(WordList.filterEntries([{word:'apple'}, {word:'agony'}, {word:'词汇表'}, {word:'翻译'}]).map(entry => entry.word), ['apple', 'agony']);
const master = WordList.parseCsv('单词,音标,中文释义（含词性）\nthe,/ðə/,art. 那\nonly,/ˈəʊnli/,adv. 仅仅', '全部词汇总表');
const stage = WordList.parseCsv('单词,音标,中文释义（含词性）\nthe,/ðə/,art. 那', '01 基础英语');
const instructions = WordList.parseCsv('雅思 7.0—8.0 综合英语词汇库\n基于 ECDICT 开源词典构建；非雅思官方词表。', '使用说明');
const merged = WordList.dedupe(WordList.filterEntries(WordList.preferDetailedSheets([...instructions, ...master, ...stage])));
assert.deepEqual(merged.map(entry => [entry.word, entry.group]), [['the', '01 基础英语'], ['only', '全部词汇总表']]);
assert.equal(merged[0].note, '/ðə/ · art. 那');
const exportedRows = WordList.parseCsv('单词,释义/备注,分组,已标记,已收藏\n雅思 7.0—8.0 综合英语词汇库,,使用说明,否,否\n阶段,词条数,词汇统计,否,否\nthe,/ðə/ · art. 那,全部词汇总表,是,否', '旧导出');
assert.deepEqual(exportedRows.map(entry => [entry.word, entry.group, entry.marked]), [['the', '全部词汇总表', true]]);
assert.deepEqual(WordList.dedupe([{ word: 'Apple' }, { word: 'apple' }, { word: 'pear' }]).map(entry => entry.word), ['Apple', 'pear']);
const managed = [{ word: 'apple', note: '红, 苹果', group: '水果', marked: true }];
assert(WordList.exportCsv(managed, { apple: {} }).includes('"红, 苹果"'));
const specialExport = WordList.exportCsv([{ word: 'resilient', savedAt: Date.UTC(2026, 10, 27, 2, 30),
    sources: [{ listName: '基础英语', addedAt: Date.UTC(2026, 10, 27, 2, 30) }] }], {}, { includeVocabularyHistory: true });
assert(specialExport.includes('"首次加入时间","来源词表"'));
assert(specialExport.includes('"基础英语"'));
assert(WordList.exportCsv(managed, {}).includes('"已收藏"\r\n'), 'ordinary exports keep their original columns');
globalThis.fflate = require('../vendor/fflate.min.js');
const archive = globalThis.fflate.unzipSync(WordList.exportXlsx(managed, { apple: {} }));
const sheet = new TextDecoder().decode(archive['xl/worksheets/sheet1.xml']);
assert(sheet.includes('apple') && sheet.includes('红, 苹果') && sheet.includes('已收藏'));

(async () => {
    const gbk = Buffer.from([0x64, 0x6f, 0x67, 0x2c, 0xb9, 0xb7]); // dog,狗 in GB18030
    const entries = await WordList.parseFile(new File([gbk], 'words.csv'));
    assert.equal(entries[0].word, 'dog');
    assert.equal(entries[0].note, '狗');
    const many = Array.from({ length: 15050 }, (_, index) => `word${index},释义${index}`).join('\n');
    assert.equal((await WordList.parseFile(new File([`word,meaning\n${many}`], 'large.csv'))).length, 15050);
    await assert.rejects(WordList.parseFile(new File(['x'], 'words.pdf')), /xlsx/);
    console.log('wordlist parsing: OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
