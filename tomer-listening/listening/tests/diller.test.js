import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateAll, CATALOGS } from '../tools/validate-content.js';
import { normalizeManifest } from '../js/services/contentRepository.js';
import { wordCount, lengthClassOf } from '../js/core/sets.js';

/** Dinleyerek Öğren kataloğu (content/diller): dil × Kolay/Orta/Zor. */
const load = async p => JSON.parse(await readFile(new URL(`../content/diller/${p}`, import.meta.url), 'utf8'));
const manifest = normalizeManifest(await load('manifest.json'));
const SUBS = ['kolay', 'orta', 'zor'];
const EXPECTED = { ES: { kolay: 10, orta: 10, zor: 10 }, PT: { kolay: 10, orta: 10, zor: 10 }, EN: { kolay: 10, orta: 10, zor: 10 }, FR: { kolay: 10, orta: 10, zor: 10 },
  DE: { kolay: 10, orta: 10, zor: 10 }, IT: { kolay: 10, orta: 10, zor: 10 },
  RU: { kolay: 10, orta: 10, zor: 10 }, AR: { kolay: 10, orta: 10, zor: 10 }, ZH: { kolay: 10, orta: 10, zor: 10 },
  HI: { kolay: 5, orta: 5, zor: 5 }, NL: { kolay: 5, orta: 5, zor: 5 }, PL: { kolay: 5, orta: 5, zor: 5 }, EL: { kolay: 5, orta: 5, zor: 5 }, JA: { kolay: 5, orta: 5, zor: 5 }, KO: { kolay: 5, orta: 5, zor: 5 },
  SV: { kolay: 5, orta: 5, zor: 5 }, NO: { kolay: 5, orta: 5, zor: 5 }, DA: { kolay: 5, orta: 5, zor: 5 },
  CS: { kolay: 5, orta: 5, zor: 5 }, HU: { kolay: 5, orta: 5, zor: 5 }, UK: { kolay: 5, orta: 5, zor: 5 },
  HR: { kolay: 5, orta: 5, zor: 5 }, ID: { kolay: 5, orta: 5, zor: 5 }, CA: { kolay: 5, orta: 5, zor: 5 } };
/** Latin alfabesi kullanmayan diller: her satırda okunuş olmalı. */
const WITH_LATIN = ['RU', 'AR', 'ZH', 'HI', 'EL', 'JA', 'KO', 'UK'];
const QUESTIONS = { kolay: 3, orta: 4, zor: 5 };
const levelOf = id => manifest.levels.find(l => l.id === id);
const setsOf = (lvl, sub) => Promise.all(levelOf(lvl).sets[sub].map(load));

test('diller: manifest "app" alanı ve dil bilgileri tam', () => {
  assert.equal(manifest.app.groupLabel, 'Diller');
  assert.ok(manifest.app.heading.length === 2);
  for (const l of manifest.levels) {
    assert.match(l.id, /^[A-Z]{2}$/, `${l.id}: dil kodu iki büyük harf olmalı`);
    assert.ok(l.label && l.flag && l.lang, `${l.id}: label, flag ve lang gerekli`);
  }
});

test('diller: tüm içerik dosyaları şemaya uyuyor ve audio.lang dile uyuyor', async () => {
  const { problems, checked } = await validateAll(CATALOGS.diller);
  assert.deepEqual(problems, []);
  assert.ok(checked >= 495);
});

for (const lvl of Object.keys(EXPECTED)) {
  test(`${lvl}: metin sayıları Kolay ${EXPECTED[lvl].kolay}, Orta ${EXPECTED[lvl].orta}, Zor ${EXPECTED[lvl].zor}`, () => {
    const s = levelOf(lvl).sets;
    assert.deepEqual({ kolay: s.kolay.length, orta: s.orta.length, zor: s.zor.length }, EXPECTED[lvl]);
  });

  test(`${lvl}: soru sayıları (3/4/5), sorular Türkçe, cevaplar tek şıkta değil`, async () => {
    for (const sub of SUBS) {
      for (const set of await setsOf(lvl, sub)) {
        assert.equal(set.questions.length, QUESTIONS[sub], `${set.id}: ${set.questions.length} soru`);
        assert.equal(set.questionLang, 'tr', `${set.id}: sorular Türkçe işaretlenmeli`);
        assert.ok(new Set(set.questions.map(q => q.answer)).size > 1, `${set.id}: tüm cevaplar aynı şıkta`);
      }
    }
  });

  test(`${lvl}: her zorlukta kısa, orta ve uzun metin var; zorluk arttıkça uzuyor`, async () => {
    const avgs = [];
    for (const sub of SUBS) {
      const sets = await setsOf(lvl, sub);
      const words = sets.map(s => wordCount(s.script));
      const classes = new Set(words.map(w => lengthClassOf(w).id));
      assert.deepEqual([...classes].sort(), ['kisa', 'orta', 'uzun'], `${lvl} ${sub}: ${[...classes]}`);
      avgs.push(words.reduce((a, b) => a + b, 0) / words.length);
    }
    assert.ok(avgs[0] < avgs[1] && avgs[1] < avgs[2], `ortalama kelime: ${avgs.map(a => a.toFixed(0)).join(' / ')}`);
  });

  test(`${lvl}: Orta setler diyalog, Zor setlerde dinleme hakkı sınırlı`, async () => {
    for (const set of await setsOf(lvl, 'orta')) assert.ok(Object.keys(set.speakers).length >= 2, `${set.id} diyalog değil`);
    for (const set of await setsOf(lvl, 'zor')) assert.ok(set.audio.maxPlays > 0, `${set.id}: maxPlays yok`);
  });
}

test('diller: başlıklar katalog genelinde benzersiz', async () => {
  const titles = new Set();
  for (const lvl of Object.keys(EXPECTED)) for (const sub of SUBS) for (const set of await setsOf(lvl, sub)) {
    assert.ok(!titles.has(set.title), `başlık tekrar ediyor: ${set.title}`);
    titles.add(set.title);
  }
});

test('wordCount: aksanlı harfler kelimeyi bölmez', () => {
  assert.equal(wordCount([{ text: 'El año está aquí, coração.' }]), 5);
});

test('Latin alfabesi kullanmayan diller: başlık, satır ve kanıtların okunuşu Latin harfleriyle var', async () => {
  const foreign = /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  for (const lvl of WITH_LATIN) for (const sub of SUBS) for (const set of await setsOf(lvl, sub)) {
    for (const s of [set.titleLatin, ...set.script.map(l => l.latin), ...set.questions.map(q => q.evidenceLatin)]) {
      assert.ok(s && !foreign.test(s) && !/\?\p{L}/u.test(s), `${set.id}: ${s}`);
    }
  }
});

test('wordCount: Arapça harekeler kelimeyi bölmez, Çince karakterden tahmin edilir', () => {
  assert.equal(wordCount([{ text: 'أَنَا مِنَ الْمَغْرِب' }]), 3);
  assert.equal(wordCount([{ text: '我是上海人，现在住在北京。' }]), 7);
});

test('her dilde doğru cevaplar A–D arasında dengeli', async () => {
  for (const lvl of Object.keys(EXPECTED)) {
    const counts = [0, 0, 0, 0];
    for (const sub of SUBS) for (const set of await setsOf(lvl, sub)) for (const q of set.questions) counts[q.answer]++;
    const total = counts.reduce((a, b) => a + b, 0);
    assert.ok(Math.max(...counts) / total <= 0.35 && Math.min(...counts) / total >= 0.15, `${lvl}: ${counts}`);
  }
});
