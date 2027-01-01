/**
 * Tarayıcının TTS seslerini yükler ve diyalogdaki her konuşmacıya
 * mümkünse farklı bir ses atar.
 */

const FEMALE = /female|woman|samantha|victoria|karen|zira|aria|jenny|susan|libby|sonia|emma|serena|moira|tessa|fiona|ava|allison|am[eé]lie|audrey|aur[eé]lie|hortense|julie|denise|[eé]lo[iï]se|vivienne|anna|hedda|katja|petra|marlene|vicki|elsa|isabella|alice|federica|paola|irina|svetlana|milena|dariya|huihui|yaoyao|xiaoxiao|xiaoyi|ting-?ting|zariyah|salma|hoda|laila|fatima|kalpana|swara|lekha|colette|fenna|claire|paulina|zofia|zosia|athina|melina|haruka|nanami|ayumi|sayaka|kyoko|heami|sun-?hi|yuna|hedvig|sofie|alva|klara|hillevi|pernille|iselin|\bnora\b|helle|christel|\bsara\b|zuzana|vlasta|iveta|noemi|mariska|polina|lesya|gabrijela|\blana\b|damayanti|gadis|\bjoana\b|montse/i;
const MALE = /\bmale\b|\bman\b|daniel|alex|david|guy|ryan|george|fred|mark|tom|arthur|oliver|aaron|rishi|thomas|paul|henri|nicolas|jacques|r[eé]my|stefan|conrad|markus|yannick|florian|cosimo|luca|diego|giuseppe|pavel|dmitr[iy]|yuri|kangkang|yunxi|yunyang|yunjian|naayf|hamed|shakir|maged|majed|hemant|madhur|frank|maarten|xander|marek|adam|krzysztof|stefanos|nestoras|ichiro|keita|otoya|hattori|in-?joon|hyunsu|bengt|mattias|\boskar\b|\bjon\b|\bfinn\b|henrik|jeppe|magnus|jakub|antonin|szabolcs|tam[aá]s|ostap|\bmatej\b|srecko|sre[cć]ko|andika|\bardi\b|enric/i;
const QUALITY = /natural|neural|premium|enhanced|google/i;

/** Sesler bazı tarayıcılarda geç yüklenir; kısa bir süre bekler. */
export function loadVoices(timeoutMs = 1500) {
  const synth = globalThis.speechSynthesis;
  if (!synth) return Promise.resolve([]);
  const ready = synth.getVoices();
  if (ready.length) return Promise.resolve(ready);

  return new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.('voiceschanged', finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener?.('voiceschanged', finish);
    setTimeout(finish, timeoutMs);
  });
}

/**
 * @param {SpeechSynthesisVoice[]} voices
 * @param {string} lang ör. "en-US"
 * @param {Record<string, {name: string, voice?: 'female'|'male'}>} speakers
 * @returns {Map<string, {voice: SpeechSynthesisVoice|null, pitch: number}>}
 */
export function assignVoices(voices, lang, speakers) {
  const norm = l => (l ?? '').replace('_', '-').toLowerCase();
  const target = norm(lang);
  const base = target.split('-')[0];

  const score = v => (norm(v.lang) === target ? 4 : 0) + (QUALITY.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
  const pool = voices
    .filter(v => norm(v.lang).startsWith(base))
    .sort((a, b) => score(b) - score(a));

  const used = new Set();
  const map = new Map();
  const pitches = [1, 0.85, 1.15, 0.95];

  Object.entries(speakers).forEach(([id, sp], i) => {
    const wanted = sp.voice === 'female' ? FEMALE : sp.voice === 'male' ? MALE : null;
    const pick =
      (wanted && pool.find(v => !used.has(v) && wanted.test(v.name))) ||
      pool.find(v => !used.has(v)) ||
      pool[0] ||
      null;

    if (pick) used.add(pick);
    // Aynı ses tekrar kullanılıyorsa konuşmacıları perdeyle ayır.
    const reused = pick && [...map.values()].some(m => m.voice === pick);
    map.set(id, { voice: pick, pitch: reused || !pick ? pitches[i % pitches.length] : 1 });
  });

  return map;
}
