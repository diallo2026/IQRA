/* IQRA · Atelier de poésie — moteur et contenus repris de DIWÂN – ديوان (application de Souleymane Diallo) :
   moteur métrique (Aroud), bibliothèque de vers attribués (DiwanLibrary), cours et fiches des بحور (DiwanContent).
   Chargé seulement à l'ouverture de l'atelier. */
/* ==== aroud.js ==== */
/* ==========================================================================
   DIWÂN – ديوان · Moteur métrique (علم العروض)
   Règles explicites : écriture arudi, تقطيع, identification des 16 بحور,
   أعاريض/أضرب, زحافات وعلل, diagnostic, localisation des erreurs,
   hypothèses de lecture en cas d'ambiguïté.
   Fonctionne dans le navigateur (window.Aroud) et sous Node (module.exports).
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Aroud = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ----------------------------------------------------------------------
     1. Caractères
     ---------------------------------------------------------------------- */
  const FATHA = '\u064E', DAMMA = '\u064F', KASRA = '\u0650', SUKUN = '\u0652', SHADDA = '\u0651',
    FATHATAN = '\u064B', DAMMATAN = '\u064C', KASRATAN = '\u064D', DAGGER = '\u0670', MADDA = '\u0653',
    WASLA = '\u0671', QSUKUN = '\u06E1', SILENT = '\u06DF', TATWEEL = '\u0640';
  const VOWEL_OF = { [FATHA]: 'a', [DAMMA]: 'u', [KASRA]: 'i' };
  const TAN_OF = { [FATHATAN]: 'a', [DAMMATAN]: 'u', [KASRATAN]: 'i' };
  const MARK_OF = { a: FATHA, u: DAMMA, i: KASRA, '0': SUKUN };
  const SUN = new Set([...'تثدذرزسشصضطظلن']);
  const LETTER_RE = /[\u0621-\u063A\u0641-\u064A\u0671]/;
  const isLetter = c => LETTER_RE.test(c);
  const isConsonantCh = c => c && c !== 'ا' && c !== 'ى';
  const SAT_LETTER = { a: 'ا', i: 'ي', u: 'و' };

  function normalize(s) {
    s = String(s || '');
    s = s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g, ch => ch.normalize('NFKC'));
    s = s.normalize('NFC');
    s = s.replace(/\u06CC/g, 'ي').replace(/\u06A9/g, 'ك').replace(/\u0649\u0670/g, 'ى');
    s = s.replace(/[\u200c\u200d\u200e\u200f]/g, '');
    return s;
  }

  /* Normalisation pour la recherche : sans voyelles, alif/ya/ta unifiés */
  function searchKey(s) {
    return normalize(s).replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[^\u0621-\u064A0-9a-zA-Z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function stripDiacritics(s) { return normalize(s).replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, ''); }

  /* ----------------------------------------------------------------------
     2. Analyse d'un mot en lettres
     ---------------------------------------------------------------------- */
  function parseWord(w) {
    const L = [];
    for (const c of w) {
      if (c === '\u0622') { L.push({ ch: 'ء', v: 'a', madA: true }); L.push({ ch: 'ا', ext: true }); continue; }
      if (isLetter(c)) { const o = { ch: c }; if (c === WASLA) { o.ch = 'ا'; o.wasl = true; } L.push(o); continue; }
      const o = L[L.length - 1]; if (!o) continue;
      if (VOWEL_OF[c]) { o.v = VOWEL_OF[c]; o.sk = false; }
      else if (TAN_OF[c]) o.tn = TAN_OF[c];
      else if (c === SUKUN || c === QSUKUN) { if (!o.v) o.sk = true; }
      else if (c === SHADDA) o.sh = true;
      else if (c === DAGGER) o.dag = true;
      else if (c === SILENT) o.silent = true;
      else if (c === MADDA && o.ch === 'ا') { o.ch = 'ء'; o.v = 'a'; L.push({ ch: 'ا', ext: true }); }
    }
    return L;
  }
  const skel = L => L.map(o => o.ch).join('');
  const markedCount = L => L.filter(o => o.v || o.tn || o.sk || o.sh || o.dag).length;

  /* Mots à orthographe particulière (ce qui se prononce s'écrit, ce qui ne se prononce pas ne s'écrit pas) */
  const SPECIAL = {
    'هذا': 'هٰذَا', 'هذه': 'هٰذِهِ', 'هذي': 'هٰذِي', 'هذان': 'هٰذَانِ', 'هذين': 'هٰذَيْنِ', 'هؤلاء': 'هٰؤُلَاءِ',
    'ذلك': 'ذٰلِكَ', 'ذلكم': 'ذٰلِكُمْ', 'ذلكما': 'ذٰلِكُمَا', 'ذلكن': 'ذٰلِكُنَّ',
    'لكن': 'لٰكِن*', 'لكنما': 'لٰكِنَّمَا', 'لكنه': 'لٰكِنَّهُ', 'لكنها': 'لٰكِنَّهَا', 'لكني': 'لٰكِنِّي', 'لكننا': 'لٰكِنَّنَا',
    'الله': 'اللّٰه*', 'لله': 'لِلّٰه*', 'اللهم': 'اللّٰهُمَّ', 'إله': 'إِلٰه*', 'اله': 'إِلٰه*', 'الإله': 'الْإِلٰه*',
    'الرحمن': 'الرَّحْمٰن*', 'رحمن': 'رَحْمٰن*',
    'أولئك': 'أُو\u06DFلٰئِكَ', 'اولئك': 'أُو\u06DFلٰئِكَ', 'أولو': 'أُو\u06DFلُو', 'اولو': 'أُو\u06DFلُو', 'أولي': 'أُو\u06DFلِي', 'اولي': 'أُو\u06DFلِي',
    'أولات': 'أُو\u06DFلَات*', 'عمرو': 'عَمْر*و\u06DF', 'مائة': 'مِا\u06DFئَة*', 'مائتان': 'مِا\u06DFئَتَانِ', 'مائتين': 'مِا\u06DFئَتَيْنِ',
    'داود': 'دَاوُود*', 'طاوس': 'طَاوُوس*',
    'الذي': 'الَّذِي', 'التي': 'الَّتِي', 'الذين': 'الَّذِينَ', 'اللذين': 'اللَّذَيْنِ', 'اللتين': 'اللَّتَيْنِ'
  };
  const SPECIAL_AFTER_LAM = { 'لذي': 'لَّذِي', 'لتي': 'لَّتِي', 'لذين': 'لَّذِينَ' };
  const PREFIXES = ['', 'و', 'ف', 'ب', 'ك', 'ل', 'وب', 'فب', 'ول', 'فل', 'وك', 'فك', 'ت', 'أ', 'أف', 'أو', 'وت'];

  function applySpecial(L) {
    const s = skel(L);
    for (const p of PREFIXES) {
      if (!s.startsWith(p)) continue;
      const core = s.slice(p.length);
      const canon = SPECIAL[core] || (p.length && p.endsWith('ل') && SPECIAL_AFTER_LAM[core]) || null;
      if (!canon) continue;
      const star = canon.indexOf('*');
      const C = parseWord(canon.replace('*', ''));
      if (star >= 0) { // la voyelle casuelle (et la shadda) viennent de la saisie
        const n = parseWord(canon.slice(0, star)).length;
        const tgt = C[n - 1];
        const userCore = L.slice(p.length);
        let src = userCore[userCore.length - 1];
        if (src && src.ch === 'و' && tgt.ch !== 'و' && userCore.length > 1) src = userCore[userCore.length - 2];
        delete tgt.v; delete tgt.tn; tgt.sk = false;
        if (src) { if (src.v) tgt.v = src.v; if (src.tn) tgt.tn = src.tn; if (src.sk) tgt.sk = true; if (src.sh) tgt.sh = true; }
      }
      return { L: L.slice(0, p.length).concat(C), special: core, prefix: p };
    }
    return { L, special: null };
  }

  const QAT_WORDS = new Set(['ان', 'انا', 'انت', 'انتم', 'انتما', 'انتن', 'او', 'ام', 'اذ', 'اذا', 'الى', 'الا', 'اي', 'اين', 'ايها', 'اما', 'اذن', 'اني', 'انه', 'انها', 'انك', 'انما', 'اخ', 'اخي', 'اب', 'ابي', 'ام', 'امي', 'اهل', 'امر', 'ارض', 'احد', 'اول', 'اخر', 'اكثر', 'اقل', 'ايام', 'انس', 'اسد', 'امل', 'اجل', 'ابدا', 'ايضا', 'ايا', 'الف', 'ارى', 'اري', 'اقول', 'اظن', 'احب', 'اعلم', 'ادري', 'اراك', 'اراه']);

  /* ----------------------------------------------------------------------
     3. Unités prosodiques d'un mot (1 = متحرك, 0 = ساكن, ? = inconnu)
     ---------------------------------------------------------------------- */
  function U(t, ch, mk, k, wi, li, note) { return { t, ch, mk: mk || null, k, wi, li, note: note || null }; }

  function lettersToUnits(L, wi, start, flags) {
    const out = [];
    const last = () => out[out.length - 1];
    const prevVowel = () => { const l = last(); return l && l.t !== '0' ? l.mk : null; };
    const forceVoweled = (mk) => { const l = last(); if (l && l.t === '?') l.t = '1'; if (l && l.t === '1' && !l.mk && mk) l.mk = mk; };
    for (let i = start; i < L.length; i++) {
      const o = L[i];
      if (o.silent || o.skip) continue;
      const next = L[i + 1], prev = L[i - 1];
      const isFinal = i === L.length - 1;
      let ch = o.ch;
      if (ch === 'ا' && !o.asHamza) {
        if (isFinal && prev && prev.tn === 'a') continue;            // ألف تنوين النصب
        if (isFinal && flags.waawJamaa) continue;                     // الألف الفارقة بعد واو الجماعة
        if (prev && prev.ch === 'ء' && prev.tn === 'a' && isFinal) continue;
        forceVoweled('a');
        out.push(U('0', 'ا', '0', o.ext ? 'madd' : 'madd', wi, i, null));
        continue;
      }
      if (ch === 'ى' && !o.sh && !o.v) {
        if (prev && prev.tn === 'a') continue;                         // هُدًى
        if (o.tn) { forceVoweled('a'); out.push(U('0', 'ن', '0', 'tn', wi, i, 'تنوين')); continue; }
        forceVoweled('a');
        out.push(U('0', 'ى', '0', 'madd', wi, i, null));
        continue;
      }
      if (ch === 'ى') ch = 'ي';
      const vow = o.v || o.tn || null;
      if (o.sh) {
        if (last() && last().t === '?') last().t = '1';
        out.push(U('0', ch, '0', 'sh0', wi, i, 'شدّة: الحرف الأول ساكن'));
        out.push(U(vow ? '1' : (isFinal ? '?' : '1'), ch, vow, 'c', wi, i, null));
        if (o.tn) out.push(U('0', 'ن', '0', 'tn', wi, i, 'تنوين'));
      } else if (ch === 'و' || ch === 'ي') {
        if (vow) { out.push(U('1', ch, vow, 'c', wi, i)); if (o.tn) out.push(U('0', 'ن', '0', 'tn', wi, i, 'تنوين')); }
        else if (o.sk) {
          const pv = prevVowel(); forceVoweled(null);
          const isMadd = (ch === 'و' && pv === 'u') || (ch === 'ي' && pv === 'i');
          out.push(U('0', ch, '0', isMadd ? 'madd' : 'lin', wi, i));
        } else {
          if (i === 0 || (out.length === 0)) { out.push(U('1', ch, null, 'c', wi, i)); }
          else {
            const pv = prevVowel();
            const silentNext = flags.waawJamaa && i + 1 === L.length - 1;
            const nextIsMadd = next && !silentNext && ((next.ch === 'ا' && !next.asHamza) || (next.ch === 'ى' && !next.v && !next.sh));
            const lt = last() ? last().t : null;
            if (nextIsMadd) out.push(U('1', ch, 'a', 'c', wi, i));
            else if ((ch === 'و' && pv === 'u') || (ch === 'ي' && pv === 'i')) out.push(U('0', ch, '0', 'madd', wi, i));
            else if ((ch === 'و' && pv === 'i') || (ch === 'ي' && pv === 'u')) out.push(U('1', ch, null, 'c', wi, i));
            else if (lt === '0') out.push(U('1', ch, null, 'c', wi, i));
            else if (pv === 'a' && !isFinal && next && !next.v && !next.sk && !next.sh) out.push(U('?', ch, null, 'wy', wi, i));
            else if (pv === 'a') out.push(U('0', ch, '0', 'lin', wi, i));
            else if (!pv && lt === '?' && !isFinal) out.push(U('?', ch, null, 'wy', wi, i));
            else out.push(U('0', ch, '0', 'madd', wi, i));
            if (out[out.length - 1].t === '0') forceVoweled(null);
          }
        }
      } else {
        if (vow) {
          out.push(U('1', ch, vow, 'c', wi, i));
          if (o.tn) out.push(U('0', 'ن', '0', 'tn', wi, i, 'تنوين'));
        } else if (o.sk) {
          forceVoweled(null);
          out.push(U('0', ch, '0', 'c0', wi, i));
        } else {
          let t = '?';
          if (out.length === 0 && i === 0) t = '1';
          else if (next && ((next.ch === 'ا' && !next.asHamza && !(i + 1 === L.length - 1 && flags.waawJamaa)) || (next.ch === 'ى' && !next.v && !next.sh))) t = '1';
          else if (next && next.sh) t = '1';
          else if (next && next.dag) t = '1';
          out.push(U(t, ch, null, 'c', wi, i));
        }
      }
      if (o.dag) { forceVoweled('a'); out.push(U('0', 'ا', '0', 'dag', wi, i, 'ألف خنجرية تُنطق ولا تُكتب')); }
    }
    return out;
  }

  function cloneL(L) { return L.map(o => Object.assign({}, o)); }

  /* Lectures possibles d'un mot (chacune : unités, début en همزة وصل ?, coût) */
  function wordReadings(raw, wi, pos) {
    const parsed = parseWord(raw);
    const sp = applySpecial(parsed);
    const L0 = sp.L;
    const S = skel(L0);
    const res = [];
    if (!L0.length) return { raw, readings: [], letters: 0, marked: 0 };
    const letters = parsed.length, marked = markedCount(parsed);
    const waawJamaa = L0.length >= 3 && S.endsWith('وا') && !L0[L0.length - 2].v && !L0[L0.length - 2].sh && !L0[L0.length - 2].tn;
    const flags = { waawJamaa };

    const starts = []; // {L, start, pre:[], wasl, article, cost, note}
    const c0 = L0[0];
    const articleAt = (L, li) => { // ل d'article à l'indice li
      const nx = L[li + 1];
      return L[li] && L[li].ch === 'ل' && !L[li].v && !L[li].sh && !L[li].tn && nx && isConsonantCh(nx.ch) && L.length > li + 1;
    };
    const applyArticle = (L, li, pre, wi_) => { // retourne unités du ل
      const nx = L[li + 1];
      L[li].skip = true;
      if (SUN.has(nx.ch)) { if (!nx.sh) { L[li + 1] = Object.assign({}, nx, { sh: true }); } return []; }
      return [U('0', 'ل', '0', 'art', wi_, li, 'لام التعريف القمرية ساكنة')];
    };

    if (c0.ch === 'ا' && !c0.ext && L0[1] && L0[1].ch === 'ل' && L0[1].sh && L0.length >= 3) {
      const L = cloneL(L0); L[0].skip = true;
      starts.push({ L, start: 1, pre: [], wasl: true, article: true, cost: 0, note: 'همزة وصل (أل مدغمة في اللام)' });
    } else if (['و', 'ف', 'ب', 'ك'].includes(c0.ch) && L0[1] && L0[1].ch === 'ا' && !L0[1].v && !L0[1].ext && L0[2] && L0[2].ch === 'ل' && L0[2].sh) {
      const L = cloneL(L0); L[1].skip = true;
      if (!L[0].v) L[0].v = (c0.ch === 'ب' || c0.ch === 'ك') ? 'i' : 'a';
      starts.push({ L, start: 0, pre: [], wasl: false, cost: 0, note: 'أل مدغمة بعد حرف' });
    } else if (c0.ch === 'ا' && !c0.ext) {
      const isArt = S.startsWith('ال') && L0.length >= 3 && articleAt(L0, 1);
      if (c0.wasl || isArt) {
        const L = cloneL(L0); L[0].skip = true;
        const pre = isArt ? applyArticle(L, 1, [], wi) : [];
        starts.push({ L, start: isArt ? 2 : 1, pre, wasl: true, article: isArt, cost: 0, note: isArt ? 'همزة وصل (أل التعريف)' : 'همزة وصل' });
      } else if (c0.v) {
        const L = cloneL(L0); L[0] = Object.assign({}, L[0], { ch: 'أ', asHamza: true });
        starts.push({ L, start: 0, pre: [], wasl: false, cost: 0 });
      } else {
        const n1 = L0[1];
        const qat = () => { const L = cloneL(L0); L[0] = Object.assign({}, L[0], { ch: 'أ', asHamza: true }); return { L, start: 0, pre: [], wasl: false, cost: 0, note: 'قُرئت الألف همزة قطع' }; };
        const wasl = () => { const L = cloneL(L0); L[0].skip = true; if (L[1] && !L[1].v && !L[1].sh) L[1] = Object.assign({}, L[1], { sk: true }); return { L, start: 1, pre: [], wasl: true, cost: 0, note: 'قُرئت الألف همزة وصل' }; };
        const sk0 = searchKey(S);
        if (n1 && n1.v) starts.push(qat());
        else if (QAT_WORDS.has(sk0)) starts.push(qat());
        else if (n1 && n1.sk) { starts.push(wasl()); const q = qat(); q.cost = 1.2; starts.push(q); }
        else { const q = qat(); q.cost = 0.3; starts.push(q); const w = wasl(); w.cost = 0.8; starts.push(w); }
      }
    } else if (['و', 'ف', 'ب', 'ك'].includes(c0.ch) && L0[1] && L0[1].ch === 'ا' && !L0[1].v && !L0[1].ext && L0[2] && L0[2].ch === 'ل' && L0.length >= 4 && articleAt(L0, 2)) {
      const L = cloneL(L0); L[1].skip = true;
      if (!L[0].v) L[0].v = (c0.ch === 'ب' || c0.ch === 'ك') ? 'i' : 'a';
      const pre = lettersToUnits(L.slice(0, 1), wi, 0, {});
      const art = applyArticle(L, 2, [], wi);
      starts.push({ L, start: 3, pre: pre.concat(art), wasl: false, cost: 0, note: 'أل التعريف بعد حرف' });
    } else if (c0.ch === 'ل' && L0[1] && L0[1].ch === 'ل' && L0.length >= 3 && articleAt(L0, 1) && !sp.special) {
      const L = cloneL(L0);
      if (!L[0].v) L[0].v = 'i';
      const pre = [U('1', 'ل', L[0].v, 'c', wi, 0)];
      const art = applyArticle(L, 1, [], wi);
      starts.push({ L, start: 2, pre: pre.concat(art), wasl: false, cost: 0, note: 'لام الجر مع أل' });
    } else if (['و', 'ف'].includes(c0.ch) && L0[1] && L0[1].ch === 'ا' && !L0[1].v && !L0[1].ext && L0[2] && isConsonantCh(L0[2].ch) && !L0[2].v && !L0[2].sh && !L0[2].tn && L0.length >= 4) {
      const mk = () => { const L = cloneL(L0); if (!L[0].v) L[0].v = 'a'; return L; };
      const Lw = mk(); Lw[1].skip = true; Lw[2] = Object.assign({}, Lw[2], { sk: true });
      if (L0[2].sk) starts.push({ L: Lw, start: 0, pre: [], wasl: false, cost: 0, note: 'همزة وصل بعد الواو/الفاء' });
      else {
        starts.push({ L: Lw, start: 0, pre: [], wasl: false, cost: 0.5, note: 'همزة وصل بعد الواو/الفاء (مفترضة)' });
        starts.push({ L: mk(), start: 0, pre: [], wasl: false, cost: 0.5, note: 'الألف حرف مدّ (مفترض)' });
      }
    } else {
      starts.push({ L: cloneL(L0), start: 0, pre: [], wasl: false, cost: 0 });
    }

    for (const st of starts) {
      let units = st.pre.concat(lettersToUnits(st.L, wi, st.start, flags));
      if (st.wasl && units.length && units[0].t !== '0') {
        // après همزة الوصل vient toujours un ساكن
        if (units[0].t === '?') units[0].t = '0';
      }
      const base = { units, wasl: st.wasl, article: !!st.article, cost: st.cost, notes: st.note ? [st.note] : [] };
      const variants = [base];
      // هاء الضمير
      const lastL = st.L[st.L.length - 1];
      const lu = units[units.length - 1];
      if (!pos.last && lastL && lastL.ch === 'ه' && (lastL.v === 'u' || lastL.v === 'i') && !lastL.tn && units.length >= 2 && lu && lu.ch === 'ه') {
        const before = units[units.length - 2];
        const sat = { units: units.concat([U('0', SAT_LETTER[lastL.v], '0', 'sat', wi, st.L.length - 1, 'إشباع هاء الضمير')]), wasl: base.wasl, article: base.article, cost: base.cost, notes: base.notes.concat(['إشباع هاء الضمير']) };
        if (before.t !== '0') { sat.cost += 0; base.cost += 0.9; variants.push(sat); }
        else { sat.cost += 1.6; variants.push(sat); }
      }
      // ميم الجمع
      if (!pos.last && lastL && lastL.ch === 'م' && lastL.v === 'u' && st.L.length >= 2) {
        const pl = st.L[st.L.length - 2];
        if (['ه', 'ك', 'ت'].includes(pl.ch) && (pl.v === 'u' || pl.v === 'i')) {
          const sat = { units: units.concat([U('0', 'و', '0', 'sat', wi, st.L.length - 1, 'إشباع ميم الجمع')]), wasl: base.wasl, article: base.article, cost: base.cost, notes: base.notes.concat(['إشباع ميم الجمع']) };
          base.cost += 0.8; variants.push(sat);
        }
      }
      // أنا
      const sk = searchKey(S);
      if (/^(و|ف)?انا$/.test(sk) && lu && lu.k === 'madd') {
        const drop = { units: units.slice(0, -1), wasl: base.wasl, article: base.article, cost: base.cost + 1, notes: base.notes.concat(['حذف ألف «أنا» في الوصل']) };
        variants.push(drop);
      }
      // fin d'hémistiche : dernière lettre non vocalisée
      for (const v of variants.slice()) {
        const l = v.units[v.units.length - 1];
        if (pos.last && l && l.t === '?') {
          const a = Object.assign({}, v, { units: v.units.map((x, k) => k === v.units.length - 1 ? Object.assign({}, x, { t: '1' }) : x) });
          const b = Object.assign({}, v, { units: v.units.map((x, k) => k === v.units.length - 1 ? Object.assign({}, x, { t: '0', mk: '0' }) : x), cost: v.cost + 0.1 });
          const idx = variants.indexOf(v); variants.splice(idx, 1, a, b);
        }
      }
      res.push(...variants);
    }
    return { raw, readings: res, letters, marked, special: sp.special };
  }

  /* ----------------------------------------------------------------------
     4. Assemblage d'un hémistiche (règles de liaison)
     ---------------------------------------------------------------------- */
  function tokenize(text) {
    return normalize(text).replace(/[^\u0621-\u065F\u0670\u0671\u06D6-\u06ED\u0640\s]/g, ' ').split(/\s+/).filter(Boolean)
      .map(w => w.replace(/\u0640/g, '')).filter(w => /[\u0621-\u064A\u0671]/.test(w));
  }

  function resolveBeforeWasl(out) {
    const lu = out[out.length - 1];
    if (!lu) return null;
    if (lu.k === 'madd' || lu.k === 'dag' || lu.k === 'sat') {
      out.pop();
      const nl = out[out.length - 1]; if (nl) nl.note = 'حُذف حرف المدّ بعده لالتقاء الساكنين';
      return 'drop';
    }
    if (lu.k === 'lin') { lu.t = '1'; lu.mk = lu.ch === 'و' ? 'u' : 'i'; lu.k = 'help'; lu.note = 'حُرّك لالتقاء الساكنين'; return 'move'; }
    if (lu.t === '0') { lu.t = '1'; lu.mk = (lu.k === 'tn') ? 'i' : (lu.ch === 'م' ? 'u' : 'i'); lu.k = 'help'; lu.note = 'حُرّك لالتقاء الساكنين'; return 'move'; }
    if (lu.t === '?') { lu.t = '1'; return 'move'; }
    return null;
  }

  function assemble(words, choice, opts) {
    const out = [];
    const notes = [];
    words.forEach((w, j) => {
      const r = w.readings[choice[j]];
      let u = r.units.map(x => Object.assign({}, x));
      if (r.wasl) {
        if (j === 0 && !opts.continued) u.unshift(U('1', 'ا', r.article ? 'a' : 'i', 'wasl', w.wi, 0, 'همزة الوصل يُنطق بها في أول الشطر'));
        else resolveBeforeWasl(out);
      }
      if (r.notes) r.notes.forEach(n => notes.push({ wi: w.wi, note: n }));
      out.push(...u);
    });
    if (!out.length) return { units: out, notes };
    if (!opts.noEndSat) {
      const last = out[out.length - 1];
      if (last.t === '1') out.push(U('0', SAT_LETTER[last.mk] || 'ـ', '0', 'sat', last.wi, last.li, 'إشباع حركة آخر الشطر'));
      else if (last.k === 'tn') { const pv = out[out.length - 2]; last.ch = SAT_LETTER[pv && pv.mk] || 'ا'; last.k = 'sat'; last.note = 'التنوين في آخر الشطر يُنطق مدّاً'; }
    }
    // contraintes phonotactiques
    for (let pass = 0; pass < 3; pass++) {
      if (out[0].t === '?') out[0].t = '1';
      for (let k = 1; k < out.length; k++) {
        const isEnd = k === out.length - 1;
        if (out[k].t === '?' && out[k - 1].t === '0' && !isEnd) out[k].t = '1';
        if (out[k].t === '0' && out[k - 1].t === '?' && !isEnd) out[k - 1].t = '1';
      }
    }
    if (out[0].t === '0') notes.push({ wi: out[0].wi, note: 'لا يُبتدأ بساكن' });
    return { units: out, notes };
  }

  function hemistichCombos(words, opts, maxCombos) {
    let beam = [{ choice: [], cost: 0 }];
    for (const w of words) {
      const nb = [];
      for (const b of beam) w.readings.forEach((r, ri) => nb.push({ choice: b.choice.concat(ri), cost: b.cost + r.cost }));
      nb.sort((a, b) => a.cost - b.cost);
      beam = nb.slice(0, maxCombos || 48);
    }
    const seen = new Map();
    for (const b of beam) {
      const a = assemble(words, b.choice, opts);
      const key = a.units.map(u => u.t).join('');
      if (!seen.has(key) || seen.get(key).cost > b.cost) seen.set(key, { units: a.units, notes: a.notes, cost: b.cost, choice: b.choice, key });
    }
    return [...seen.values()].sort((a, b) => a.cost - b.cost);
  }

  function prepareHemistich(text, opts) {
    const toks = tokenize(text);
    const words = toks.map((t, i) => Object.assign(wordReadings(t, i, { first: i === 0, last: i === toks.length - 1 && !opts.noEndSat }), { wi: i }));
    words.forEach(w => { if (!w.readings.length) w.readings = [{ units: [], wasl: false, cost: 0, notes: [] }]; });
    return { text, tokens: toks, words };
  }

  /* ----------------------------------------------------------------------
     5. Tafāʿīl et leurs variantes (زحافات وعلل)
     ---------------------------------------------------------------------- */
  const QCOST = { s: 0, h: 0.25, g: 0.6, w: 1.8, r: 2.6, l: 0, t: 0.35 };
  const QLABEL = {
    s: { ar: 'سالمة', fr: 'intact' },
    h: { ar: 'زحاف حسن', fr: 'altération courante' },
    g: { ar: 'زحاف صالح', fr: 'altération admise' },
    w: { ar: 'زحاف قبيح أو قليل', fr: 'altération admise mais peu appréciée' },
    r: { ar: 'نادر', fr: 'rare' },
    l: { ar: 'لازمة في هذه الصورة', fr: 'imposée par cette forme' },
    t: { ar: 'تصريع', fr: 'taṣrīʿ (ʿarūḍ alignée sur le ḍarb)' }
  };
  function V(n, p, z, q, eq) { return { n, p, z, q, eq: eq || n }; }
  const FEET = {
    'فعولن': { base: '11010', v: {
      s: V('فعولن', '11010', 'سالمة', 's'), qabd: V('فعولُ', '1101', 'القبض', 'h'),
      hadhf: V('فعو', '110', 'الحذف', 'l', 'فعَلْ'), qasr: V('فعولْ', '1100', 'القصر', 'l'), batr: V('فعْ', '10', 'البتر', 'l'),
      thalm: V('عولن', '1010', 'الثلم (خرم فعولن)', 'r', 'فعْلن'), tharm: V('عولُ', '101', 'الثرم (خرم مع قبض)', 'r', 'فعْلُ') } },
    'مفاعيلن': { base: '1101010', v: {
      s: V('مفاعيلن', '1101010', 'سالمة', 's'), qabd: V('مفاعِلن', '110110', 'القبض', 'g', 'مفاعلن'), kaff: V('مفاعيلُ', '110101', 'الكف', 'g'),
      hadhf: V('مفاعي', '11010', 'الحذف', 'l', 'فعولن'), kharm: V('فاعيلن', '101010', 'الخرم', 'r', 'مفعولن'),
      kharb: V('فاعيلُ', '10101', 'الخرب (خرم مع كف)', 'r', 'مفعولُ'), shatr: V('فاعِلن', '10110', 'الشتر (خرم مع قبض)', 'r', 'فاعلن') } },
    'فاعلن': { base: '10110', v: {
      s: V('فاعلن', '10110', 'سالمة', 's'), khabn: V('فَعِلن', '1110', 'الخبن', 'h', 'فعِلن'), qat3: V('فاعِلْ', '1010', 'القطع', 'l', 'فعْلن'),
      tash: V('فالُن', '1010', 'التشعيث (القطع)', 'h', 'فعْلن'), tadh: V('فاعلانْ', '101100', 'التذييل', 'l'), tadhK: V('فَعِلانْ', '11100', 'الخبن مع التذييل', 'l'),
      tarf: V('فاعلاتن', '1011010', 'الترفيل', 'l'), tarfK: V('فَعِلاتن', '111010', 'الخبن مع الترفيل', 'l') } },
    'فاعلاتن': { base: '1011010', v: {
      s: V('فاعلاتن', '1011010', 'سالمة', 's'), khabn: V('فَعِلاتن', '111010', 'الخبن', 'h', 'فعِلاتن'), kaff: V('فاعلاتُ', '101101', 'الكف', 'g'),
      shakl: V('فَعِلاتُ', '11101', 'الشكل (خبن مع كف)', 'w', 'فعِلاتُ'), hadhf: V('فاعلا', '10110', 'الحذف', 'l', 'فاعلن'),
      hadhfK: V('فَعِلا', '1110', 'الحذف مع الخبن', 'l', 'فعِلن'), qasr: V('فاعلاتْ', '101100', 'القصر', 'l', 'فاعلانْ'),
      qasrK: V('فَعِلاتْ', '11100', 'القصر مع الخبن', 'l', 'فعِلانْ'), batr: V('فاعِلْ', '1010', 'البتر', 'l', 'فعْلن'),
      tash: V('فالاتن', '101010', 'التشعيث', 'g', 'مفعولن'), tasb: V('فاعلاتانْ', '10110100', 'التسبيغ', 'l'),
      tasbK: V('فَعِلاتانْ', '1110100', 'الخبن مع التسبيغ', 'l') } },
    'مستفعلن': { base: '1010110', v: {
      s: V('مستفعلن', '1010110', 'سالمة', 's'), khabn: V('مُتَفْعِلن', '110110', 'الخبن', 'h', 'مفاعلن'), tayy: V('مُسْتَعِلن', '101110', 'الطي', 'h', 'مفتعلن'),
      khabl: V('مُتَعِلن', '11110', 'الخبل (خبن مع طي)', 'w', 'فعِلَتن'), qat3: V('مستفعِلْ', '101010', 'القطع', 'l', 'مفعولن'),
      qat3K: V('مُتَفْعِلْ', '11010', 'القطع مع الخبن', 'l', 'فعولن'), tadh: V('مستفعلانْ', '10101100', 'التذييل', 'l'),
      tadhK: V('مُتَفْعِلانْ', '1101100', 'التذييل مع الخبن', 'l', 'مفاعلانْ'), tadhT: V('مُسْتَعِلانْ', '1011100', 'التذييل مع الطي', 'l', 'مفتعلانْ') } },
    'مستفع لن': { base: '1010110', v: {
      s: V('مستفعِ لن', '1010110', 'سالمة', 's'), khabn: V('مُتَفْعِ لن', '110110', 'الخبن', 'h', 'مفاعلن'), kaff: V('مستفعِ لُ', '101011', 'الكف', 'g', 'مستفعِلُ'),
      shakl: V('مُتَفْعِ لُ', '11011', 'الشكل (خبن مع كف)', 'w', 'مفاعِلُ'), qasrK: V('مُتَفْعِ لْ', '11010', 'الخبن مع القصر', 'l', 'فعولن') } },
    'مفاعلتن': { base: '1101110', v: {
      s: V('مفاعَلَتن', '1101110', 'سالمة', 's'), asb: V('مفاعَلْتن', '1101010', 'العصب', 'h', 'مفاعيلن'), aql: V('مفاعَتن', '110110', 'العقل', 'w', 'مفاعلن'),
      naqs: V('مفاعَلْتُ', '110101', 'النقص (عصب مع كف)', 'w', 'مفاعيلُ'), qatf: V('مفاعَلْ', '11010', 'القطف', 'l', 'فعولن'),
      adb: V('فاعَلَتن', '101110', 'العضب (خرم مفاعلتن)', 'r', 'مفتعلن'), qasm: V('فاعَلْتن', '101010', 'القصم (خرم مع عصب)', 'r', 'مفعولن') } },
    'متفاعلن': { base: '1110110', v: {
      s: V('متفاعلن', '1110110', 'سالمة', 's'), idmar: V('مُتْفاعلن', '1010110', 'الإضمار', 'h', 'مستفعلن'), waqs: V('مُفاعِلن', '110110', 'الوقص', 'g', 'مفاعلن'),
      khazl: V('مُتْفَعِلن', '101110', 'الخزل (إضمار مع طي)', 'w', 'مفتعلن'), qat3: V('متفاعِلْ', '111010', 'القطع', 'l', 'فعِلاتن'),
      qat3I: V('مُتْفاعِلْ', '101010', 'القطع مع الإضمار', 'l', 'مفعولن'), hadhadh: V('متَفا', '1110', 'الحذذ', 'l', 'فعِلن'),
      hadhadhI: V('مُتْفا', '1010', 'الحذذ مع الإضمار', 'l', 'فعْلن'), tarf: V('متفاعلاتن', '111011010', 'الترفيل', 'l'),
      tarfI: V('مُتْفاعلاتن', '101011010', 'الترفيل مع الإضمار', 'l', 'مستفعلاتن'), tadh: V('متفاعلانْ', '11101100', 'التذييل', 'l'),
      tadhI: V('مُتْفاعلانْ', '10101100', 'التذييل مع الإضمار', 'l', 'مستفعلانْ') } },
    'مفعولات': { base: '1010101', v: {
      s: V('مفعولاتُ', '1010101', 'سالمة', 's'), khabn: V('مَعُولاتُ', '110101', 'الخبن', 'g', 'فعولاتُ'), tayy: V('مَفْعُلاتُ', '101101', 'الطي', 'h', 'فاعلاتُ'),
      khabl: V('مَعُلاتُ', '11101', 'الخبل (خبن مع طي)', 'w', 'فعِلاتُ'), tk: V('مَفْعُلا', '10110', 'الطي مع الكشف', 'l', 'فاعلن'),
      tw: V('مَفْعُلاتْ', '101100', 'الطي مع الوقف', 'l', 'فاعلانْ'), kk: V('مَعُلا', '1110', 'الخبل مع الكشف', 'l', 'فعِلن'),
      salm: V('مَفْعُو', '1010', 'الصلم', 'l', 'فعْلن'), waqf: V('مفعولاتْ', '1010100', 'الوقف', 'l', 'مفعولانْ'),
      kashf: V('مفعولا', '101010', 'الكشف', 'l', 'مفعولن') } }
  };
  function P(foot, ...specs) {
    const F = FEET[foot];
    return specs.map(sp => {
      const [k, q] = sp.split(':');
      const v = F.v[k]; if (!v) throw new Error('variant ' + foot + '/' + k);
      return Object.assign({}, v, { key: k, base: foot, q: q || v.q });
    });
  }
  function form(id, kind, ar, fr, sadr, ajuz, extra) { return Object.assign({ id, kind, ar, fr, sadr, ajuz }, extra || {}); }

  /* Positions de remplissage (حشو) réutilisées */
  const H = {
    fa: () => P('فعولن', 's', 'qabd'),
    faStart: () => P('فعولن', 's', 'qabd', 'thalm', 'tharm'),
    mfHashw: () => P('مفاعيلن', 's', 'kaff:g', 'qabd:w'),
    fl: () => P('فاعلن', 's', 'khabn'),
    flt: () => P('فاعلاتن', 's', 'khabn', 'kaff', 'shakl'),
    mst: () => P('مستفعلن', 's', 'khabn', 'tayy', 'khabl'),
    mstB: () => P('مستفعلن', 's', 'khabn', 'tayy:g', 'khabl'),
    mstL: () => P('مستفع لن', 's', 'khabn', 'kaff', 'shakl'),
    mfa: () => P('مفاعلتن', 's', 'asb', 'aql', 'naqs'),
    mfaStart: () => P('مفاعلتن', 's', 'asb', 'aql', 'naqs', 'adb', 'qasm'),
    mtf: () => P('متفاعلن', 's', 'idmar', 'waqs', 'khazl'),
    hz: () => P('مفاعيلن', 's', 'kaff:h', 'qabd:w'),
    hzStart: () => P('مفاعيلن', 's', 'kaff:h', 'qabd:w', 'kharm', 'kharb', 'shatr')
  };

  const METERS = [
    { id: 'tawil', ar: 'الطويل', fr: 'Le Long', tr: 'al-Ṭawīl', circle: 'دائرة المختلف', usage: 'تام', key: ['طَوِيلٌ لَهُ دُونَ الْبُحُورِ فَضَائِلُ', 'فَعُولُنْ مَفَاعِيلُنْ فَعُولُنْ مَفَاعِلُ'],
      base: ['فعولن', 'مفاعيلن', 'فعولن', 'مفاعيلن'],
      forms: [
        form('tawil-1', 'تام', 'العروض مقبوضة والضرب صحيح', 'ʿarūḍ contractée, ḍarb intact',
          [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 'qabd:l')], [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 's:l')]),
        form('tawil-2', 'تام', 'العروض مقبوضة والضرب مقبوض مثلها', 'ʿarūḍ et ḍarb contractés',
          [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 'qabd:l')], [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 'qabd:l')]),
        form('tawil-3', 'تام', 'العروض مقبوضة والضرب محذوف', 'ʿarūḍ contractée, ḍarb apocopé (maḥdhūf)',
          [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 'qabd:l')], [H.faStart(), H.mfHashw(), H.fa(), P('مفاعيلن', 'hadhf:l')])
      ] },
    { id: 'madid', ar: 'المديد', fr: 'Le Prolongé', tr: 'al-Madīd', circle: 'دائرة المختلف', usage: 'مجزوء وجوباً', key: ['لِمَدِيدِ الشِّعْرِ عِنْدِي صِفَاتُ', 'فَاعِلَاتُنْ فَاعِلُنْ فَاعِلَاتُ'],
      base: ['فاعلاتن', 'فاعلن', 'فاعلاتن', 'فاعلن'],
      forms: [
        form('madid-1', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.flt(), H.fl(), P('فاعلاتن', 's:l', 'khabn')], [H.flt(), H.fl(), P('فاعلاتن', 's:l', 'khabn')]),
        form('madid-2', 'مجزوء', 'العروض محذوفة والضرب مقصور', 'ʿarūḍ apocopée, ḍarb raccourci (maqṣūr)',
          [H.flt(), H.fl(), P('فاعلاتن', 'hadhf:l')], [H.flt(), H.fl(), P('فاعلاتن', 'qasr:l', 'qasrK:g')]),
        form('madid-3', 'مجزوء', 'العروض محذوفة والضرب محذوف', 'ʿarūḍ et ḍarb apocopés',
          [H.flt(), H.fl(), P('فاعلاتن', 'hadhf:l')], [H.flt(), H.fl(), P('فاعلاتن', 'hadhf:l')]),
        form('madid-4', 'مجزوء', 'العروض محذوفة والضرب أبتر', 'ʿarūḍ apocopée, ḍarb amputé (abtar)',
          [H.flt(), H.fl(), P('فاعلاتن', 'hadhf:l')], [H.flt(), H.fl(), P('فاعلاتن', 'batr:l')]),
        form('madid-5', 'مجزوء', 'العروض محذوفة مخبونة والضرب مثلها', 'ʿarūḍ et ḍarb apocopés et allégés (khabn)',
          [H.flt(), H.fl(), P('فاعلاتن', 'hadhfK:l')], [H.flt(), H.fl(), P('فاعلاتن', 'hadhfK:l')]),
        form('madid-6', 'مجزوء', 'العروض محذوفة مخبونة والضرب أبتر', 'ʿarūḍ apocopée allégée, ḍarb amputé',
          [H.flt(), H.fl(), P('فاعلاتن', 'hadhfK:l')], [H.flt(), H.fl(), P('فاعلاتن', 'batr:l')])
      ] },
    { id: 'basit', ar: 'البسيط', fr: "L'Étendu", tr: 'al-Basīṭ', circle: 'دائرة المختلف', usage: 'تام ومجزوء ومخلّع', key: ['إِنَّ الْبَسِيطَ لَدَيْهِ يُبْسَطُ الْأَمَلُ', 'مُسْتَفْعِلُنْ فَاعِلُنْ مُسْتَفْعِلُنْ فَعِلُ'],
      base: ['مستفعلن', 'فاعلن', 'مستفعلن', 'فاعلن'],
      forms: [
        form('basit-1', 'تام', 'العروض مخبونة والضرب مخبون', 'ʿarūḍ et ḍarb allégés (khabn)',
          [H.mstB(), H.fl(), H.mstB(), P('فاعلن', 'khabn:l')], [H.mstB(), H.fl(), H.mstB(), P('فاعلن', 'khabn:l')]),
        form('basit-2', 'تام', 'العروض مخبونة والضرب مقطوع', 'ʿarūḍ allégée, ḍarb tronqué (maqṭūʿ)',
          [H.mstB(), H.fl(), H.mstB(), P('فاعلن', 'khabn:l')], [H.mstB(), H.fl(), H.mstB(), P('فاعلن', 'qat3:l')]),
        form('basit-3', 'مجزوء', 'العروض صحيحة والضرب مذيّل', 'ʿarūḍ intacte, ḍarb allongé (mudhayyal)',
          [H.mstB(), H.fl(), P('مستفعلن', 's:l', 'khabn', 'tayy:g')], [H.mstB(), H.fl(), P('مستفعلن', 'tadh:l', 'tadhK:g', 'tadhT:g')]),
        form('basit-4', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mstB(), H.fl(), P('مستفعلن', 's:l', 'khabn', 'tayy:g')], [H.mstB(), H.fl(), P('مستفعلن', 's:l', 'khabn', 'tayy:g')]),
        form('basit-5', 'مجزوء', 'العروض صحيحة والضرب مقطوع', 'ʿarūḍ intacte, ḍarb tronqué',
          [H.mstB(), H.fl(), P('مستفعلن', 's:l', 'khabn', 'tayy:g')], [H.mstB(), H.fl(), P('مستفعلن', 'qat3:l')]),
        form('basit-6', 'مجزوء', 'العروض مقطوعة والضرب مقطوع', 'ʿarūḍ et ḍarb tronqués',
          [H.mstB(), H.fl(), P('مستفعلن', 'qat3:l')], [H.mstB(), H.fl(), P('مستفعلن', 'qat3:l')]),
        form('basit-7', 'مخلّع', 'مخلّع البسيط: العروض والضرب مخبونان مقطوعان (فعولن)', 'basīṭ mukhallaʿ : ʿarūḍ et ḍarb en فعولن',
          [H.mstB(), H.fl(), P('مستفعلن', 'qat3K:l')], [H.mstB(), H.fl(), P('مستفعلن', 'qat3K:l')])
      ] },
    { id: 'wafir', ar: 'الوافر', fr: "L'Abondant", tr: 'al-Wāfir', circle: 'دائرة المؤتلف', usage: 'تام ومجزوء', key: ['بُحُورُ الشِّعْرِ وَافِرُهَا جَمِيلُ', 'مُفَاعَلَتُنْ مُفَاعَلَتُنْ فَعُولُ'],
      base: ['مفاعلتن', 'مفاعلتن', 'مفاعلتن'],
      forms: [
        form('wafir-1', 'تام', 'العروض مقطوفة والضرب مقطوف', 'ʿarūḍ et ḍarb cueillis (maqṭūf)',
          [H.mfaStart(), H.mfa(), P('مفاعلتن', 'qatf:l')], [H.mfaStart(), H.mfa(), P('مفاعلتن', 'qatf:l')]),
        form('wafir-2', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mfaStart(), P('مفاعلتن', 's:l', 'asb')], [H.mfaStart(), P('مفاعلتن', 's:l')]),
        form('wafir-3', 'مجزوء', 'العروض صحيحة والضرب معصوب', 'ʿarūḍ intacte, ḍarb ʿaṣb (مفاعيلن)',
          [H.mfaStart(), P('مفاعلتن', 's:l', 'asb')], [H.mfaStart(), P('مفاعلتن', 'asb:l')])
      ] },
    { id: 'kamil', ar: 'الكامل', fr: 'Le Parfait', tr: 'al-Kāmil', circle: 'دائرة المؤتلف', usage: 'تام ومجزوء', key: ['كَمَلَ الْجَمَالُ مِنَ الْبُحُورِ الْكَامِلُ', 'مُتَفَاعِلُنْ مُتَفَاعِلُنْ مُتَفَاعِلُ'],
      base: ['متفاعلن', 'متفاعلن', 'متفاعلن'],
      forms: [
        form('kamil-1', 'تام', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mtf(), H.mtf(), P('متفاعلن', 's:l', 'idmar', 'waqs')], [H.mtf(), H.mtf(), P('متفاعلن', 's:l', 'idmar', 'waqs')]),
        form('kamil-2', 'تام', 'العروض صحيحة والضرب مقطوع', 'ʿarūḍ intacte, ḍarb tronqué',
          [H.mtf(), H.mtf(), P('متفاعلن', 's:l', 'idmar', 'waqs')], [H.mtf(), H.mtf(), P('متفاعلن', 'qat3:l', 'qat3I:h')]),
        form('kamil-3', 'تام', 'العروض صحيحة والضرب أحذّ مضمر', 'ʿarūḍ intacte, ḍarb aḥadhdh muḍmar',
          [H.mtf(), H.mtf(), P('متفاعلن', 's:l', 'idmar', 'waqs')], [H.mtf(), H.mtf(), P('متفاعلن', 'hadhadhI:l')]),
        form('kamil-4', 'تام', 'العروض حذّاء والضرب أحذّ', 'ʿarūḍ et ḍarb aḥadhdh (متفا)',
          [H.mtf(), H.mtf(), P('متفاعلن', 'hadhadh:l')], [H.mtf(), H.mtf(), P('متفاعلن', 'hadhadh:l')]),
        form('kamil-5', 'تام', 'العروض حذّاء والضرب أحذّ مضمر', 'ʿarūḍ aḥadhdh, ḍarb aḥadhdh muḍmar',
          [H.mtf(), H.mtf(), P('متفاعلن', 'hadhadh:l')], [H.mtf(), H.mtf(), P('متفاعلن', 'hadhadhI:l')]),
        form('kamil-6', 'مجزوء', 'العروض صحيحة والضرب مرفّل', 'ʿarūḍ intacte, ḍarb murafful',
          [H.mtf(), P('متفاعلن', 's:l', 'idmar')], [H.mtf(), P('متفاعلن', 'tarf:l', 'tarfI:h')]),
        form('kamil-7', 'مجزوء', 'العروض صحيحة والضرب مذيّل', 'ʿarūḍ intacte, ḍarb mudhayyal',
          [H.mtf(), P('متفاعلن', 's:l', 'idmar')], [H.mtf(), P('متفاعلن', 'tadh:l', 'tadhI:h')]),
        form('kamil-8', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mtf(), P('متفاعلن', 's:l', 'idmar')], [H.mtf(), P('متفاعلن', 's:l', 'idmar')]),
        form('kamil-9', 'مجزوء', 'العروض صحيحة والضرب مقطوع', 'ʿarūḍ intacte, ḍarb tronqué',
          [H.mtf(), P('متفاعلن', 's:l', 'idmar')], [H.mtf(), P('متفاعلن', 'qat3:l', 'qat3I:h')])
      ] },
    { id: 'hazaj', ar: 'الهزج', fr: 'Le Trille', tr: 'al-Hazaj', circle: 'دائرة المجتلب', usage: 'مجزوء وجوباً', key: ['عَلَى الْأَهْزَاجِ تَسْهِيلُ', 'مَفَاعِيلُنْ مَفَاعِيلُ'],
      base: ['مفاعيلن', 'مفاعيلن', 'مفاعيلن'],
      forms: [
        form('hazaj-1', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.hzStart(), P('مفاعيلن', 's:l', 'kaff:g', 'qabd:w')], [H.hzStart(), P('مفاعيلن', 's:l')]),
        form('hazaj-2', 'مجزوء', 'العروض صحيحة والضرب محذوف', 'ʿarūḍ intacte, ḍarb apocopé',
          [H.hzStart(), P('مفاعيلن', 's:l', 'kaff:g', 'qabd:w')], [H.hzStart(), P('مفاعيلن', 'hadhf:l')])
      ] },
    { id: 'rajaz', ar: 'الرجز', fr: 'Le Tremblant', tr: 'al-Rajaz', circle: 'دائرة المجتلب', usage: 'تام ومجزوء ومشطور ومنهوك', key: ['فِي أَبْحُرِ الْأَرْجَازِ بَحْرٌ يَسْهُلُ', 'مُسْتَفْعِلُنْ مُسْتَفْعِلُنْ مُسْتَفْعِلُ'],
      base: ['مستفعلن', 'مستفعلن', 'مستفعلن'],
      forms: [
        form('rajaz-1', 'تام', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mst(), H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl')], [H.mst(), H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl')]),
        form('rajaz-2', 'تام', 'العروض صحيحة والضرب مقطوع', 'ʿarūḍ intacte, ḍarb tronqué',
          [H.mst(), H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl')], [H.mst(), H.mst(), P('مستفعلن', 'qat3:l', 'qat3K:h')]),
        form('rajaz-3', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl')], [H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl')]),
        form('rajaz-4', 'مشطور', 'الرجز المشطور (ثلاث تفعيلات في شطر واحد)', 'rajaz mashṭūr (un seul hémistiche de trois pieds)',
          [H.mst(), H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl', 'qat3', 'qat3K')], null),
        form('rajaz-5', 'منهوك', 'الرجز المنهوك (تفعيلتان في شطر واحد)', 'rajaz manhūk (un seul hémistiche de deux pieds)',
          [H.mst(), P('مستفعلن', 's:l', 'khabn', 'tayy', 'khabl', 'qat3', 'qat3K')], null)
      ] },
    { id: 'ramal', ar: 'الرمل', fr: "L'Allure trottinante", tr: 'al-Ramal', circle: 'دائرة المجتلب', usage: 'تام ومجزوء', key: ['رَمَلُ الْأَبْحُرِ تَرْوِيهِ الثِّقَاتُ', 'فَاعِلَاتُنْ فَاعِلَاتُنْ فَاعِلَاتُ'],
      base: ['فاعلاتن', 'فاعلاتن', 'فاعلاتن'],
      forms: [
        form('ramal-1', 'تام', 'العروض محذوفة والضرب صحيح', 'ʿarūḍ apocopée, ḍarb intact',
          [H.flt(), H.flt(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')], [H.flt(), H.flt(), P('فاعلاتن', 's:l', 'khabn')]),
        form('ramal-2', 'تام', 'العروض محذوفة والضرب مقصور', 'ʿarūḍ apocopée, ḍarb raccourci',
          [H.flt(), H.flt(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')], [H.flt(), H.flt(), P('فاعلاتن', 'qasr:l', 'qasrK:h')]),
        form('ramal-3', 'تام', 'العروض محذوفة والضرب محذوف', 'ʿarūḍ et ḍarb apocopés',
          [H.flt(), H.flt(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')], [H.flt(), H.flt(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')]),
        form('ramal-4', 'مجزوء', 'العروض صحيحة والضرب مسبّغ', 'ʿarūḍ intacte, ḍarb musabbagh',
          [H.flt(), P('فاعلاتن', 's:l', 'khabn')], [H.flt(), P('فاعلاتن', 'tasb:l', 'tasbK:h')]),
        form('ramal-5', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.flt(), P('فاعلاتن', 's:l', 'khabn')], [H.flt(), P('فاعلاتن', 's:l', 'khabn')]),
        form('ramal-6', 'مجزوء', 'العروض صحيحة والضرب محذوف', 'ʿarūḍ intacte, ḍarb apocopé',
          [H.flt(), P('فاعلاتن', 's:l', 'khabn')], [H.flt(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')])
      ] },
    { id: 'sari', ar: 'السريع', fr: 'Le Rapide', tr: 'al-Sarīʿ', circle: 'دائرة المشتبه', usage: 'تام ومشطور', key: ['بَحْرٌ سَرِيعٌ مَا لَهُ سَاحِلُ', 'مُسْتَفْعِلُنْ مُسْتَفْعِلُنْ فَاعِلُ'],
      base: ['مستفعلن', 'مستفعلن', 'مفعولات'],
      forms: [
        form('sari-1', 'تام', 'العروض مطوية مكشوفة والضرب مطوي موقوف', 'ʿarūḍ maṭwiyya makshūfa, ḍarb maṭwī mawqūf',
          [H.mst(), H.mst(), P('مفعولات', 'tk:l')], [H.mst(), H.mst(), P('مفعولات', 'tw:l')]),
        form('sari-2', 'تام', 'العروض مطوية مكشوفة والضرب مثلها', 'ʿarūḍ et ḍarb maṭwī makshūf (فاعلن)',
          [H.mst(), H.mst(), P('مفعولات', 'tk:l')], [H.mst(), H.mst(), P('مفعولات', 'tk:l')]),
        form('sari-3', 'تام', 'العروض مطوية مكشوفة والضرب أصلم', 'ʿarūḍ maṭwiyya makshūfa, ḍarb aṣlam',
          [H.mst(), H.mst(), P('مفعولات', 'tk:l')], [H.mst(), H.mst(), P('مفعولات', 'salm:l')]),
        form('sari-4', 'تام', 'العروض مخبولة مكشوفة والضرب مثلها', 'ʿarūḍ et ḍarb makhbūl makshūf (فعِلن)',
          [H.mst(), H.mst(), P('مفعولات', 'kk:l')], [H.mst(), H.mst(), P('مفعولات', 'kk:l')]),
        form('sari-5', 'مشطور', 'المشطور الموقوف', 'mashṭūr mawqūf',
          [H.mst(), H.mst(), P('مفعولات', 'waqf:l')], null),
        form('sari-6', 'مشطور', 'المشطور المكشوف', 'mashṭūr makshūf',
          [H.mst(), H.mst(), P('مفعولات', 'kashf:l')], null)
      ] },
    { id: 'munsarih', ar: 'المنسرح', fr: 'Le Coulant', tr: 'al-Munsariḥ', circle: 'دائرة المشتبه', usage: 'تام ومنهوك', key: ['مُنْسَرِحٌ فِيهِ يُضْرَبُ الْمَثَلُ', 'مُسْتَفْعِلُنْ مَفْعُولَاتُ مُفْتَعِلُ'],
      base: ['مستفعلن', 'مفعولات', 'مستفعلن'],
      forms: [
        form('munsarih-1', 'تام', 'العروض مطوية والضرب مطوي', 'ʿarūḍ et ḍarb maṭwī (مفتعلن)',
          [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 's:g', 'tayy', 'khabn:g'), P('مستفعلن', 'tayy:l', 'khabn:g')],
          [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 's:g', 'tayy', 'khabn:g'), P('مستفعلن', 'tayy:l', 'khabn:g')]),
        form('munsarih-2', 'تام', 'العروض مطوية والضرب مقطوع', 'ʿarūḍ maṭwiyya, ḍarb maqṭūʿ',
          [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 's:g', 'tayy', 'khabn:g'), P('مستفعلن', 'tayy:l', 'khabn:g')],
          [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 's:g', 'tayy', 'khabn:g'), P('مستفعلن', 'qat3:l')]),
        form('munsarih-3', 'منهوك', 'المنهوك الموقوف', 'manhūk mawqūf', [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 'waqf:l')], null),
        form('munsarih-4', 'منهوك', 'المنهوك المكشوف', 'manhūk makshūf', [P('مستفعلن', 's', 'khabn', 'tayy:g'), P('مفعولات', 'kashf:l')], null)
      ] },
    { id: 'khafif', ar: 'الخفيف', fr: 'Le Léger', tr: 'al-Khafīf', circle: 'دائرة المشتبه', usage: 'تام ومجزوء', key: ['يَا خَفِيفًا خَفَّتْ بِهِ الْحَرَكَاتُ', 'فَاعِلَاتُنْ مُسْتَفْعِلُنْ فَاعِلَاتُ'],
      base: ['فاعلاتن', 'مستفع لن', 'فاعلاتن'],
      forms: [
        form('khafif-1', 'تام', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.flt(), H.mstL(), P('فاعلاتن', 's:l', 'khabn', 'tash')], [H.flt(), H.mstL(), P('فاعلاتن', 's:l', 'khabn', 'tash')]),
        form('khafif-2', 'تام', 'العروض صحيحة والضرب محذوف', 'ʿarūḍ intacte, ḍarb apocopé',
          [H.flt(), H.mstL(), P('فاعلاتن', 's:l', 'khabn', 'tash')], [H.flt(), H.mstL(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')]),
        form('khafif-3', 'تام', 'العروض محذوفة والضرب محذوف', 'ʿarūḍ et ḍarb apocopés',
          [H.flt(), H.mstL(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')], [H.flt(), H.mstL(), P('فاعلاتن', 'hadhf:l', 'hadhfK:h')]),
        form('khafif-4', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.flt(), P('مستفع لن', 's:l', 'khabn')], [H.flt(), P('مستفع لن', 's:l', 'khabn')]),
        form('khafif-5', 'مجزوء', 'العروض صحيحة والضرب مخبون مقصور', 'ʿarūḍ intacte, ḍarb makhbūn maqṣūr (فعولن)',
          [H.flt(), P('مستفع لن', 's:l', 'khabn')], [H.flt(), P('مستفع لن', 'qasrK:l')])
      ] },
    { id: 'mudari', ar: 'المضارع', fr: 'Le Ressemblant', tr: 'al-Muḍāriʿ', circle: 'دائرة المشتبه', usage: 'مجزوء وجوباً', key: ['تُعَدُّ الْمُضَارِعَاتُ', 'مَفَاعِيلُ فَاعِلَاتُنْ'],
      base: ['مفاعيلن', 'فاع لاتن', 'مفاعيلن'],
      forms: [
        form('mudari-1', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [P('مفاعيلن', 'kaff:s', 'qabd:h', 'kharb', 'shatr'), P('فاعلاتن', 's:l')], [P('مفاعيلن', 'kaff:s', 'qabd:h', 'kharb', 'shatr'), P('فاعلاتن', 's:l')],
          { note: 'المراقبة بين ياء مفاعيلن ونونها: لا تسلمان معاً ولا تسقطان معاً' })
      ] },
    { id: 'muqtadab', ar: 'المقتضب', fr: "L'Abrégé", tr: 'al-Muqtaḍab', circle: 'دائرة المشتبه', usage: 'مجزوء وجوباً', key: ['اقْتَضِبْ كَمَا سَأَلُوا', 'مَفْعُولَاتُ مُفْتَعِلُ'],
      base: ['مفعولات', 'مستفعلن', 'مستفعلن'],
      forms: [
        form('muqtadab-1', 'مجزوء', 'العروض مطوية والضرب مطوي', 'ʿarūḍ et ḍarb maṭwī (مفتعلن)',
          [P('مفعولات', 'tayy:s', 'khabn:h'), P('مستفعلن', 'tayy:l')], [P('مفعولات', 'tayy:s', 'khabn:h'), P('مستفعلن', 'tayy:l')],
          { note: 'المراقبة بين فاء مفعولات وواوها: لا تسلمان معاً ولا تسقطان معاً' })
      ] },
    { id: 'mujtath', ar: 'المجتث', fr: "L'Amputé", tr: 'al-Mujtathth', circle: 'دائرة المشتبه', usage: 'مجزوء وجوباً', key: ['إِنْ جُثَّتِ الْحَرَكَاتُ', 'مُسْتَفْعِلُنْ فَاعِلَاتُنْ'],
      base: ['مستفع لن', 'فاعلاتن', 'فاعلاتن'],
      forms: [
        form('mujtath-1', 'مجزوء', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.mstL(), P('فاعلاتن', 's:l', 'khabn', 'tash')], [H.mstL(), P('فاعلاتن', 's:l', 'khabn', 'tash')])
      ] },
    { id: 'mutaqarib', ar: 'المتقارب', fr: 'Le Rapproché', tr: 'al-Mutaqārib', circle: 'دائرة المتفق', usage: 'تام ومجزوء', key: ['عَنِ الْمُتَقَارِبِ قَالَ الْخَلِيلُ', 'فَعُولُنْ فَعُولُنْ فَعُولُنْ فَعُولُ'],
      base: ['فعولن', 'فعولن', 'فعولن', 'فعولن'],
      forms: [
        form('mutaqarib-1', 'تام', 'العروض صحيحة والضرب صحيح', 'ʿarūḍ et ḍarb intacts',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 's:l', 'qabd')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 's:l')]),
        form('mutaqarib-2', 'تام', 'العروض صحيحة والضرب مقصور', 'ʿarūḍ intacte, ḍarb raccourci',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 's:l', 'qabd')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 'qasr:l')]),
        form('mutaqarib-3', 'تام', 'العروض صحيحة والضرب محذوف', 'ʿarūḍ intacte, ḍarb apocopé',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 's:l', 'qabd')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 'hadhf:l')]),
        form('mutaqarib-4', 'تام', 'العروض صحيحة والضرب أبتر', 'ʿarūḍ intacte, ḍarb amputé',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 's:l', 'qabd')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 'batr:l')]),
        form('mutaqarib-5', 'تام', 'العروض محذوفة والضرب محذوف', 'ʿarūḍ et ḍarb apocopés',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 'hadhf:l')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 'hadhf:l')]),
        form('mutaqarib-6', 'تام', 'العروض محذوفة والضرب أبتر', 'ʿarūḍ apocopée, ḍarb amputé',
          [H.faStart(), H.fa(), H.fa(), P('فعولن', 'hadhf:l')], [H.faStart(), H.fa(), H.fa(), P('فعولن', 'batr:l')]),
        form('mutaqarib-7', 'مجزوء', 'العروض محذوفة والضرب محذوف', 'ʿarūḍ et ḍarb apocopés',
          [H.faStart(), H.fa(), P('فعولن', 'hadhf:l')], [H.faStart(), H.fa(), P('فعولن', 'hadhf:l')]),
        form('mutaqarib-8', 'مجزوء', 'العروض محذوفة والضرب أبتر', 'ʿarūḍ apocopée, ḍarb amputé',
          [H.faStart(), H.fa(), P('فعولن', 'hadhf:l')], [H.faStart(), H.fa(), P('فعولن', 'batr:l')])
      ] },
    { id: 'mutadarak', ar: 'المتدارك', fr: 'Le Rattrapé', tr: 'al-Mutadārak', circle: 'دائرة المتفق', usage: 'تام ومجزوء', extra: true,
      key: ['حَرَكَاتُ الْمُحْدَثِ تَنْتَقِلُ', 'فَعِلُنْ فَعِلُنْ فَعِلُنْ فَعِلُ'],
      base: ['فاعلن', 'فاعلن', 'فاعلن', 'فاعلن'],
      forms: [
        form('mutadarak-1', 'تام', 'التام: العروض والضرب صحيحان أو مخبونان أو مشعّثان', 'complet : ʿarūḍ et ḍarb intacts, allégés ou tashʿīth',
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's:l', 'khabn', 'tash')],
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's:l', 'khabn', 'tash')]),
        form('mutadarak-2', 'مجزوء', 'المجزوء: العروض صحيحة والضرب صحيح', 'majzūʾ : ʿarūḍ et ḍarb intacts',
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's:l', 'khabn', 'tash')],
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's:l', 'khabn', 'tash')]),
        form('mutadarak-3', 'مجزوء', 'المجزوء: الضرب مذيّل أو مرفّل', 'majzūʾ : ḍarb mudhayyal ou murafful',
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's:l', 'khabn', 'tash')],
          [P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 's', 'khabn', 'tash'), P('فاعلن', 'tadh:l', 'tadhK:h', 'tarf:l', 'tarfK:h')])
      ] }
  ];
  const METER_BY_ID = Object.fromEntries(METERS.map(m => [m.id, m]));

  // التصريع : la dernière position du صدر peut prendre la forme du ضرب
  METERS.forEach(m => m.forms.forEach(f => {
    if (!f.ajuz) return;
    const sl = f.sadr[f.sadr.length - 1], dl = f.ajuz[f.ajuz.length - 1];
    const have = new Set(sl.map(v => v.p));
    dl.forEach(v => { if (!have.has(v.p)) { sl.push(Object.assign({}, v, { q: 't', tasri: true })); have.add(v.p); } });
  }));

  // المعاقبة (avertissement) : ساكن السبب في آخر تفعيلة وساكن السبب في أول التالية لا يسقطان معاً
  const MUAQABA = new Set(['madid', 'ramal', 'khafif', 'mujtath']);

  /* ----------------------------------------------------------------------
     6. Correspondance motif ↔ formes
     ---------------------------------------------------------------------- */
  function matchShatr(seq, positions, meterId) {
    const results = [];
    const n = seq.length;
    const minRest = positions.map((_, i) => positions.slice(i).reduce((s, p) => s + Math.min(...p.map(v => v.p.length)), 0));
    const maxRest = positions.map((_, i) => positions.slice(i).reduce((s, p) => s + Math.max(...p.map(v => v.p.length)), 0));
    (function rec(pi, si, acc, cost) {
      if (pi === positions.length) { if (si === n) results.push({ feet: acc.slice(), cost }); return; }
      if (n - si < minRest[pi] || n - si > maxRest[pi]) return;
      for (const v of positions[pi]) {
        const p = v.p; if (si + p.length > n) continue;
        let ok = true, wild = 0;
        for (let k = 0; k < p.length; k++) { const c = seq[si + k]; if (c === '?') { wild++; continue; } if (c !== p[k]) { ok = false; break; } }
        if (!ok) continue;
        acc.push({ v, start: si, end: si + p.length });
        rec(pi + 1, si + p.length, acc, cost + QCOST[v.q] + wild * 0.02);
        acc.pop();
      }
    })(0, 0, [], 0);
    if (MUAQABA.has(meterId)) results.forEach(r => {
      for (let i = 0; i + 1 < r.feet.length; i++) {
        const a = r.feet[i].v, b = r.feet[i + 1].v;
        if (['kaff', 'shakl'].includes(a.key) && ['khabn', 'shakl', 'hadhfK', 'qasrK'].includes(b.key)) { r.cost += 1.2; r.muaqaba = true; }
      }
    });
    results.sort((a, b) => a.cost - b.cost);
    return results;
  }

  const symbols = t => (t === '1' ? '/' : t === '0' ? '0' : '?');

  function describeParse(parse, combo) {
    return parse.feet.map(f => {
      const units = combo.units.slice(f.start, f.end);
      const pat = units.map(u => u.t).join('');
      return { name: f.v.n, eq: f.v.eq, base: f.v.base, zihaf: f.v.z, quality: f.v.q, qualityLabel: QLABEL[f.v.q], tasri: !!f.v.tasri, pattern: f.v.p, units, assumed: units.filter(u => u._was === '?').length };
    });
  }

  function resolveWild(combo, parse) {
    const units = combo.units.map(u => Object.assign({}, u));
    const assumptions = [];
    parse.feet.forEach(f => {
      for (let k = f.start; k < f.end; k++) {
        if (units[k].t === '?') {
          units[k]._was = '?';
          units[k].t = f.v.p[k - f.start];
          assumptions.push({ wi: units[k].wi, ch: units[k].ch, t: units[k].t });
        }
      }
    });
    return { units, assumptions };
  }

  /* ----------------------------------------------------------------------
     7. Distance d'édition (localisation des erreurs)
     ---------------------------------------------------------------------- */
  const TEMPLATE_CACHE = new Map();
  function enumerate(positions, limit) {
    let acc = [{ p: '', feet: [], cost: 0 }];
    for (const pos of positions) {
      const nx = [];
      for (const a of acc) for (const v of pos) nx.push({ p: a.p + v.p, feet: a.feet.concat([{ v, start: a.p.length, end: a.p.length + v.p.length }]), cost: a.cost + QCOST[v.q] });
      acc = nx;
      if (acc.length > (limit || 6000)) { acc.sort((x, y) => x.cost - y.cost); acc = acc.slice(0, limit || 6000); }
    }
    const best = new Map();
    for (const t of acc) if (!best.has(t.p) || best.get(t.p).cost > t.cost) best.set(t.p, t);
    return [...best.values()];
  }
  function templates(meterId, formId, side) {
    const k = meterId + '|' + formId + '|' + side;
    if (TEMPLATE_CACHE.has(k)) return TEMPLATE_CACHE.get(k);
    const f = METER_BY_ID[meterId].forms.find(x => x.id === formId);
    const t = enumerate(side === 'ajuz' ? f.ajuz : f.sadr);
    TEMPLATE_CACHE.set(k, t);
    return t;
  }
  function editDistance(seq, pat, cap) {
    const n = seq.length, m = pat.length;
    if (Math.abs(n - m) > cap) return cap + 1;
    let prev = new Array(m + 1), cur = new Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i; let rowMin = cur[0];
      const s = seq[i - 1];
      for (let j = 1; j <= m; j++) {
        const sub = prev[j - 1] + ((s === '?' || s === pat[j - 1]) ? 0 : 1);
        const v = Math.min(sub, prev[j] + 1, cur[j - 1] + 1);
        cur[j] = v; if (v < rowMin) rowMin = v;
      }
      if (rowMin > cap) return cap + 1;
      [prev, cur] = [cur, prev];
    }
    return prev[m];
  }
  /* Alignement à pénalité d'ouverture (Gotoh) : regroupe les erreurs contiguës,
     pour désigner le mot fautif plutôt que d'éparpiller les écarts. */
  function alignOps(seq, pat) {
    const n = seq.length, m = pat.length, OPEN = 0.6, INF = 1e9;
    const mk = () => Array.from({ length: n + 1 }, () => new Array(m + 1).fill(INF));
    const M = mk(), X = mk(), Y = mk();
    M[0][0] = 0;
    for (let i = 1; i <= n; i++) X[i][0] = i + OPEN;
    for (let j = 1; j <= m; j++) Y[0][j] = j + OPEN;
    const sc = (i, j) => (seq[i - 1] === '?' || seq[i - 1] === pat[j - 1]) ? 0 : 1;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      if (i > 0 && j > 0) M[i][j] = Math.min(M[i - 1][j - 1], X[i - 1][j - 1], Y[i - 1][j - 1]) + sc(i, j);
      if (i > 0) X[i][j] = Math.min(M[i - 1][j] + 1 + OPEN, X[i - 1][j] + 1, Y[i - 1][j] + 1 + OPEN);
      if (j > 0) Y[i][j] = Math.min(M[i][j - 1] + 1 + OPEN, Y[i][j - 1] + 1, X[i][j - 1] + 1 + OPEN);
    }
    let i = n, j = m;
    let st = [['M', M[n][m]], ['X', X[n][m]], ['Y', Y[n][m]]].sort((a, b) => a[1] - b[1])[0][0];
    const ops = []; const map = new Array(n).fill(-1);
    const eq = (a, b) => Math.abs(a - b) < 1e-9;
    while (i > 0 || j > 0) {
      if (st === 'M') {
        const c = sc(i, j), v = M[i][j] - c;
        if (c) ops.push({ type: 'sub', si: i - 1, pj: j - 1, got: seq[i - 1], want: pat[j - 1] });
        map[i - 1] = j - 1;
        st = eq(M[i - 1][j - 1], v) ? 'M' : eq(X[i - 1][j - 1], v) ? 'X' : 'Y';
        i--; j--;
      } else if (st === 'X') {
        ops.push({ type: 'del', si: i - 1, got: seq[i - 1] });
        const v = X[i][j];
        st = eq(X[i - 1][j] + 1, v) ? 'X' : eq(M[i - 1][j] + 1 + OPEN, v) ? 'M' : 'Y';
        i--;
      } else {
        ops.push({ type: 'ins', si: i, pj: j - 1, want: pat[j - 1] });
        const v = Y[i][j];
        st = eq(Y[i][j - 1] + 1, v) ? 'Y' : eq(M[i][j - 1] + 1 + OPEN, v) ? 'M' : 'X';
        j--;
      }
      if (i === 0 && j === 0) break;
      if (i === 0 && st !== 'Y') st = 'Y';
      if (j === 0 && st !== 'X') st = 'X';
    }
    ops.reverse();
    return { ops, map, dist: ops.length };
  }

  /* ----------------------------------------------------------------------
     8. Analyse d'un vers
     ---------------------------------------------------------------------- */
  function splitVerse(text) {
    const t = normalize(text).replace(/\r/g, '').trim();
    const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
    const SEP = /\s*(?:\*+|٭+|⁂|…+|\.{3,}|\|+|\t+|\s{3,}|\s[-–—_]{1,}\s|\s\/\/?\s|\s،،\s)\s*/;
    if (lines.length === 1) {
      const m = lines[0].match(SEP);
      if (m) {
        const i = m.index;
        return { sadr: lines[0].slice(0, i).trim(), ajuz: lines[0].slice(i + m[0].length).trim(), sep: true };
      }
      return { single: lines[0], sep: false };
    }
    if (lines.length >= 2) {
      const m = lines[0].match(SEP);
      if (m) return { sadr: lines[0].slice(0, m.index).trim(), ajuz: lines[0].slice(m.index + m[0].length).trim(), sep: true };
      return { sadr: lines[0], ajuz: lines.slice(1).join(' '), sep: true };
    }
    return { single: '', sep: false };
  }

  function detectTadwir(sadr, ajuz) {
    const s = normalize(sadr).trim(), a = normalize(ajuz).trim();
    const sEnd = /\u0640\s*$/.test(s) || /(^|\s)(ال|الْ|ٱلْ|ٱل)\s*$/.test(s);
    const aStart = /^\s*\u0640/.test(a);
    return sEnd || aStart;
  }

  function prepareVerse(sadrText, ajuzText) {
    if (detectTadwir(sadrText, ajuzText)) {
      const st = tokenize(sadrText), at = tokenize(ajuzText);
      const joinedRaw = st[st.length - 1] + at[0];
      const sParsed = parseWord(st[st.length - 1]);
      const splitAt = sParsed.length; // lettres du صدر dans le mot coupé
      const all = st.slice(0, -1).concat([joinedRaw], at.slice(1));
      const words = all.map((t, i) => Object.assign(wordReadings(t, i, { first: i === 0, last: i === all.length - 1 }), { wi: i }));
      return { tadwir: true, words, tokens: all, splitWord: st.length - 1, splitLetter: splitAt, sadrTokens: st, ajuzTokens: at };
    }
    return { tadwir: false, sadr: prepareHemistich(sadrText, {}), ajuz: prepareHemistich(ajuzText, {}) };
  }

  function combosFor(prep) {
    if (!prep.tadwir) return { sadr: hemistichCombos(prep.sadr.words, {}), ajuz: hemistichCombos(prep.ajuz.words, {}) };
    const full = hemistichCombos(prep.words, {});
    const sadr = [], ajuz = [];
    full.forEach(c => {
      let cut = c.units.findIndex(u => u.wi > prep.splitWord || (u.wi === prep.splitWord && u.li >= prep.splitLetter));
      if (cut < 0) cut = c.units.length;
      const su = c.units.slice(0, cut), au = c.units.slice(cut);
      sadr.push({ units: su, notes: c.notes, cost: c.cost, key: su.map(u => u.t).join('') });
      ajuz.push({ units: au, notes: c.notes, cost: c.cost, key: au.map(u => u.t).join('') });
    });
    const dedupe = arr => { const m = new Map(); arr.forEach(x => { if (!m.has(x.key) || m.get(x.key).cost > x.cost) m.set(x.key, x); }); return [...m.values()].sort((a, b) => a.cost - b.cost); };
    return { sadr: dedupe(sadr), ajuz: dedupe(ajuz) };
  }

  function bestOn(combos, positions, meterId) {
    let best = null;
    for (const c of combos) {
      const seq = c.units.map(u => u.t);
      const parses = matchShatr(seq, positions, meterId);
      if (parses.length) {
        const p = parses[0];
        const tot = p.cost + c.cost;
        if (!best || tot < best.cost) best = { combo: c, parse: p, cost: tot };
      }
    }
    return best;
  }

  function exactCandidates(combos, meterFilter) {
    const cands = [];
    for (const m of METERS) {
      if (meterFilter && m.id !== meterFilter) continue;
      for (const f of m.forms) {
        if (!f.ajuz) continue;
        const s = bestOn(combos.sadr, f.sadr, m.id);
        if (!s) continue;
        const a = bestOn(combos.ajuz, f.ajuz, m.id);
        if (!a) continue;
        cands.push({ meter: m, form: f, sadr: s, ajuz: a, cost: s.cost + a.cost });
      }
    }
    cands.sort((x, y) => x.cost - y.cost);
    return cands;
  }

  function singleCandidates(combos, meterFilter) {
    const cands = [];
    for (const m of METERS) {
      if (meterFilter && m.id !== meterFilter) continue;
      for (const f of m.forms) {
        const sides = f.ajuz ? [['sadr', f.sadr], ['ajuz', f.ajuz]] : [['single', f.sadr]];
        for (const [side, pos] of sides) {
          const b = bestOn(combos, pos, m.id);
          if (b) cands.push({ meter: m, form: f, side, part: b, cost: b.cost + (side === 'single' ? 0 : 0.05) });
        }
      }
    }
    cands.sort((x, y) => x.cost - y.cost);
    return cands;
  }

  function nearest(combos, meterFilter, sides) {
    // sides: ['sadr','ajuz'] → combos = {sadr, ajuz} ; ['single'] → combos = array
    const res = [];
    const useCombos = (arr) => arr.slice(0, 6);
    for (const m of METERS) {
      if (meterFilter && m.id !== meterFilter) continue;
      for (const f of m.forms) {
        if (sides.length === 2 && !f.ajuz) continue;
        if (sides[0] === 'single' && f.ajuz) {
          // un شطر seul : comparer au صدر et au عجز
          for (const side of ['sadr', 'ajuz']) {
            const r = nearestSide(useCombos(combos), m.id, f.id, side);
            if (r) res.push({ meter: m, form: f, parts: { [side]: r }, dist: r.dist, cost: r.cost, side });
          }
          continue;
        }
        if (sides[0] === 'single' && !f.ajuz) {
          const r = nearestSide(useCombos(combos), m.id, f.id, 'sadr');
          if (r) res.push({ meter: m, form: f, parts: { single: r }, dist: r.dist, cost: r.cost, side: 'single' });
          continue;
        }
        const rs = nearestSide(useCombos(combos.sadr), m.id, f.id, 'sadr');
        const ra = nearestSide(useCombos(combos.ajuz), m.id, f.id, 'ajuz');
        if (rs && ra) res.push({ meter: m, form: f, parts: { sadr: rs, ajuz: ra }, dist: rs.dist + ra.dist, cost: rs.cost + ra.cost });
      }
    }
    res.sort((x, y) => x.dist - y.dist || x.cost - y.cost);
    return res;
  }
  function nearestSide(combos, meterId, formId, side) {
    const tps = templates(meterId, formId, side);
    let best = null;
    for (const c of combos) {
      const seq = c.units.map(u => u.t);
      for (const t of tps) {
        const cap = best ? best.dist : 6;
        const d = editDistance(seq, t.p, cap);
        if (d > 6) continue;
        const cost = t.cost + c.cost;
        if (!best || d < best.dist || (d === best.dist && cost < best.cost)) best = { dist: d, cost, template: t, combo: c };
      }
    }
    if (best) best.align = alignOps(best.combo.units.map(u => u.t), best.template.p);
    return best;
  }

  /* Messages d'erreur pédagogiques */
  const SYM = { '1': { ar: 'متحرّكاً', arN: 'متحرّك', fr: 'mue (mutaḥarrik)' }, '0': { ar: 'ساكناً', arN: 'ساكن', fr: 'quiescente (sākin)' } };
  function footAtTemplate(template, pj) {
    if (pj == null || pj < 0) return null;
    return template.feet.find(f => pj >= f.start && pj < f.end) || template.feet[template.feet.length - 1];
  }
  function explainOps(part, tokens, sideLabel) {
    const { align, template, combo } = part;
    const units = combo.units;
    const errs = [];
    for (const op of align.ops) {
      const u = op.si != null ? (units[op.si] || units[units.length - 1]) : null;
      const word = u ? tokens[u.wi] : '';
      let pj = op.pj;
      if (pj == null && op.si != null) { for (let d = 1; d < units.length && pj == null; d++) { if (align.map[op.si - d] >= 0) pj = align.map[op.si - d]; else if (align.map[op.si + d] >= 0) pj = align.map[op.si + d]; } }
      const foot = footAtTemplate(template, pj);
      const fname = foot ? foot.v.n : '';
      let ar, fr;
      if (op.type === 'sub') {
        ar = `في كلمة «${word}»: الحرف «${u.ch}» ${op.got === '1' ? 'متحرّك' : 'ساكن'}، والوزن يقتضي هنا حرفاً ${SYM[op.want].ar}${fname ? ` (تفعيلة «${fname}»)` : ''}.`;
        fr = `Mot « ${word} » : la lettre « ${u.ch} » est ${op.got === '1' ? 'mue' : 'quiescente'} alors que le mètre exige ici une lettre ${SYM[op.want].fr}${fname ? ` (pied « ${fname} »)` : ''}.`;
      } else if (op.type === 'del') {
        ar = `في كلمة «${word}»: الحرف «${u.ch}» زائد عن الوزن (حرف ${op.got === '1' ? 'متحرّك' : 'ساكن'} لا مقابل له${fname ? ` في «${fname}»` : ''}).`;
        fr = `Mot « ${word} » : la lettre « ${u.ch} » est en trop (lettre ${op.got === '1' ? 'mue' : 'quiescente'} sans correspondance${fname ? ` dans « ${fname} »` : ''}).`;
      } else {
        const near = units[Math.max(0, Math.min(units.length - 1, op.si - 1))];
        const nw = near ? tokens[near.wi] : '';
        ar = `بعد «${near ? near.ch : ''}» في كلمة «${nw}»: ينقص الوزنَ حرفٌ ${SYM[op.want].arN}${fname ? ` (تفعيلة «${fname}»)` : ''}.`;
        fr = `Après « ${near ? near.ch : ''} » dans « ${nw} » : il manque une lettre ${SYM[op.want].fr}${fname ? ` (pied « ${fname} »)` : ''}.`;
      }
      let wi = u ? u.wi : null, w2 = word;
      if (op.type === 'ins') { const near = units[Math.max(0, Math.min(units.length - 1, op.si - 1))]; if (near) { wi = near.wi; w2 = tokens[near.wi]; } }
      errs.push({ side: sideLabel, type: op.type, si: op.si, wi, word: w2, ar, fr, want: op.want, got: op.got });
    }
    return errs;
  }
  function groupErrors(errs) {
    const groups = [];
    for (const e of errs) {
      const g = groups[groups.length - 1];
      if (g && g.wi === e.wi && g.side === e.side) { g.items.push(e); continue; }
      groups.push({ wi: e.wi, side: e.side, word: e.word, items: [e] });
    }
    return groups.map(g => {
      if (g.items.length === 1) return Object.assign({ count: 1 }, g.items[0]);
      const del = g.items.filter(x => x.type === 'del').length, ins = g.items.filter(x => x.type === 'ins').length, sub = g.items.filter(x => x.type === 'sub').length;
      const partsAr = [], partsFr = [];
      if (del) { partsAr.push(`${del} زائدة`); partsFr.push(`${del} en trop`); }
      if (ins) { partsAr.push(`${ins} ناقصة`); partsFr.push(`${ins} manquante(s)`); }
      if (sub) { partsAr.push(`${sub} مخالفة الحركة`); partsFr.push(`${sub} de mauvaise nature`); }
      return { wi: g.wi, side: g.side, word: g.word, count: g.items.length, items: g.items,
        ar: `في كلمة «${g.word}»: ${g.items.length} مواضع تخالف الوزن (${partsAr.join('، ')}).`,
        fr: `Mot « ${g.word} » : ${g.items.length} positions hors du mètre (${partsFr.join(', ')}).` };
    });
  }
  function wordTargets(part, tokens) {
    // pour chaque mot : motif actuel et motif attendu par le gabarit le plus proche
    const { align, template, combo } = part;
    const units = combo.units;
    const byWord = new Map();
    units.forEach((u, i) => { if (!byWord.has(u.wi)) byWord.set(u.wi, []); byWord.get(u.wi).push(i); });
    const res = [];
    for (const [wi, idxs] of byWord) {
      const cur = idxs.map(i => units[i].t).join('');
      const mapped = idxs.map(i => align.map[i]).filter(x => x >= 0);
      let want = '';
      if (mapped.length) {
        const a = Math.min(...mapped), b = Math.max(...mapped);
        // inclure les insertions situées dans la plage du mot
        const ins = align.ops.filter(o => o.type === 'ins' && (o.si > idxs[0] || (o.si === 0 && idxs[0] === 0)) && o.si <= idxs[idxs.length - 1] + 1).map(o => o.pj);
        const lo = Math.min(a, ...ins.filter(x => x >= 0)), hi = Math.max(b, ...ins.filter(x => x >= 0));
        want = template.p.slice(lo, hi + 1);
      }
      res.push({ wi, word: tokens[wi], current: cur, expected: want, ok: cur === want || (cur.includes('?') && cur.length === want.length) });
    }
    return res;
  }
  function suggestionsFor(errs) {
    const out = [];
    const seen = new Set();
    for (const e of errs) {
      const k = e.wi + e.type + e.want;
      if (seen.has(k)) continue; seen.add(k);
      if (e.type === 'sub' && e.want === '0') out.push({ ar: `اجعل موضع «${e.word}» ساكناً: تسكين الحرف إن جاز نحوياً، أو استبدال الكلمة بأخرى توافق الوزن المطلوب.`, fr: `Rendre quiescente la position dans « ${e.word} » : soit par une sukūn si la grammaire l'admet, soit en remplaçant le mot par un mot du schéma attendu.` });
      else if (e.type === 'sub' && e.want === '1') out.push({ ar: `يحتاج موضع «${e.word}» إلى حركة: جرّب كلمة يتحرك فيها هذا الحرف، أو غيّر بناء الكلمة.`, fr: `La position dans « ${e.word} » doit être mue : choisir un mot où cette lettre porte une voyelle, ou changer la forme du mot.` });
      else if (e.type === 'del') out.push({ ar: `احذف حرفاً ${e.got === '1' ? 'متحركاً' : 'ساكناً'} من «${e.word}» أو استبدلها بكلمة أقصر.`, fr: `Supprimer une lettre ${e.got === '1' ? 'mue' : 'quiescente'} dans « ${e.word} » ou choisir un mot plus court.` });
      else out.push({ ar: `زِد حرفاً ${e.want === '1' ? 'متحركاً' : 'ساكناً'} قرب «${e.word}» (حرف مدّ، أو كلمة أطول، أو أداة مناسبة).`, fr: `Ajouter une lettre ${e.want === '1' ? 'mue' : 'quiescente'} près de « ${e.word} » (voyelle longue, mot plus long ou particule adaptée).` });
    }
    return out;
  }

  function partView(combo, parse, tokens) {
    const r = resolveWild(combo, parse);
    const c2 = Object.assign({}, combo, { units: r.units });
    const feet = describeParse(parse, c2);
    return {
      units: r.units, feet, assumptions: r.assumptions.map(a => ({ word: tokens[a.wi], ch: a.ch, t: a.t })),
      pattern: r.units.map(u => u.t).join(''), arudi: arudiText(r.units), symbols: r.units.map(u => symbols(u.t)).join(''),
      notes: (combo.notes || []).map(n => ({ word: tokens[n.wi], note: n.note })), muaqaba: !!parse.muaqaba
    };
  }

  function arudiText(units) {
    let s = '', lastWi = null;
    units.forEach((u, i) => {
      const glue = u.t === '0' && i > 0 && u.wi !== lastWi && (u.k === 'art' || u.k === 'sh0' || u.k === 'c0');
      if (lastWi !== null && u.wi !== lastWi && u.k !== 'sat' && !glue) s += ' ';
      if (glue) { const mk0 = SUKUN; s += (u.ch === 'ة' ? 'ه' : u.ch) + mk0 + ' '; lastWi = u.wi; return; }
      lastWi = u.wi;
      let ch = u.ch === 'ة' ? (u.t === '0' ? 'ه' : 'ت') : u.ch;
      if (u.k === 'wasl') ch = u.mk === 'a' ? 'أ' : 'إ';
      if (u.k === 'dag' || u.k === 'sat' && u.ch === 'ا') ch = 'ا';
      const mk = u.t === '0' ? SUKUN : (u.mk && MARK_OF[u.mk] && u.mk !== '0' ? MARK_OF[u.mk] : '');
      s += ch + mk;
    });
    return s;
  }

  function vocalizationRatio(prep) {
    const ws = prep.tadwir ? prep.words : prep.sadr.words.concat(prep.ajuz.words);
    const letters = ws.reduce((s, w) => s + w.letters, 0), marked = ws.reduce((s, w) => s + w.marked, 0);
    return letters ? marked / letters : 0;
  }

  function diagnosisFrom(dist, exact, hasWeak) {
    if (exact) return { code: 'sahih', ar: 'صحيح الوزن', fr: 'Mètre correct', weak: hasWeak };
    if (dist <= 2) return { code: 'tadil', ar: 'يحتاج إلى تعديل', fr: 'À ajuster (défaut localisé)' };
    return { code: 'maksur', ar: 'مكسور الوزن', fr: 'Mètre brisé' };
  }

  function analyzeVerse(text, opts) {
    opts = opts || {};
    const sp = splitVerse(text);
    if (sp.single !== undefined) {
      if (!sp.single) return { ok: false, error: { ar: 'لم يُدخل نص.', fr: 'Aucun texte saisi.' } };
      return analyzeUnsplit(sp.single, opts);
    }
    return analyzeSplit(sp.sadr, sp.ajuz, opts);
  }

  function analyzeSplit(sadrText, ajuzText, opts) {
    const t0 = Date.now();
    const prep = prepareVerse(sadrText, ajuzText);
    const combos = combosFor(prep);
    const tokS = prep.tadwir ? prep.tokens : prep.sadr.tokens;
    const tokA = prep.tadwir ? prep.tokens : prep.ajuz.tokens;
    const ratio = vocalizationRatio(prep);
    const meterFilter = opts.meter || null;
    const cands = exactCandidates(combos, meterFilter);
    const result = {
      ok: true, input: { sadr: sadrText, ajuz: ajuzText }, tadwir: prep.tadwir, vocalization: ratio, warnings: [], type: 'bayt',
      targetMeter: meterFilter
    };
    if (ratio < 0.35) result.warnings.push({ ar: 'النص قليل الضبط بالشكل؛ النتائج احتمالية. اضبط أواخر الكلمات والحروف الساكنة والمشددة.', fr: 'Texte peu vocalisé : les résultats sont des hypothèses. Vocalisez les finales, les sukūn et les shadda.' });
    if (cands.length) {
      const best = cands[0];
      const sv = partView(best.sadr.combo, best.sadr.parse, tokS);
      const av = partView(best.ajuz.combo, best.ajuz.parse, tokA);
      const weak = sv.feet.concat(av.feet).some(f => f.quality === 'w' || f.quality === 'r');
      result.meter = meterInfo(best.meter); result.form = formInfo(best.form);
      result.sadr = sv; result.ajuz = av; result.cost = +best.cost.toFixed(2);
      result.diagnosis = diagnosisFrom(0, true, weak);
      result.errors = [];
      if (weak) result.warnings.push({ ar: 'في البيت زحاف قبيح أو نادر؛ الوزن جائز لكنه غير مستحسن.', fr: 'Le vers contient une altération rare ou peu appréciée : le mètre est admis mais peu élégant.' });
      if (sv.muaqaba || av.muaqaba) result.warnings.push({ ar: 'اجتمع زحافان تمنعهما المعاقبة بين تفعيلتين متجاورتين.', fr: 'Deux altérations voisines contreviennent à la muʿāqaba.' });
      const assumptions = sv.assumptions.concat(av.assumptions);
      if (assumptions.length) result.warnings.push({ ar: 'بُني الحكم على قراءة مفترضة لحروف غير مضبوطة (انظر الافتراضات).', fr: 'Le verdict repose sur une lecture supposée de lettres non vocalisées (voir les hypothèses).' });
      // hypothèses concurrentes
      const others = [];
      const seenM = new Set([best.meter.id]);
      for (const c of cands.slice(1)) {
        if (seenM.has(c.meter.id)) continue; seenM.add(c.meter.id);
        if (c.cost - best.cost < 2.5) others.push({ meter: meterInfo(c.meter), form: formInfo(c.form), cost: +c.cost.toFixed(2),
          sadr: partView(c.sadr.combo, c.sadr.parse, tokS).feet.map(f => f.name), ajuz: partView(c.ajuz.combo, c.ajuz.parse, tokA).feet.map(f => f.name) });
      }
      result.alternatives = others;
      if (others.length) result.ambiguous = true;
      result.forms = cands.filter(c => c.meter.id === best.meter.id).slice(0, 4).map(c => formInfo(c.form));
    } else {
      const nr = nearest(combos, meterFilter, ['sadr', 'ajuz']);
      if (!nr.length) { result.diagnosis = diagnosisFrom(99, false); result.errors = []; result.meter = null; }
      else {
        const b = nr[0];
        result.meter = meterInfo(b.meter); result.form = formInfo(b.form);
        result.nearest = { dist: b.dist };
        result.sadr = nearView(b.parts.sadr, tokS); result.ajuz = nearView(b.parts.ajuz, tokA);
        result.errors = explainOps(b.parts.sadr, tokS, 'sadr').concat(explainOps(b.parts.ajuz, tokA, 'ajuz'));
        result.errorGroups = groupErrors(result.errors);
        result.wordTargets = { sadr: wordTargets(b.parts.sadr, tokS), ajuz: wordTargets(b.parts.ajuz, tokA) };
        result.suggestions = suggestionsFor(result.errors);
        result.diagnosis = diagnosisFrom(b.dist, false);
        const seen = new Set([b.meter.id]);
        result.alternatives = nr.slice(1).filter(x => { if (seen.has(x.meter.id)) return false; seen.add(x.meter.id); return true; }).slice(0, 3)
          .map(x => ({ meter: meterInfo(x.meter), form: formInfo(x.form), dist: x.dist }));
      }
    }
    result.qafiya = qafiyaOf(result.ajuz ? result.ajuz.units : null, tokA);
    result.ms = Date.now() - t0;
    return result;
  }

  function nearView(part, tokens) {
    const units = part.combo.units;
    const feet = part.template.feet.map(f => ({ name: f.v.n, eq: f.v.eq, base: f.v.base, zihaf: f.v.z, quality: f.v.q, qualityLabel: QLABEL[f.v.q], pattern: f.v.p }));
    const bad = new Set(part.align.ops.filter(o => o.si != null).map(o => Math.max(0, Math.min(o.type === 'ins' ? o.si - 1 : o.si, units.length - 1))));
    return {
      units: units.map((u, i) => Object.assign({}, u, { bad: bad.has(i) })), feet, expected: part.template.p,
      pattern: units.map(u => u.t).join(''), symbols: units.map(u => symbols(u.t)).join(''), arudi: arudiText(units), dist: part.dist,
      notes: (part.combo.notes || []).map(n => ({ word: tokens[n.wi], note: n.note }))
    };
  }

  function analyzeUnsplit(text, opts) {
    // 1) شطر seul / مشطور / منهوك ; 2) tentative de coupure automatique
    const toks = tokenize(text);
    const hem = prepareHemistich(text, {});
    const hc = hemistichCombos(hem.words, {});
    const single = singleCandidates(hc, opts.meter);
    let bestSplit = null;
    if (toks.length >= 4) {
      for (let k = 2; k <= toks.length - 2; k++) {
        const s = toks.slice(0, k).join(' '), a = toks.slice(k).join(' ');
        const prep = prepareVerse(s, a);
        const cb = combosFor(prep);
        const c = exactCandidates(cb, opts.meter);
        if (c.length && (!bestSplit || c[0].cost < bestSplit.cost)) bestSplit = { cost: c[0].cost, s, a };
      }
    }
    const singleBest = single.find(c => c.side === 'single');
    if (bestSplit && (!singleBest || bestSplit.cost + 0.5 < singleBest.cost)) {
      const r = analyzeSplit(bestSplit.s, bestSplit.a, opts);
      r.autoSplit = true;
      r.warnings.unshift({ ar: 'لم يُفصل الصدر عن العجز؛ فُصل البيت تلقائياً.', fr: 'Hémistiches non séparés : coupure automatique proposée.' });
      return r;
    }
    const result = { ok: true, type: 'shatr', input: { single: text }, vocalization: hem.words.reduce((s, w) => s + w.marked, 0) / Math.max(1, hem.words.reduce((s, w) => s + w.letters, 0)), warnings: [], targetMeter: opts.meter || null };
    if (single.length) {
      const b = single[0];
      const v = partView(b.part.combo, b.part.parse, toks);
      result.meter = meterInfo(b.meter); result.form = formInfo(b.form); result.side = b.side;
      result.single = v; result.diagnosis = diagnosisFrom(0, true, v.feet.some(f => f.quality === 'w' || f.quality === 'r'));
      result.errors = [];
      const seen = new Set([b.meter.id]);
      result.alternatives = single.slice(1).filter(c => { if (seen.has(c.meter.id)) return false; seen.add(c.meter.id); return c.cost - b.cost < 2; })
        .map(c => ({ meter: meterInfo(c.meter), form: formInfo(c.form), side: c.side, cost: +c.cost.toFixed(2) }));
      if (result.alternatives.length) result.ambiguous = true;
      result.warnings.push({ ar: b.side === 'single' ? 'سطر واحد على هيئة ' + b.form.kind + '.' : 'شطر واحد (' + (b.side === 'sadr' ? 'صدر' : 'عجز') + ')؛ أدخل الشطرين مفصولين بـ * لتحليل أدق.', fr: b.side === 'single' ? 'Ligne unique de type ' + b.form.kind + '.' : 'Un seul hémistiche : saisissez les deux, séparés par *, pour une analyse plus sûre.' });
    } else {
      const nr = nearest(hc, opts.meter, ['single']);
      if (nr.length) {
        const b = nr[0], part = b.parts[b.side] || b.parts.single;
        result.meter = meterInfo(b.meter); result.form = formInfo(b.form); result.side = b.side;
        result.single = nearView(part, toks);
        result.errors = explainOps(part, toks, b.side);
        result.errorGroups = groupErrors(result.errors);
        result.wordTargets = { single: wordTargets(part, toks) };
        result.suggestions = suggestionsFor(result.errors);
        result.diagnosis = diagnosisFrom(b.dist, false);
        result.nearest = { dist: b.dist };
      } else { result.diagnosis = diagnosisFrom(99, false); result.errors = []; }
    }
    result.qafiya = qafiyaOf(result.single ? result.single.units : null, toks);
    return result;
  }

  /* ----------------------------------------------------------------------
     9. القافية (repérage du روي)
     ---------------------------------------------------------------------- */
  function qafiyaOf(units, tokens) {
    if (!units || !units.length) return null;
    const u = units.filter(x => x.k !== 'sat');
    let i = u.length - 1;
    while (i > 0 && (u[i].k === 'madd' || u[i].k === 'dag' || u[i].k === 'tn')) i--;
    let rawi = u[i];
    let wasl = null;
    if (rawi && rawi.ch === 'ه' && i > 0 && u[i - 1].t === '1' && u[i - 1].k === 'c') { wasl = 'ه'; rawi = u[i - 1]; }
    const last = units[units.length - 1];
    const mutlaqa = last.k === 'sat' || (wasl != null);
    const word = rawi ? tokens[rawi.wi] : '';
    return { rawi: rawi ? (rawi.ch === 'ة' ? 'ت' : rawi.ch) : '', wasl, type: mutlaqa ? 'مطلقة' : 'مقيدة', typeFr: mutlaqa ? 'libre (finale vocalique)' : 'liée (finale quiescente)', vowel: rawi ? rawi.mk : null, word, key: rawi ? searchKey(rawi.ch) : '' };
  }

  /* ----------------------------------------------------------------------
     10. Poème entier : بحر commun, ضرب constant, روي constant
     ---------------------------------------------------------------------- */
  function analyzePoem(verses, opts) {
    opts = opts || {};
    const per = verses.map(v => analyzeVerse(v, opts));
    const tally = new Map();
    per.forEach((r, i) => {
      const ms = new Set();
      if (r.meter && r.diagnosis && r.diagnosis.code === 'sahih') { ms.add(r.meter.id); (r.alternatives || []).forEach(a => ms.add(a.meter.id)); }
      ms.forEach(id => tally.set(id, (tally.get(id) || 0) + 1));
      void i;
    });
    let poemMeter = null, best = -1;
    for (const [id, n] of tally) if (n > best) { best = n; poemMeter = id; }
    let final = per;
    if (poemMeter && !opts.meter) final = verses.map((v, i) => (per[i].meter && per[i].meter.id === poemMeter) ? per[i] : analyzeVerse(v, { meter: poemMeter }));
    const rawis = final.map(r => r.qafiya && r.qafiya.key).filter(Boolean);
    const rc = new Map(); rawis.forEach(k => rc.set(k, (rc.get(k) || 0) + 1));
    let rawi = null, rn = 0; for (const [k, n] of rc) if (n > rn) { rn = n; rawi = k; }
    const darbs = final.map(r => r.form && r.form.id).filter(Boolean);
    const dc = new Map(); darbs.forEach(k => dc.set(k, (dc.get(k) || 0) + 1));
    let darb = null, dn = 0; for (const [k, n] of dc) if (n > dn) { dn = n; darb = k; }
    return {
      meter: poemMeter ? meterInfo(METER_BY_ID[poemMeter]) : null, verses: final,
      correct: final.filter(r => r.diagnosis && r.diagnosis.code === 'sahih').length,
      rawi, rawiConsistent: rawis.every(k => k === rawi),
      rawiBreaks: final.map((r, i) => (r.qafiya && r.qafiya.key && r.qafiya.key !== rawi) ? i : -1).filter(i => i >= 0),
      darb, darbBreaks: final.map((r, i) => (r.form && r.form.id !== darb && i > 0) ? i : -1).filter(i => i >= 0)
    };
  }

  /* ----------------------------------------------------------------------
     11. Informations pédagogiques
     ---------------------------------------------------------------------- */
  function meterInfo(m) { return { id: m.id, ar: m.ar, fr: m.fr, tr: m.tr, extra: !!m.extra }; }
  function formInfo(f) { return { id: f.id, kind: f.kind, ar: f.ar, fr: f.fr, note: f.note || null }; }
  function formsOf(meterId) {
    const m = METER_BY_ID[meterId];
    return m.forms.map(f => ({
      id: f.id, kind: f.kind, ar: f.ar, fr: f.fr, note: f.note || null,
      sadr: f.sadr.map(pos => pos.map(v => ({ n: v.n, eq: v.eq, p: v.p, z: v.z, q: v.q, tasri: !!v.tasri }))),
      ajuz: f.ajuz ? f.ajuz.map(pos => pos.map(v => ({ n: v.n, eq: v.eq, p: v.p, z: v.z, q: v.q, tasri: !!v.tasri }))) : null
    }));
  }
  function patternOfFeet(names) { return names.map(n => (FEET[n] ? FEET[n].base : (FEET[n.replace(' ', '')] ? FEET[n.replace(' ', '')].base : ''))).join(''); }

  /* Motif d'un mot isolé (exercices) */
  function wordPattern(word) {
    const w = wordReadings(word, 0, { first: true, last: false });
    const r = w.readings[0]; if (!r) return '';
    const u = r.units.slice(); if (r.wasl) u.unshift(U('1', 'ا', 'a', 'wasl', 0, 0));
    return u.map(x => x.t).join('');
  }

  const ZIHAF = {
    'الخبن': { ar: 'حذف الثاني الساكن', fr: 'suppression de la 2e lettre quiescente', kind: 'زحاف مفرد' },
    'الإضمار': { ar: 'تسكين الثاني المتحرك', fr: 'la 2e lettre mue devient quiescente', kind: 'زحاف مفرد' },
    'الوقص': { ar: 'حذف الثاني المتحرك', fr: 'suppression de la 2e lettre mue', kind: 'زحاف مفرد' },
    'الطي': { ar: 'حذف الرابع الساكن', fr: 'suppression de la 4e lettre quiescente', kind: 'زحاف مفرد' },
    'العصب': { ar: 'تسكين الخامس المتحرك', fr: 'la 5e lettre mue devient quiescente', kind: 'زحاف مفرد' },
    'القبض': { ar: 'حذف الخامس الساكن', fr: 'suppression de la 5e lettre quiescente', kind: 'زحاف مفرد' },
    'العقل': { ar: 'حذف الخامس المتحرك', fr: 'suppression de la 5e lettre mue', kind: 'زحاف مفرد' },
    'الكف': { ar: 'حذف السابع الساكن', fr: 'suppression de la 7e lettre quiescente', kind: 'زحاف مفرد' },
    'الخبل': { ar: 'اجتماع الخبن والطي', fr: 'khabn + ṭayy', kind: 'زحاف مزدوج' },
    'الخزل': { ar: 'اجتماع الإضمار والطي', fr: 'iḍmār + ṭayy', kind: 'زحاف مزدوج' },
    'الشكل': { ar: 'اجتماع الخبن والكف', fr: 'khabn + kaff', kind: 'زحاف مزدوج' },
    'النقص': { ar: 'اجتماع العصب والكف', fr: 'ʿaṣb + kaff', kind: 'زحاف مزدوج' },
    'الحذف': { ar: 'إسقاط السبب الخفيف من آخر التفعيلة', fr: 'chute de la syllabe légère finale', kind: 'علة نقص' },
    'القطف': { ar: 'الحذف مع العصب', fr: 'ḥadhf + ʿaṣb', kind: 'علة نقص' },
    'القطع': { ar: 'حذف ساكن الوتد المجموع وتسكين ما قبله', fr: 'chute de la quiescente du watad et sukūn de la précédente', kind: 'علة نقص' },
    'القصر': { ar: 'حذف ساكن السبب الخفيف وتسكين متحركه', fr: 'chute de la quiescente du sabab et sukūn de sa mue', kind: 'علة نقص' },
    'البتر': { ar: 'اجتماع الحذف والقطع', fr: 'ḥadhf + qaṭʿ', kind: 'علة نقص' },
    'الحذذ': { ar: 'حذف الوتد المجموع من آخر التفعيلة', fr: 'chute du watad majmūʿ final', kind: 'علة نقص' },
    'الصلم': { ar: 'حذف الوتد المفروق من آخر التفعيلة', fr: 'chute du watad mafrūq final', kind: 'علة نقص' },
    'الوقف': { ar: 'تسكين السابع المتحرك', fr: 'la 7e lettre mue devient quiescente', kind: 'علة نقص' },
    'الكشف': { ar: 'حذف السابع المتحرك', fr: 'chute de la 7e lettre mue', kind: 'علة نقص' },
    'التشعيث': { ar: 'حذف أول الوتد المجموع أو ثانيه', fr: 'chute de la 1re ou 2e lettre du watad', kind: 'علة تجري مجرى الزحاف' },
    'الترفيل': { ar: 'زيادة سبب خفيف على ما آخره وتد مجموع', fr: 'ajout d\'une syllabe légère après un watad final', kind: 'علة زيادة' },
    'التذييل': { ar: 'زيادة حرف ساكن على ما آخره وتد مجموع', fr: 'ajout d\'une quiescente après un watad final', kind: 'علة زيادة' },
    'التسبيغ': { ar: 'زيادة حرف ساكن على ما آخره سبب خفيف', fr: 'ajout d\'une quiescente après un sabab final', kind: 'علة زيادة' },
    'الخرم': { ar: 'حذف أول الوتد المجموع في أول البيت', fr: 'chute de la 1re lettre du watad en début de vers', kind: 'علة (نادرة)' }
  };

  return {
    version: '1.0.0', METERS: METERS.map(m => ({ id: m.id, ar: m.ar, fr: m.fr, tr: m.tr, circle: m.circle, usage: m.usage, key: m.key, base: m.base, extra: !!m.extra })),
    FEET: Object.fromEntries(Object.entries(FEET).map(([k, f]) => [k, { base: f.base, variants: Object.values(f.v).map(v => ({ n: v.n, eq: v.eq, p: v.p, z: v.z })) }])),
    ZIHAF, QLABEL,
    analyzeVerse, analyzePoem, splitVerse, formsOf, patternOfFeet, wordPattern, normalize, searchKey, stripDiacritics, tokenize,
    symbols: p => String(p).split('').map(symbols).join(''),
    _internal: { wordReadings, prepareHemistich, hemistichCombos, matchShatr, METER_BY_ID }
  };
});

/* ==== library.js ==== */
/* DIWÂN – ديوان · Bibliothèque intégrée de vers attribués
   Chaque vers est vérifié par le moteur (tests/run_tests.js).
   Les traductions françaises sont des traductions de travail. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DiwanLibrary = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const V = (id, meter, sadr, ajuz, poet, source, era, fr, gloss, meaningAr, meaningFr, rhetoric, grammar, theme) =>
    ({ id, meter, sadr, ajuz, poet, source, era, fr, gloss, meaningAr, meaningFr, rhetoric, grammar, theme });

  const VERSES = [
    V('imru-1', 'tawil', 'قِفَا نَبْكِ مِنْ ذِكْرَى حَبِيبٍ وَمَنْزِلِ', 'بِسِقْطِ اللِّوَى بَيْنَ الدَّخُولِ فَحَوْمَلِ',
      'امرؤ القيس', 'المعلقة، البيت الأول', 'جاهلي',
      "Arrêtez-vous, pleurons au souvenir d'une bien-aimée et d'une demeure, à la lisière des sables d'al-Liwā, entre al-Dakhūl et Ḥawmal.",
      [['قِفَا', 'فعل أمر للاثنين: قِفْ'], ['سِقْط اللِّوى', 'مُنقطَع الرمل حيث يرقّ'], ['الدَّخول وحَوْمَل', 'موضعان']],
      'يستوقف الشاعر صاحبيه ليبكيا معه ذكرى الحبيبة وديارها التي درست.',
      "Le poète arrête ses deux compagnons pour pleurer avec lui l'aimée et son campement effacé.",
      'الوقوف على الأطلال؛ خطاب الاثنين؛ التصريع بين «منزلِ» و«حوملِ».',
      '«نَبْكِ» فعل مضارع مجزوم في جواب الطلب، وعلامة جزمه حذف حرف العلة.', 'الوصف'),
    V('imru-2', 'tawil', 'وَلَيْلٍ كَمَوْجِ الْبَحْرِ أَرْخَى سُدُولَهُ', 'عَلَيَّ بِأَنْوَاعِ الْهُمُومِ لِيَبْتَلِي',
      'امرؤ القيس', 'المعلقة', 'جاهلي',
      "Et que de nuits, pareilles aux vagues de la mer, ont laissé retomber sur moi leurs voiles, chargées de toutes sortes de soucis, pour m'éprouver.",
      [['السُّدول', 'الستور، واحدها سَدْل'], ['أرخى', 'أرسل وأسدل'], ['يبتلي', 'يختبر']],
      'يصف ليلاً طويلاً ثقيلاً أرسل عليه ظلامه وهمومه كأمواج البحر ليمتحن صبره.',
      'Il décrit une nuit pesante dont les ténèbres, comme des vagues, l\'accablent de soucis pour éprouver sa patience.',
      'تشبيه الليل بموج البحر في الظلمة والهول والتتابع؛ استعارة «أرخى سدوله».',
      'الواو واو رُبَّ، و«ليلٍ» مجرور لفظاً مرفوع محلاً على الابتداء.', 'الوصف'),
    V('tarafa-1', 'tawil', 'لِخَوْلَةَ أَطْلَالٌ بِبُرْقَةِ ثَهْمَدِ', 'تَلُوحُ كَبَاقِي الْوَشْمِ فِي ظَاهِرِ الْيَدِ',
      'طرفة بن العبد', 'المعلقة، البيت الأول', 'جاهلي',
      'Khawla a laissé des vestiges sur les hauteurs pierreuses de Thahmad ; ils luisent comme les restes d\'un tatouage sur le dos de la main.',
      [['الأطلال', 'ما بقي شاخصاً من آثار الديار'], ['البُرْقة', 'أرض غليظة فيها حجارة ورمل'], ['ثَهْمَد', 'موضع'], ['تلوح', 'تظهر وتلمع']],
      'آثار ديار خولة باقية تلوح كما يلوح بقية الوشم على اليد.',
      'Les traces du campement de Khawla demeurent, visibles comme un reste de tatouage sur la main.',
      'تشبيه بقايا الديار ببقايا الوشم؛ تصريع.', 'الجار والمجرور «لخولةَ» خبر مقدم، و«أطلالٌ» مبتدأ مؤخر.', 'الوصف'),
    V('tarafa-2', 'tawil', 'سَتُبْدِي لَكَ الْأَيَّامُ مَا كُنْتَ جَاهِلًا', 'وَيَأْتِيكَ بِالْأَخْبَارِ مَنْ لَمْ تُزَوِّدِ',
      'طرفة بن العبد', 'المعلقة', 'جاهلي',
      'Les jours te révéleront ce que tu ignorais, et t\'apportera les nouvelles celui à qui tu n\'as pas fourni de provisions.',
      [['تُبدي', 'تُظهر'], ['تُزوِّد', 'تعطيه الزاد']],
      'الزمن كفيل بكشف ما تجهل، وتأتيك الأخبار ممن لم تتكلف له شيئاً.',
      'Le temps dévoile l\'inconnu ; les nouvelles viennent même de qui tu n\'as rien payé.',
      'حكمة سائرة؛ مقابلة ضمنية بين التكلّف وعدمه.', '«ما» اسم موصول في محل نصب مفعول به لـ«تُبدي».', 'الحكمة'),
    V('zuhayr-1', 'tawil', 'وَمَهْمَا تَكُنْ عِنْدَ امْرِئٍ مِنْ خَلِيقَةٍ', 'وَإِنْ خَالَهَا تَخْفَى عَلَى النَّاسِ تُعْلَمِ',
      'زهير بن أبي سلمى', 'المعلقة', 'جاهلي',
      'Quel que soit le trait de caractère d\'un homme, même s\'il le croit caché aux gens, il finit par être connu.',
      [['الخَليقة', 'الطبيعة والسجية'], ['خالها', 'ظنّها']],
      'طبع الإنسان يظهر مهما حاول إخفاءه.', 'La vraie nature finit toujours par se montrer.',
      'حكمة؛ إيجاز.', '«مهما» اسم شرط جازم، و«تُعلمِ» جوابه مجزوم وحُرّك بالكسر للقافية.', 'الحكمة'),
    V('zuhayr-2', 'tawil', 'سَئِمْتُ تَكَالِيفَ الْحَيَاةِ وَمَنْ يَعِشْ', 'ثَمَانِينَ حَوْلًا لَا أَبَا لَكَ يَسْأَمِ',
      'زهير بن أبي سلمى', 'المعلقة', 'جاهلي',
      'Je suis las des charges de la vie ; quiconque vit quatre-vingts ans — que tu n\'aies plus de père ! — finit par se lasser.',
      [['سئمت', 'مللت'], ['الحَوْل', 'العام'], ['لا أبا لك', 'عبارة تُقال للتنبيه ولا يُراد بها حقيقة الدعاء']],
      'شكوى الشيخوخة وملل طول العمر.', 'Plainte du grand âge et lassitude d\'une longue vie.',
      'جملة اعتراضية «لا أبا لك» للتنبيه.', '«مَنْ» اسم شرط جازم، و«يَعِشْ» فعل الشرط، و«يسأمِ» جوابه.', 'الحكمة'),
    V('mutanabbi-1', 'tawil', 'إِذَا أَنْتَ أَكْرَمْتَ الْكَرِيمَ مَلَكْتَهُ', 'وَإِنْ أَنْتَ أَكْرَمْتَ اللَّئِيمَ تَمَرَّدَا',
      'المتنبي', 'الديوان', 'عباسي',
      'Si tu honores l\'homme généreux, tu te l\'attaches ; si tu honores l\'homme vil, il se rebelle.',
      [['ملكته', 'جعلته لك بالمعروف'], ['اللئيم', 'الدنيء الطبع'], ['تمرّد', 'عتا وطغى']],
      'الإحسان يأسر الكريم ويُطغي اللئيم.', 'Le bienfait gagne le noble et rend le vil arrogant.',
      'مقابلة بين الكريم واللئيم؛ حكمة.', '«أنت» فاعل لفعل محذوف يفسّره المذكور بعده.', 'الحكمة'),
    V('mutanabbi-2', 'tawil', 'عَلَى قَدْرِ أَهْلِ الْعَزْمِ تَأْتِي الْعَزَائِمُ', 'وَتَأْتِي عَلَى قَدْرِ الْكِرَامِ الْمَكَارِمُ',
      'المتنبي', 'مطلع قصيدته في سيف الدولة', 'عباسي',
      'C\'est à la mesure des hommes de résolution que viennent les résolutions, et à la mesure des nobles que viennent les nobles actions.',
      [['العزم', 'الإرادة الماضية'], ['العزائم', 'جمع عزيمة'], ['المكارم', 'جمع مَكرُمة: الفعل الكريم']],
      'الأعمال على قدر أصحابها.', 'Les actes sont à la mesure de leurs auteurs.',
      'جناس اشتقاقي (العزم/العزائم، الكرام/المكارم)؛ تقديم الجار والمجرور للعناية.', 'الجار والمجرور «على قدر» متعلق بـ«تأتي».', 'المدح'),
    V('abufiras-1', 'tawil', 'أَرَاكَ عَصِيَّ الدَّمْعِ شِيمَتُكَ الصَّبْرُ', 'أَمَا لِلْهَوَى نَهْيٌ عَلَيْكَ وَلَا أَمْرُ',
      'أبو فراس الحمداني', 'الروميات', 'عباسي',
      'Je te vois rebelle aux larmes, la patience pour caractère : la passion n\'a-t-elle sur toi ni pouvoir d\'interdire ni d\'ordonner ?',
      [['عَصِيّ الدمع', 'لا تجري دموعه'], ['الشيمة', 'الطبع والخُلُق']],
      'حوار بين الشاعر ونفسه عن صبره وكتمانه الهوى.', 'Dialogue intérieur sur la patience et le secret de l\'amour.',
      'استفهام؛ طباق بين «نهي» و«أمر»؛ تشخيص الهوى؛ تصريع.', 'جملة «شيمتك الصبر» في محل نصب حال.', 'الغزل'),
    V('shanfara-1', 'tawil', 'أَقِيمُوا بَنِي أُمِّي صُدُورَ مَطِيِّكُمْ', 'فَإِنِّي إِلَى قَوْمٍ سِوَاكُمْ لَأَمْيَلُ',
      'الشنفرى', 'لامية العرب، البيت الأول', 'جاهلي',
      'Fils de ma mère, redressez le poitrail de vos montures : c\'est vers un autre peuple que le vôtre que je penche.',
      [['أقيموا صدور مطيكم', 'كناية عن الجدّ في الرحيل'], ['المطيّ', 'الإبل التي تُركب']],
      'يعلن الشاعر مفارقة قومه وميله إلى غيرهم.', 'Le poète annonce qu\'il quitte les siens pour d\'autres.',
      'كناية؛ نداء بأسلوب العتاب.', '«بني أمي» منادى بحرف نداء محذوف منصوب بالياء.', 'الفخر'),
    V('mutanabbi-3', 'basit', 'الْخَيْلُ وَاللَّيْلُ وَالْبَيْدَاءُ تَعْرِفُنِي', 'وَالسَّيْفُ وَالرُّمْحُ وَالْقِرْطَاسُ وَالْقَلَمُ',
      'المتنبي', 'ميميته «واحرّ قلباه»', 'عباسي',
      'Les chevaux, la nuit et le désert me connaissent, ainsi que l\'épée, la lance, le papier et le calame.',
      [['البيداء', 'الصحراء'], ['القرطاس', 'الورق']],
      'يفخر بأنه فارس وشاعر معاً.', 'Il se glorifie d\'être à la fois cavalier et homme de plume.',
      'تعداد؛ تشخيص (الخيل والليل تعرفه)؛ جمع بين أدوات الحرب والكتابة.', 'الخيل مبتدأ وما بعده معطوف عليه، وجملة «تعرفني» خبر.', 'الفخر'),
    V('mutanabbi-4', 'basit', 'أَنَا الَّذِي نَظَرَ الْأَعْمَى إِلَى أَدَبِي', 'وَأَسْمَعَتْ كَلِمَاتِي مَنْ بِهِ صَمَمُ',
      'المتنبي', 'ميميته «واحرّ قلباه»', 'عباسي',
      'Je suis celui dont l\'aveugle a contemplé la littérature, et dont les paroles ont fait entendre même les sourds.',
      [['الصَّمَم', 'ذهاب السمع']],
      'مبالغة في الفخر بذيوع أدبه.', 'Hyperbole sur le rayonnement de son art.',
      'مبالغة؛ مجاز في «نظر الأعمى» و«أسمعت الأصم».', '«الذي» اسم موصول خبر للمبتدأ «أنا».', 'الفخر'),
    V('mutanabbi-5', 'basit', 'وَاحَرَّ قَلْبَاهُ مِمَّنْ قَلْبُهُ شَبِمُ', 'وَمَنْ بِجِسْمِي وَحَالِي عِنْدَهُ سَقَمُ',
      'المتنبي', 'مطلع ميميته في عتاب سيف الدولة', 'عباسي',
      'Ô brûlure de mon cœur, à cause de celui dont le cœur est froid, et auprès de qui mon corps et mon état sont malades !',
      [['واحرّ قلباه', 'ندبة يتوجّع بها'], ['شَبِم', 'بارد'], ['السَّقَم', 'المرض']],
      'يعاتب سيف الدولة على بروده تجاهه.', 'Il reproche à Sayf al-Dawla sa froideur.',
      'طباق بين حرارة قلبه وبرود قلب الممدوح.', '«وا» حرف ندبة، و«قلباه» مندوب، والهاء للسكت.', 'العتاب'),
    V('mutanabbi-6', 'basit', 'مَا كُلُّ مَا يَتَمَنَّى الْمَرْءُ يُدْرِكُهُ', 'تَجْرِي الرِّيَاحُ بِمَا لَا تَشْتَهِي السُّفُنُ',
      'المتنبي', 'الديوان', 'عباسي',
      'L\'homme n\'obtient pas tout ce qu\'il souhaite : les vents soufflent à l\'encontre de ce que désirent les navires.',
      [['يُدركه', 'يناله'], ['السُّفُن', 'جمع سفينة']],
      'ليست كل الأماني تتحقق، فللأقدار مجراها.', 'Tous les souhaits ne s\'accomplissent pas ; le sort suit son cours.',
      'استعارة تمثيلية؛ مَثَل سائر.', '«ما» الأولى نافية، و«ما» الثانية اسم موصول.', 'الحكمة'),
    V('busiri-1', 'basit', 'أَمِنْ تَذَكُّرِ جِيرَانٍ بِذِي سَلَمِ', 'مَزَجْتَ دَمْعًا جَرَى مِنْ مُقْلَةٍ بِدَمِ',
      'البوصيري', 'البردة (الكواكب الدرية)، البيت الأول', 'مملوكي',
      'Est-ce au souvenir des voisins de Dhū Salam que tu as mêlé de sang les larmes coulant de tes yeux ?',
      [['ذو سَلَم', 'موضع بالحجاز'], ['المُقلة', 'العين']],
      'يتساءل الشاعر عن سبب بكائه الشديد حنيناً.', 'Le poète s\'interroge sur la cause de ses larmes de nostalgie.',
      'استفهام؛ كناية عن شدة البكاء.', 'الهمزة للاستفهام، و«من تذكّر» متعلق بـ«مزجت».', 'الشوق'),
    V('abutammam-1', 'basit', 'السَّيْفُ أَصْدَقُ أَنْبَاءً مِنَ الْكُتُبِ', 'فِي حَدِّهِ الْحَدُّ بَيْنَ الْجِدِّ وَاللَّعِبِ',
      'أبو تمام', 'بائيته في فتح عمورية', 'عباسي',
      'L\'épée est plus véridique en nouvelles que les livres : dans son tranchant est la frontière entre le sérieux et le jeu.',
      [['الأنباء', 'الأخبار'], ['حدّ السيف', 'طرفه القاطع']],
      'القوة الفاعلة أصدق من نبوءات المنجّمين.', 'La force agissante est plus vraie que les prédictions des astrologues.',
      'جناس (حدّه/الحدّ/الجدّ)؛ طباق (الجد/اللعب).', '«أنباءً» تمييز منصوب.', 'الحماسة'),
    V('kaab-1', 'basit', 'بَانَتْ سُعَادُ فَقَلْبِي الْيَوْمَ مَتْبُولُ', 'مُتَيَّمٌ إِثْرَهَا لَمْ يُفْدَ مَكْبُولُ',
      'كعب بن زهير', 'قصيدة «بانت سعاد»، البيت الأول', 'مخضرم',
      'Suʿād s\'en est allée, et mon cœur aujourd\'hui est meurtri, épris sur ses traces, enchaîné sans rançon.',
      [['بانت', 'فارقت'], ['متبول', 'أسقمه الحب'], ['متيَّم', 'مُذلَّل بالحب'], ['مكبول', 'مقيَّد']],
      'مقدمة غزلية تقليدية تبدأ بفراق المحبوبة.', 'Prélude amoureux classique ouvert par le départ de l\'aimée.',
      'تصريع؛ ترادف الصفات.', '«متيّم» خبر ثانٍ للمبتدأ «قلبي».', 'الغزل'),
    V('antara-1', 'kamil', 'هَلْ غَادَرَ الشُّعَرَاءُ مِنْ مُتَرَدَّمِ', 'أَمْ هَلْ عَرَفْتَ الدَّارَ بَعْدَ تَوَهُّمِ',
      'عنترة بن شداد', 'المعلقة، البيت الأول', 'جاهلي',
      'Les poètes ont-ils laissé quelque brèche à colmater ? Ou bien as-tu reconnu la demeure après hésitation ?',
      [['غادر', 'ترك'], ['المتردَّم', 'الموضع الذي يُستصلح ويُرقَّع'], ['التوهّم', 'الظنّ والتخيّل']],
      'هل ترك الشعراء معنى لم يُطرق؟', 'Les poètes ont-ils laissé un thème inexploré ?',
      'استفهام؛ تصريع.', '«من» حرف جر زائد، و«متردَّم» مفعول به مجرور لفظاً.', 'الوصف'),
    V('antara-2', 'kamil', 'يَا دَارَ عَبْلَةَ بِالْجِوَاءِ تَكَلَّمِي', 'وَعِمِي صَبَاحًا دَارَ عَبْلَةَ وَاسْلَمِي',
      'عنترة بن شداد', 'المعلقة', 'جاهلي',
      'Ô demeure de ʿAbla à al-Jiwāʾ, parle ! Bonjour à toi, demeure de ʿAbla, et sois sauve !',
      [['الجِواء', 'موضع'], ['عِمي صباحاً', 'تحية: انعمي صباحاً']],
      'يخاطب الشاعر ديار عبلة ويحيّيها.', 'Il apostrophe et salue la demeure de ʿAbla.',
      'تشخيص الدار؛ نداء؛ تكرار «دار عبلة».', '«دارَ» منادى مضاف منصوب.', 'الغزل'),
    V('abudhuayb-1', 'kamil', 'وَإِذَا الْمَنِيَّةُ أَنْشَبَتْ أَظْفَارَهَا', 'أَلْفَيْتَ كُلَّ تَمِيمَةٍ لَا تَنْفَعُ',
      'أبو ذؤيب الهذلي', 'عينيته في رثاء أبنائه', 'مخضرم',
      'Quand la mort plante ses griffes, tu découvres que nulle amulette ne sert à rien.',
      [['المنية', 'الموت'], ['أنشبت', 'أعلقت'], ['التميمة', 'خرزة كانوا يعلّقونها اتّقاءً']],
      'لا يدفع الموتَ شيءٌ إذا حلّ.', 'Rien ne repousse la mort quand elle vient.',
      'استعارة مكنية: شبّه المنية بسبع له أظفار.', '«المنية» فاعل لفعل محذوف يفسّره «أنشبت».', 'الرثاء'),
    V('labid-1', 'kamil', 'عَفَتِ الدِّيَارُ مَحَلُّهَا فَمُقَامُهَا', 'بِمِنًى تَأَبَّدَ غَوْلُهَا فَرِجَامُهَا',
      'لبيد بن ربيعة', 'المعلقة، البيت الأول', 'مخضرم',
      'Les demeures se sont effacées, haltes et séjours, à Minā ; Ghawl et Rijām sont redevenus sauvages.',
      [['عفت', 'درست'], ['المحلّ', 'موضع الحلول القصير'], ['المُقام', 'موضع الإقامة الطويلة'], ['تأبّد', 'توحّش']],
      'وصف ديار خلت من أهلها.', 'Description de campements désertés.',
      'تفصيل بعد إجمال؛ تصريع.', '«محلُّها» بدل من «الديار».', 'الوصف'),
    V('amr-1', 'wafir', 'أَلَا هُبِّي بِصَحْنِكِ فَاصْبَحِينَا', 'وَلَا تُبْقِي خُمُورَ الْأَنْدَرِينَا',
      'عمرو بن كلثوم', 'المعلقة، البيت الأول', 'جاهلي',
      'Holà, lève-toi avec ta grande coupe et verse-nous le vin du matin, et ne laisse rien des vins d\'al-Andarīn.',
      [['هبّي', 'قومي من نومك'], ['الصَّحْن', 'القدح العظيم'], ['اصبحينا', 'اسقينا الصَّبوح'], ['الأندرين', 'قرية بالشام']],
      'افتتاح المعلقة بمشهد الشراب.', 'Ouverture de la Muʿallaqa par une scène bachique.',
      'أمر للحثّ؛ تصريع.', '«ألا» حرف استفتاح وتنبيه.', 'الوصف'),
    V('mutanabbi-7', 'wafir', 'إِذَا غَامَرْتَ فِي شَرَفٍ مَرُومِ', 'فَلَا تَقْنَعْ بِمَا دُونَ النُّجُومِ',
      'المتنبي', 'الديوان', 'عباسي',
      'Si tu t\'aventures pour une gloire convoitée, ne te contente pas de moins que les étoiles.',
      [['غامرت', 'خاطرت واقتحمت'], ['مَروم', 'مطلوب']],
      'الحث على علوّ الهمة.', 'Exhortation à viser haut.',
      'كناية عن الغاية العليا بالنجوم.', '«لا تقنعْ» فعل مضارع مجزوم بلا الناهية.', 'الحكمة'),
    V('shafii-1', 'wafir', 'دَعِ الْأَيَّامَ تَفْعَلُ مَا تَشَاءُ', 'وَطِبْ نَفْسًا إِذَا حَكَمَ الْقَضَاءُ',
      'الإمام الشافعي (يُنسب إليه)', 'ديوان الشافعي (مجموع)', 'عباسي',
      'Laisse les jours faire ce qu\'ils veulent, et garde l\'âme sereine quand le destin a tranché.',
      [['طِبْ نفساً', 'ارضَ واطمئن']],
      'الرضا بالقضاء والتسليم للأقدار.', 'Acceptation sereine du destin.',
      'مقابلة بين فعل الأيام وطيب النفس.', '«نفساً» تمييز منصوب.', 'الزهد'),
    V('harith-1', 'khafif', 'آذَنَتْنَا بِبَيْنِهَا أَسْمَاءُ', 'رُبَّ ثَاوٍ يُمَلُّ مِنْهُ الثَّوَاءُ',
      'الحارث بن حلزة', 'المعلقة، البيت الأول', 'جاهلي',
      'Asmāʾ nous a annoncé son départ ; que de résidents dont le séjour finit par lasser !',
      [['آذنتنا', 'أعلمتنا'], ['البَيْن', 'الفراق'], ['الثاوي', 'المقيم'], ['الثَّواء', 'الإقامة']],
      'أعلنت أسماء رحيلها، ورُبّ مقيم يُمَلّ طول بقائه.', 'Asmāʾ annonce son départ ; une présence trop longue lasse.',
      'تصريع؛ حكمة في العجز.', '«رُبَّ» حرف جر شبيه بالزائد.', 'الغزل'),
    V('maarri-1', 'khafif', 'غَيْرُ مُجْدٍ فِي مِلَّتِي وَاعْتِقَادِي', 'نَوْحُ بَاكٍ وَلَا تَرَنُّمُ شَادِ',
      'أبو العلاء المعري', 'سقط الزند، داليته في الرثاء', 'عباسي',
      'Inutiles, selon ma foi et ma conviction, la plainte de celui qui pleure et le chant de celui qui fredonne.',
      [['مُجْدٍ', 'نافع'], ['النَّوح', 'البكاء بصوت'], ['الشادي', 'المغنّي']],
      'لا يغني البكاء ولا الغناء أمام حقيقة الموت.', 'Ni pleurs ni chants ne changent la mort.',
      'طباق بين النوح والترنّم.', '«غيرُ» خبر مقدّم، و«نوحُ» مبتدأ مؤخّر.', 'الرثاء'),
    V('maarri-2', 'khafif', 'خَفِّفِ الْوَطْءَ مَا أَظُنُّ أَدِيمَ الْـ', 'ـأَرْضِ إِلَّا مِنْ هَذِهِ الْأَجْسَادِ',
      'أبو العلاء المعري', 'سقط الزند، الدالية نفسها', 'عباسي',
      'Allège ton pas : je ne crois pas que la surface de la terre soit faite d\'autre chose que de ces corps.',
      [['الوطء', 'الدَّوس بالقدم'], ['أديم الأرض', 'وجهها']],
      'الأرض مكوّنة من رفات من مضى، فلا تمشِ عليها متكبّراً.', 'La terre est faite des restes des morts : marche humblement.',
      'بيت مدوَّر (كلمة «الأرض» موزعة بين الشطرين).', '«خفّفْ» فعل أمر حُرّك بالكسر لالتقاء الساكنين.', 'الحكمة'),
    V('abunuwas-1', 'ramal', 'قُلْ لِمَنْ يَبْكِي عَلَى رَسْمٍ دَرَسْ', 'وَاقِفًا مَا ضَرَّ لَوْ كَانَ جَلَسْ',
      'أبو نواس', 'الديوان', 'عباسي',
      'Dis à celui qui pleure, debout, sur un vestige effacé : quel mal y aurait-il eu à s\'asseoir ?',
      [['الرسم', 'الأثر الباقي من الديار'], ['درس', 'امّحى']],
      'سخرية من تقليد الوقوف على الأطلال.', 'Ironie envers la convention de l\'arrêt sur les vestiges.',
      'تهكم؛ طباق بين «واقفاً» و«جلس».', '«واقفاً» حال منصوب.', 'الوصف'),
    V('muhalhil-1', 'madid', 'يَا لَبَكْرٍ أَنْشِرُوا لِي كُلَيْبًا', 'يَا لَبَكْرٍ أَيْنَ أَيْنَ الْفِرَارُ',
      'المهلهل بن ربيعة', 'في الثأر لأخيه كليب', 'جاهلي',
      'Ô clan de Bakr, ressuscitez-moi Kulayb ! Ô clan de Bakr, où, où donc fuir ?',
      [['يا لَبكرٍ', 'نداء استغاثة'], ['أنشروا', 'أحيوا'], ['كليب', 'أخو المهلهل']],
      'تحدٍّ لبني بكر بعد مقتل كليب.', 'Défi lancé aux Banū Bakr après le meurtre de Kulayb.',
      'تكرار للتهويل؛ أمر للتعجيز.', 'اللام في «لَبكر» لام الاستغاثة.', 'الحماسة'),
    V('ibnmalik-1', 'rajaz', 'قَالَ مُحَمَّدٌ هُوَ ابْنُ مَالِكِ', 'أَحْمَدُ رَبِّي اللَّهَ خَيْرَ مَالِكِ',
      'ابن مالك', 'الألفية، البيت الأول', 'مملوكي',
      'Muḥammad — c\'est-à-dire Ibn Mālik — dit : je loue mon Seigneur, Dieu, le meilleur des possesseurs.',
      [['مالِك', 'صاحب المُلك']],
      'افتتاح المنظومة النحوية بالحمد.', 'Ouverture du poème grammatical par la louange.',
      'جناس تام بين «مالك» (العلم) و«مالك» (المالك).', '«هو ابن مالك» جملة اعتراضية للتعريف.', 'الحكمة'),
    V('husri-1', 'mutadarak', 'يَا لَيْلُ الصَّبُّ مَتَى غَدُهُ', 'أَقِيَامُ السَّاعَةِ مَوْعِدُهُ',
      'الحصري القيرواني', 'قصيدته المشهورة', 'أندلسي-مغربي',
      'Ô nuit de l\'amoureux transi, quand viendra donc son lendemain ? Le Jour du Jugement serait-il son rendez-vous ?',
      [['الصَّبّ', 'العاشق المشتاق'], ['قيام الساعة', 'يوم القيامة']],
      'شكوى طول الليل على العاشق.', 'Plainte de l\'amant sur la nuit interminable.',
      'استفهام للتعجّب والمبالغة.', '«الصبُّ» صفة لـ«ليل» على تقدير: ليلُ الصبِّ.', 'الغزل'),
    V('shabbi-1', 'mutaqarib', 'إِذَا الشَّعْبُ يَوْمًا أَرَادَ الْحَيَاةَ', 'فَلَا بُدَّ أَنْ يَسْتَجِيبَ الْقَدَرْ',
      'أبو القاسم الشابي', 'قصيدة «إرادة الحياة»', 'حديث',
      'Si un jour le peuple veut la vie, le destin ne peut que répondre.',
      [['يستجيب', 'يلبّي']],
      'الإرادة الجماعية تصنع المصير.', 'La volonté collective façonne le destin.',
      'تشخيص القدر؛ أسلوب شرط.', '«الشعبُ» فاعل لفعل محذوف يفسّره «أراد».', 'الحماسة'),
    V('muraqqish-1', 'sari', 'النَّشْرُ مِسْكٌ وَالْوُجُوهُ دَنَا', 'نِيرٌ وَأَطْرَافُ الْأَكُفِّ عَنَمْ',
      'المرقش الأكبر', 'شاهد عروضي مشهور', 'جاهلي',
      'Le parfum est musc, les visages sont des dinars d\'or, et le bout des doigts est rouge comme l\'ʿanam.',
      [['النَّشْر', 'الرائحة الطيبة'], ['الدنانير', 'يشبّه بها الوجوه في الإشراق'], ['العَنَم', 'شجر أحمر الثمر تُشبّه به الأنامل المخضوبة']],
      'وصف نساء بالطيب والإشراق.', 'Portrait de femmes parfumées et lumineuses.',
      'تشبيه بليغ؛ بيت مدوَّر (كلمة «دنانير» موزعة بين الشطرين).', '«النشرُ» مبتدأ و«مسكٌ» خبره.', 'الوصف')
  ];
  // الرجز المنهوك : lignes uniques
  const LINES = [
    { id: 'durayd-1', meter: 'rajaz', line: 'يَا لَيْتَنِي فِيهَا جَذَعْ', poet: 'دريد بن الصمة (يُنسب إليه، يوم حُنين)', source: 'شاهد على الرجز المنهوك', era: 'جاهلي', fr: 'Si seulement j\'y étais encore un jeune homme !', form: 'منهوك' },
    { id: 'durayd-2', meter: 'rajaz', line: 'أَخُبُّ فِيهَا وَأَضَعْ', poet: 'دريد بن الصمة (يُنسب إليه، يوم حُنين)', source: 'شاهد على الرجز المنهوك', era: 'جاهلي', fr: 'J\'y trotterais et j\'y galoperais.', form: 'منهوك' }
  ];

  /* Catalogue des ouvrages (métadonnées seulement : le texte est importé par le propriétaire) */
  const BOOKS = [
    { id: 'muallaqat', cat: 'A', title: 'المعلقات السبع', author: 'امرؤ القيس، طرفة، زهير، لبيد، عمرو بن كلثوم، عنترة، الحارث بن حلزة', desc: 'القصائد الجاهلية الطوال المشهورة؛ شرحها الزوزني والتبريزي وغيرهما.' },
    { id: 'jahiliyya', cat: 'A', title: 'شعراء الجاهلية', author: 'مختارات ودواوين', desc: 'دواوين شعراء ما قبل الإسلام ومختاراتهم.' },
    { id: 'mufaddaliyyat', cat: 'A', title: 'المفضليات', author: 'المفضل الضبي (ت نحو 168هـ)', desc: 'مختارات من الشعر الجاهلي والمخضرم جمعها المفضل الضبي.' },
    { id: 'asmaiyyat', cat: 'A', title: 'الأصمعيات', author: 'الأصمعي (ت 216هـ)', desc: 'مختارات من الشعر القديم جمعها الأصمعي.' },
    { id: 'dawawin', cat: 'A', title: 'دواوين الشعراء العرب', author: 'متعدد', desc: 'دواوين الشعراء من الجاهلية إلى العصور اللاحقة.' },
    { id: 'hamasa', cat: 'A', title: 'ديوان الحماسة', author: 'أبو تمام (ت 231هـ)', desc: 'مختارات أبي تمام مبوّبة على الأغراض، أولها باب الحماسة.' },
    { id: 'maqamat', cat: 'B', title: 'مقامات الحريري', author: 'القاسم بن علي الحريري (ت 516هـ)', desc: 'خمسون مقامة في النثر المسجوع يرويها الحارث بن همام عن أبي زيد السروجي.' },
    { id: 'lamiyyat-arab', cat: 'B', title: 'لامية العرب', author: 'الشنفرى', desc: 'قصيدة لامية من بحر الطويل في الفخر وحياة الصعاليك.' },
    { id: 'lamiyyat-ajam', cat: 'B', title: 'لامية العجم', author: 'الطغرائي (ت نحو 513هـ)', desc: 'قصيدة لامية في الحكمة وشكوى الزمان.' },
    { id: 'lamiyyat-wardi', cat: 'B', title: 'لامية ابن الوردي', author: 'زين الدين عمر بن الوردي (ت 749هـ)', desc: 'قصيدة لامية في النصح والحكمة.' },
    { id: 'mutanabbi', cat: 'B', title: 'ديوان المتنبي', author: 'أبو الطيب المتنبي (ت 354هـ)', desc: 'ديوان شاعر العربية الأكبر، وله شروح كثيرة منها شرح العكبري المنسوب إليه وشرح الواحدي.' },
    { id: 'abutammam', cat: 'B', title: 'ديوان أبي تمام', author: 'حبيب بن أوس الطائي (ت 231هـ)', desc: 'ديوان أبي تمام، وشرحه الخطيب التبريزي.' },
    { id: 'buhturi', cat: 'B', title: 'ديوان البحتري', author: 'الوليد بن عبيد البحتري (ت 284هـ)', desc: 'ديوان البحتري، شاعر الطبع وسلاسة الديباجة.' },
    { id: 'maarri', cat: 'B', title: 'شعر أبي العلاء المعري', author: 'أبو العلاء المعري (ت 449هـ)', desc: 'من آثاره «سقط الزند» و«لزوم ما لا يلزم» (اللزوميات).' },
    { id: 'khalil-arud', cat: 'C', title: 'كتاب العروض للخليل بن أحمد الفراهيدي', author: 'الخليل بن أحمد (ت 170هـ تقريباً)', desc: 'لم يصل إلينا كتاب الخليل في العروض، وإنما وصل علمه عبر تلاميذه والمصنفات اللاحقة. يمكن ربط هذا المدخل بأي مصدر يستورده المالك.', lost: true },
    { id: 'qistas', cat: 'C', title: 'القسطاس في علم العروض', author: 'الزمخشري (ت 538هـ)', desc: 'مصنف في العروض يعرض الأوزان والزحافات والعلل.' },
    { id: 'kafi', cat: 'C', title: 'الكافي في العروض والقوافي', author: 'الخطيب التبريزي (ت 502هـ)', desc: 'مختصر جامع في العروض والقافية.' },
    { id: 'arud-modern', cat: 'C', title: 'مصنفات العروض والقافية (قديمة وحديثة)', author: 'متعدد', desc: 'مدخل جامع لما يستورده المالك من كتب العروض والقافية.' },
    { id: 'alfiyya', cat: 'D', title: 'ألفية ابن مالك', author: 'ابن مالك (ت 672هـ)', desc: 'منظومة في النحو والصرف من بحر الرجز.' },
    { id: 'ibnaqil', cat: 'D', title: 'شرح ابن عقيل على الألفية', author: 'ابن عقيل (ت 769هـ)', desc: 'أشهر شروح الألفية وأيسرها.' },
    { id: 'qatr', cat: 'D', title: 'قطر الندى وبل الصدى', author: 'ابن هشام الأنصاري (ت 761هـ)', desc: 'متن في النحو شرحه مؤلفه.' },
    { id: 'ajurrumiyya', cat: 'D', title: 'الآجرومية', author: 'ابن آجروم (ت 723هـ)', desc: 'متن مختصر في مبادئ النحو.' },
    { id: 'mughni', cat: 'D', title: 'مغني اللبيب عن كتب الأعاريب', author: 'ابن هشام الأنصاري (ت 761هـ)', desc: 'في معاني الحروف والأدوات وأحكام الجمل والإعراب.' },
    { id: 'balagha-wadiha', cat: 'E', title: 'البلاغة الواضحة', author: 'علي الجارم ومصطفى أمين', desc: 'كتاب تعليمي حديث في البيان والمعاني والبديع (قد يكون محمياً بحقوق النشر: يُستورد من نسخة مشروعة).', modern: true },
    { id: 'jawahir', cat: 'E', title: 'جواهر البلاغة', author: 'أحمد الهاشمي (ت 1943م)', desc: 'كتاب تعليمي في علوم البلاغة الثلاثة.' },
    { id: 'asrar', cat: 'E', title: 'أسرار البلاغة', author: 'عبد القاهر الجرجاني (ت 471هـ)', desc: 'في علم البيان: التشبيه والتمثيل والاستعارة.' },
    { id: 'dalail', cat: 'E', title: 'دلائل الإعجاز', author: 'عبد القاهر الجرجاني (ت 471هـ)', desc: 'في نظرية النظم وعلم المعاني.' },
    { id: 'idah', cat: 'E', title: 'الإيضاح في علوم البلاغة', author: 'الخطيب القزويني (ت 739هـ)', desc: 'شرح لتلخيص المفتاح في المعاني والبيان والبديع.' },
    { id: 'lisan', cat: 'F', title: 'لسان العرب', author: 'ابن منظور (ت 711هـ)', desc: 'معجم مرتّب على أواخر الجذور.' },
    { id: 'qamus', cat: 'F', title: 'القاموس المحيط', author: 'الفيروزآبادي (ت 817هـ)', desc: 'معجم موجز مرتّب على أواخر الجذور.' },
    { id: 'taj', cat: 'F', title: 'تاج العروس من جواهر القاموس', author: 'مرتضى الزبيدي (ت 1205هـ)', desc: 'شرح موسّع للقاموس المحيط.' },
    { id: 'maqayis', cat: 'F', title: 'مقاييس اللغة', author: 'ابن فارس (ت 395هـ)', desc: 'معجم يردّ معاني الجذر إلى أصوله.' },
    { id: 'asas', cat: 'F', title: 'أساس البلاغة', author: 'الزمخشري (ت 538هـ)', desc: 'معجم يميّز الحقيقة من المجاز.' }
  ];
  const CATEGORIES = {
    A: { ar: 'الشعر الجاهلي والأدب القديم', fr: 'Poésie préislamique et littérature classique' },
    B: { ar: 'القصائد الكبرى والأعمال المرجعية', fr: 'Grands poèmes et œuvres de référence' },
    C: { ar: 'علم العروض والقافية', fr: 'Science de la prosodie' },
    D: { ar: 'النحو العربي', fr: 'Grammaire arabe' },
    E: { ar: 'البلاغة العربية', fr: 'Rhétorique arabe' },
    F: { ar: 'المعاجم واللغة', fr: 'Vocabulaire et lexicographie' },
    U: { ar: 'كتبي المستوردة', fr: 'Mes livres importés' }
  };
  return { VERSES, LINES, BOOKS, CATEGORIES };
});

/* ==== content.js ==== */
/* DIWÂN – ديوان · Contenus pédagogiques : fiches des بحور, cours intégrés, programme des matières */
(function (root) {
  'use strict';
  const M = (def, defFr, imp, impFr, rules, level) => ({ def, defFr, imp, impFr, rules, level });
  const R = (ar, fr) => ({ ar, fr });

  const METER_CONTENT = {
    tawil: M('بحر تام من دائرة المختلف، يتألف كل شطر منه من «فعولن مفاعيلن فعولن مفاعيلن»، ولا يُستعمل إلا تاماً.',
      'Mètre du cercle al-Mukhtalif : chaque hémistiche compte « faʿūlun mafāʿīlun faʿūlun mafāʿīlun ». Il ne s\'emploie qu\'en forme complète.',
      'من أكثر البحور دوراناً في الشعر العربي القديم؛ نُظمت عليه معلقات امرئ القيس وطرفة وزهير، ويتسع للمعاني الجليلة من فخر ورثاء وحكمة.',
      'L\'un des mètres les plus fréquents de la poésie ancienne : les Muʿallaqāt d\'Imruʾ al-Qays, de Ṭarafa et de Zuhayr sont composées sur lui. Il convient aux sujets graves : fierté, élégie, sagesse.',
      [R('العروض مقبوضة وجوباً (مفاعلن)، والأضرب ثلاثة: صحيح ومقبوض ومحذوف.', 'La ʿarūḍ est obligatoirement contractée (mafāʿilun) ; trois ḍarb : intact, contracté, apocopé.'),
        R('يكثر القبض في «فعولن» حيثما وقعت، ويدخل «مفاعيلن» في الحشو الكفُّ، والقبضُ فيها قليل.', 'Le qabḍ de faʿūlun est très courant ; mafāʿīlun du ḥashw admet le kaff, plus rarement le qabḍ.'),
        R('يجوز الخرم (الثلم والثرم) في أول البيت، وهو نادر.', 'Le kharm (thalm, tharm) est admis en tête de vers, mais rare.')], 2),
    madid: M('بحر من دائرة المختلف، وزنه الأصلي «فاعلاتن فاعلن فاعلاتن فاعلن» في كل شطر، ولا يُستعمل إلا مجزوءاً: «فاعلاتن فاعلن فاعلاتن».',
      'Mètre du cercle al-Mukhtalif, de base « fāʿilātun fāʿilun » ×2 par hémistiche, employé seulement en forme raccourcie (majzūʾ) : « fāʿilātun fāʿilun fāʿilātun ».',
      'قليل الاستعمال في الشعر القديم والحديث، وله ثلاث أعاريض وستة أضرب.', 'Peu employé, chez les anciens comme chez les modernes ; trois ʿarūḍ et six ḍarb.',
      [R('لا يأتي إلا مجزوءاً.', 'Toujours majzūʾ.'),
        R('يدخل «فاعلاتن» الخبنُ والكفُّ والشكلُ، ويدخل «فاعلن» الخبنُ.', 'fāʿilātun admet khabn, kaff et shakl ; fāʿilun admet le khabn.'),
        R('المعاقبة: لا يسقط نون «فاعلاتن» وألف «فاعلن» التي تليها معاً.', 'Muʿāqaba : le nūn de fāʿilātun et l\'alif du fāʿilun qui suit ne tombent pas ensemble.')], 3),
    basit: M('بحر من دائرة المختلف، وزنه «مستفعلن فاعلن مستفعلن فاعلن» في كل شطر، ويأتي تاماً ومجزوءاً، ومنه مخلّع البسيط.',
      'Mètre du cercle al-Mukhtalif : « mustafʿilun fāʿilun » ×2 par hémistiche ; complet, raccourci, et forme mukhallaʿ.',
      'من البحور الكثيرة الاستعمال قديماً وحديثاً؛ قيل سُمّي بسيطاً لانبساط الأسباب في أوائل تفعيلاته السباعية.',
      'Très employé, hier comme aujourd\'hui ; on dit qu\'il doit son nom à l\'« étalement » des syllabes légères en tête de ses pieds de sept lettres.',
      [R('عروض التام مخبونة وجوباً (فعِلن)، وضربها مخبون أو مقطوع (فعْلن).', 'La ʿarūḍ du complet est obligatoirement en faʿilun ; le ḍarb est faʿilun ou faʿlun (maqṭūʿ).'),
        R('الخبن كثير في «مستفعلن» و«فاعلن» الحشويتين، والطي في «مستفعلن» صالح، والخبل قليل.', 'Le khabn est fréquent ; le ṭayy de mustafʿilun est admis ; le khabl est rare.'),
        R('مخلّع البسيط: «مستفعلن فاعلن فعولن» في كل شطر، وهو كثير.', 'Basīṭ mukhallaʿ : « mustafʿilun fāʿilun faʿūlun », fréquent.')], 2),
    wafir: M('بحر من دائرة المؤتلف، وزنه الأصلي «مفاعلتن» ثلاث مرات في كل شطر؛ يأتي التام بعروض وضرب مقطوفين (فعولن)، ويأتي مجزوءاً.',
      'Mètre du cercle al-Muʾtalif : mufāʿalatun ×3 par hémistiche ; le complet a ʿarūḍ et ḍarb « cueillis » (faʿūlun) ; il existe aussi raccourci.',
      'سُمّي وافراً لوفور حركاته؛ نظم عليه عمرو بن كلثوم معلقته، وهو طيّع للحماسة والغناء.', 'Nommé « abondant » pour l\'abondance de ses voyelles ; la Muʿallaqa de ʿAmr ibn Kulthūm est sur ce mètre.',
      [R('العصب في «مفاعلتن» كثير حسن (مفاعيلن)، والعقل والنقص قليلان.', 'Le ʿaṣb (→ mafāʿīlun) est courant et élégant ; ʿaql et naqṣ sont rares.'),
        R('عروض التام وضربه مقطوفان وجوباً.', 'ʿArūḍ et ḍarb du complet obligatoirement en faʿūlun.'),
        R('إذا عُصبت تفعيلات المجزوء كلها التبس بالهزج، ويُفصل بسائر أبيات القصيدة.', 'Si tous les pieds du majzūʾ subissent le ʿaṣb, il se confond avec le hazaj ; les autres vers tranchent.')], 1),
    kamil: M('بحر من دائرة المؤتلف، وزنه «متفاعلن» ثلاث مرات في كل شطر، ويأتي تاماً ومجزوءاً.',
      'Mètre du cercle al-Muʾtalif : mutafāʿilun ×3 par hémistiche ; complet ou raccourci.',
      'سُمّي كاملاً لتكامل حركاته، إذ تجتمع في تامّه ثلاثون حركة؛ نُظمت عليه معلقتا عنترة ولبيد.', 'Nommé « parfait » pour la plénitude de ses voyelles : trente dans la forme complète. Muʿallaqāt de ʿAntara et de Labīd.',
      [R('الإضمار في «متفاعلن» كثير حسن (مستفعلن)، والوقص صالح، والخزل قبيح.', 'L\'iḍmār (→ mustafʿilun) est courant ; le waqṣ admis ; le khazl peu apprécié.'),
        R('إذا أُضمرت التفعيلات كلها التبس بالرجز، ويُفصل بسائر أبيات القصيدة.', 'Si tous les pieds subissent l\'iḍmār, il se confond avec le rajaz.'),
        R('له ثلاث أعاريض وتسعة أضرب (مع المجزوء).', 'Trois ʿarūḍ et neuf ḍarb (formes raccourcies comprises).')], 1),
    hazaj: M('بحر من دائرة المجتلب، وزنه الأصلي «مفاعيلن» ثلاث مرات، ولا يُستعمل إلا مجزوءاً: «مفاعيلن مفاعيلن».',
      'Mètre du cercle al-Mujtalab, de base mafāʿīlun ×3, employé seulement raccourci : « mafāʿīlun mafāʿīlun ».',
      'قليل في الشعر القديم، يصلح للأغاني الخفيفة؛ قيل سُمّي هزجاً لما فيه من الترنّم.', 'Rare chez les anciens, propice aux chants légers ; son nom évoquerait le chant modulé.',
      [R('لا يأتي إلا مجزوءاً، وضربه صحيح أو محذوف.', 'Toujours majzūʾ ; ḍarb intact ou apocopé.'),
        R('يكثر فيه الكف (مفاعيلُ)، والقبض قليل.', 'Le kaff (mafāʿīlu) y est fréquent ; le qabḍ rare.'),
        R('يجوز الخرم في أول البيت.', 'Le kharm est admis en tête de vers.')], 1),
    rajaz: M('بحر من دائرة المجتلب، وزنه «مستفعلن» ثلاث مرات في كل شطر، ويأتي تاماً ومجزوءاً ومشطوراً ومنهوكاً.',
      'Mètre du cercle al-Mujtalab : mustafʿilun ×3 par hémistiche ; complet, raccourci, mashṭūr (un hémistiche) ou manhūk (deux pieds).',
      'لسهولته سُمّي «حمار الشعراء»، ونُظمت عليه الأراجيز والمتون العلمية كألفية ابن مالك.', 'Si facile qu\'on l\'appelait « l\'âne des poètes » ; on y a composé les urjūza et les poèmes didactiques comme l\'Alfiyya d\'Ibn Mālik.',
      [R('تدخل «مستفعلن» الخبنُ والطيُّ والخبلُ، في الحشو والعروض والضرب.', 'mustafʿilun admet khabn, ṭayy et khabl, partout.'),
        R('المشطور شطر واحد من ثلاث تفعيلات، والمنهوك شطر من تفعيلتين.', 'Mashṭūr : un hémistiche de trois pieds ; manhūk : de deux pieds.'),
        R('يلتبس بالكامل المضمر وبالسريع المشطور، والفيصل سائر الأبيات.', 'Il peut se confondre avec le kāmil muḍmar et le sarīʿ mashṭūr : les autres vers tranchent.')], 1),
    ramal: M('بحر من دائرة المجتلب، وزنه «فاعلاتن» ثلاث مرات في كل شطر؛ عروض التام محذوفة (فاعلن)، ويأتي مجزوءاً.',
      'Mètre du cercle al-Mujtalab : fāʿilātun ×3 par hémistiche ; la ʿarūḍ du complet est apocopée (fāʿilun) ; existe aussi raccourci.',
      'سلس الإيقاع، كثر في الشعر الغنائي والموشحات؛ قيل سُمّي رملاً تشبيهاً بالرَّمَل وهو الإسراع في المشي.', 'Rythme souple, fréquent dans la poésie chantée et les muwashshaḥāt ; le ramal désigne un pas pressé.',
      [R('الخبن في «فاعلاتن» حسن، والكف صالح، والشكل قبيح.', 'Khabn élégant, kaff admis, shakl peu apprécié.'),
        R('المعاقبة بين نون «فاعلاتن» وألف التفعيلة التي تليها.', 'Muʿāqaba entre le nūn d\'un fāʿilātun et l\'alif du pied suivant.')], 1),
    sari: M('بحر من دائرة المشتبه، وزنه الأصلي «مستفعلن مستفعلن مفعولاتُ»، والمستعمل بعروض مطوية مكشوفة: «مستفعلن مستفعلن فاعلن».',
      'Mètre du cercle al-Mushtabih : « mustafʿilun mustafʿilun mafʿūlātu », employé avec une ʿarūḍ en fāʿilun.',
      'قيل سُمّي سريعاً لسرعته على اللسان؛ يأتي تاماً ومشطوراً.', 'Nommé « rapide » pour sa vivacité ; complet ou mashṭūr.',
      [R('تدخل «مستفعلن» الخبنُ والطيُّ، والخبلُ قليل.', 'mustafʿilun admet khabn et ṭayy ; le khabl est rare.'),
        R('عروضه مطوية مكشوفة (فاعلن) أو مخبولة مكشوفة (فعِلن).', 'ʿArūḍ en fāʿilun ou faʿilun.'),
        R('يلتبس مشطوره المكشوف بالرجز المشطور المقطوع.', 'Son mashṭūr makshūf se confond avec le rajaz mashṭūr maqṭūʿ.')], 2),
    munsarih: M('بحر من دائرة المشتبه، وزنه «مستفعلن مفعولاتُ مستفعلن»، وعروضه مطوية (مفتعلن).',
      'Mètre du cercle al-Mushtabih : « mustafʿilun mafʿūlātu mustafʿilun », ʿarūḍ en muftaʿilun.',
      'قليل الاستعمال نسبياً؛ قيل سُمّي منسرحاً لسهولته على اللسان.', 'Relativement peu employé ; « coulant » pour sa fluidité.',
      [R('الطي في «مفعولاتُ» كثير (فاعلاتُ)، والخبن فيها قليل.', 'Le ṭayy de mafʿūlātu (→ fāʿilātu) est fréquent ; le khabn plus rare.'),
        R('يأتي تاماً ومنهوكاً.', 'Complet ou manhūk.')], 3),
    khafif: M('بحر من دائرة المشتبه، وزنه «فاعلاتن مستفع لن فاعلاتن» في كل شطر، ويأتي تاماً ومجزوءاً.',
      'Mètre du cercle al-Mushtabih : « fāʿilātun mustafʿi lun fāʿilātun » ; complet ou raccourci.',
      'قيل سُمّي خفيفاً لخفّته في الذوق؛ نظم عليه الحارث بن حلزة معلقته.', 'Nommé « léger » pour sa légèreté à l\'oreille ; Muʿallaqa d\'al-Ḥārith ibn Ḥilliza.',
      [R('«مستفع لن» فيه مفروقة الوتد فلا يدخلها الطي.', 'mustafʿi lun y a un watad disjoint : le ṭayy ne s\'y applique pas.'),
        R('الخبن حسن في تفعيلاته كلها، والكف صالح، والشكل قبيح.', 'Khabn élégant partout ; kaff admis ; shakl peu apprécié.'),
        R('يدخل التشعيث العروض والضرب (فالاتن = مفعولن).', 'Le tashʿīth touche ʿarūḍ et ḍarb (fālātun = mafʿūlun).')], 2),
    mudari: M('بحر من دائرة المشتبه، وزنه الأصلي «مفاعيلن فاع لاتن مفاعيلن»، ولا يُستعمل إلا مجزوءاً: «مفاعيلن فاع لاتن».',
      'Mètre du cercle al-Mushtabih, de base « mafāʿīlun fāʿi lātun mafāʿīlun », employé seulement raccourci.',
      'نادر الاستعمال؛ قيل سُمّي مضارعاً لمضارعته الهزج.', 'Rare ; « ressemblant » parce qu\'il ressemble au hazaj.',
      [R('المراقبة بين ياء «مفاعيلن» ونونها: لا تسلمان معاً ولا تسقطان معاً، فتأتي «مفاعيلُ» أو «مفاعلن».', 'Murāqaba : le yāʾ et le nūn de mafāʿīlun ne restent ni ne tombent ensemble → mafāʿīlu ou mafāʿilun.'),
        R('يجوز الخرم في أوله.', 'Kharm admis en tête de vers.')], 3),
    muqtadab: M('بحر من دائرة المشتبه، وزنه الأصلي «مفعولاتُ مستفعلن مستفعلن»، ولا يُستعمل إلا مجزوءاً، والمستعمل «فاعلاتُ مفتعلن».',
      'Mètre du cercle al-Mushtabih, de base « mafʿūlātu mustafʿilun mustafʿilun », employé raccourci : « fāʿilātu muftaʿilun ».',
      'نادر الاستعمال؛ قيل سُمّي مقتضباً لأنه اقتُضب من المنسرح.', 'Rare ; « abrégé » car détaché du munsariḥ.',
      [R('المراقبة بين فاء «مفعولاتُ» وواوها: فتأتي «فاعلاتُ» أو «فعولاتُ».', 'Murāqaba entre le fāʾ et le wāw de mafʿūlātu → fāʿilātu ou faʿūlātu.'),
        R('العروض والضرب مطويان (مفتعلن).', 'ʿArūḍ et ḍarb en muftaʿilun.')], 3),
    mujtath: M('بحر من دائرة المشتبه، وزنه الأصلي «مستفع لن فاعلاتن فاعلاتن»، ولا يُستعمل إلا مجزوءاً: «مستفع لن فاعلاتن».',
      'Mètre du cercle al-Mushtabih, de base « mustafʿi lun fāʿilātun fāʿilātun », employé raccourci : « mustafʿi lun fāʿilātun ».',
      'قيل سُمّي مجتثاً لأنه اجتُثّ من الخفيف؛ استعمله المحدثون أكثر من القدماء.', '« Arraché » au khafīf, dit-on ; plus employé par les modernes.',
      [R('الخبن حسن في تفعيلتيه، والكف والشكل في «مستفع لن» أقل.', 'Khabn élégant ; kaff et shakl de mustafʿi lun plus rares.'),
        R('يدخل التشعيث الضرب.', 'Le tashʿīth peut toucher le ḍarb.')], 3),
    mutaqarib: M('بحر من دائرة المتفق، وزنه «فعولن» أربع مرات في كل شطر، ويأتي تاماً ومجزوءاً.',
      'Mètre du cercle al-Muttafiq : faʿūlun ×4 par hémistiche ; complet ou raccourci.',
      'سُمّي متقارباً لتقارب أوتاده وأسبابه؛ إيقاعه سهل منتظم، يكثر في الحماسة والقصص.', '« Rapproché » parce que ses watad et sabab se suivent de près ; rythme régulier, propice à l\'épopée et au récit.',
      [R('القبض في «فعولن» حسن.', 'Le qabḍ de faʿūlun est élégant.'),
        R('يجوز الخرم في أول البيت.', 'Kharm admis en tête de vers.'),
        R('للتام عروضان: صحيحة ومحذوفة.', 'Le complet a deux ʿarūḍ : intacte et apocopée.')], 1),
    mutadarak: M('بحر من دائرة المتفق، وزنه «فاعلن» أربع مرات في كل شطر، ويأتي تاماً ومجزوءاً.',
      'Mètre du cercle al-Muttafiq : fāʿilun ×4 par hémistiche ; complet ou raccourci.',
      'لم يذكره الخليل في بحوره الخمسة عشر، ويُنسب استدراكه إلى الأخفش الأوسط، ولذا سُمّي المتدارك، ويُسمّى أيضاً الخبب والمحدث والمخترع.',
      'Absent des quinze mètres d\'al-Khalīl : on en attribue l\'ajout à al-Akhfash al-Awsaṭ, d\'où son nom de « rattrapé » ; on l\'appelle aussi khabab, muḥdath, mukhtaraʿ.',
      [R('يكثر فيه الخبن (فعِلن) والتشعيث (فعْلن)، ويُسمّى ما غلب عليه ذلك «الخبب».', 'Khabn (faʿilun) et tashʿīth (faʿlun) y sont fréquents ; cette variante s\'appelle khabab.'),
        R('يدخل ضربَ المجزوء التذييلُ والترفيل.', 'Le ḍarb du majzūʾ admet tadhyīl et tarfīl.'),
        R('خارج التصنيف الخليلي: يُدرس هنا في قسم تكميلي.', 'Hors de la classification d\'al-Khalīl : étudié ici en section complémentaire.')], 2)
  };
  const PROGRESSION = [
    { level: 1, ar: 'المرحلة الأولى (مبتدئ): بحور التفعيلة الواحدة', fr: 'Étape 1 (débutant) : mètres à pied unique', ids: ['rajaz', 'kamil', 'mutaqarib', 'wafir', 'hazaj', 'ramal'] },
    { level: 2, ar: 'المرحلة الثانية (متوسط): البحور الممزوجة الكثيرة', fr: 'Étape 2 (intermédiaire) : mètres composés fréquents', ids: ['tawil', 'basit', 'khafif', 'sari', 'mutadarak'] },
    { level: 3, ar: 'المرحلة الثالثة (متقدم): البحور القليلة والنادرة', fr: 'Étape 3 (avancé) : mètres rares', ids: ['madid', 'munsarih', 'mujtath', 'mudari', 'muqtadab'] }
  ];

  /* ------------------------------------------------------------------ Cours intégrés (العروض والقافية) */
  const Q = (q, qFr, options, answer, explain) => ({ q, qFr, options, answer, explain });
  const LESSONS = [
    { id: 'arud-1', subject: 'arud', title: 'مدخل إلى علم العروض', titleFr: 'Introduction à la prosodie',
      body: ['علم العروض علم يُعرف به صحيح أوزان الشعر العربي من فاسدها، وما يعتريها من زحافات وعلل.',
        'وضعه الخليل بن أحمد الفراهيدي (ت 170هـ تقريباً)، فاستقرى أشعار العرب وحصر أوزانها في خمسة عشر بحراً، ثم استدرك الأخفش الأوسط بحراً سادس عشر هو المتدارك.',
        'وفائدته: تمييز الوزن المستقيم من المكسور، وتمكين الشاعر من النظم الصحيح، وفهم الشعر وإنشاده إنشاداً سليماً.'],
      fr: 'La prosodie (ʿarūḍ) permet de distinguer les mètres corrects des vers défectueux. Fondée par al-Khalīl ibn Aḥmad (m. vers 170/786), qui ramena la poésie arabe à quinze mètres ; al-Akhfash al-Awsaṭ en ajouta un seizième, le mutadārak.',
      examples: ['imru-1'],
      quiz: [Q('من واضع علم العروض؟', 'Qui a fondé la prosodie ?', ['الخليل بن أحمد الفراهيدي', 'سيبويه', 'الأخفش الأوسط', 'ابن مالك'], 0, 'الخليل هو الذي استقرى الأوزان ووضع العلم.'),
        Q('كم بحراً حصر الخليل؟', 'Combien de mètres al-Khalīl a-t-il recensés ?', ['خمسة عشر', 'ستة عشر', 'اثني عشر', 'عشرين'], 0, 'خمسة عشر بحراً، والمتدارك زيادة الأخفش.'),
        Q('من يُنسب إليه استدراك المتدارك؟', 'À qui attribue-t-on le mutadārak ?', ['الأخفش الأوسط', 'الخليل', 'الزمخشري', 'التبريزي'], 0, 'يُنسب إلى الأخفش الأوسط.')] },
    { id: 'arud-2', subject: 'arud', title: 'الكتابة العروضية', titleFr: 'L\'écriture prosodique',
      body: ['قاعدتها: ما يُنطق يُكتب، وما لا يُنطق لا يُكتب.',
        'فيُكتب: الحرف المشدد حرفين أولهما ساكن؛ والتنوين نوناً ساكنة؛ والألف المحذوفة رسماً في «هٰذا» و«لٰكن» و«الله»؛ وإشباع حركة آخر الشطر حرفَ مدّ.',
        'ولا يُكتب: همزة الوصل في درج الكلام؛ ولام التعريف الشمسية؛ وألف واو الجماعة؛ وواو «عمرو»؛ وحرف المدّ إذا تلاه ساكن (في الْبيت ← فِلْبَيْت).'],
      fr: 'Règle : ce qui se prononce s\'écrit, ce qui ne se prononce pas ne s\'écrit pas. On écrit la shadda comme deux lettres, le tanwīn comme un nūn, l\'alif non écrit de hādhā, lākin, Allāh, et l\'allongement final. On supprime la hamza de liaison en contexte, le lām solaire, l\'alif après le wāw du pluriel, et la voyelle longue suivie d\'une quiescente.',
      examples: ['mutanabbi-3'],
      quiz: [Q('كيف يُكتب «الشَّمسُ» عروضياً في درج الكلام؟', 'Comment s\'écrit « al-shamsu » en contexte ?', ['شْشَمْسُ', 'الشَّمْسُ', 'أَلْشَمْسُ', 'شَمْسُ'], 0, 'تسقط همزة الوصل واللام الشمسية، ويُكتب المشدد حرفين.'),
        Q('التنوين في الكتابة العروضية يُكتب:', 'Le tanwīn s\'écrit :', ['نوناً ساكنة', 'ألفاً', 'لا يُكتب', 'همزة'], 0, 'التنوين نون ساكنة تُنطق فتُكتب.'),
        Q('«في البيت» تُكتب عروضياً:', '« fī l-bayt » s\'écrit :', ['فِلْبَيْت', 'فِيلْبَيْت', 'فِي الْبَيْت', 'فِيبَيْت'], 0, 'تسقط ياء المد لالتقاء الساكنين، وتسقط همزة الوصل.')] },
    { id: 'arud-3', subject: 'arud', title: 'المقاطع: الأسباب والأوتاد والفواصل', titleFr: 'Syllabes : sabab, watad, fāṣila',
      body: ['يُرمز للمتحرك بـ (/) وللساكن بـ (0).',
        'السبب الخفيف: متحرك فساكن (/0) مثل «لَمْ». السبب الثقيل: متحركان (//) مثل «لَكَ».',
        'الوتد المجموع: متحركان فساكن (//0) مثل «نَعَمْ». الوتد المفروق: متحرك فساكن فمتحرك (/0/) مثل «قَامَ».',
        'الفاصلة الصغرى: ثلاثة متحركات فساكن (///0) مثل «ذَهَبَا». الفاصلة الكبرى: أربعة متحركات فساكن (////0) مثل «سَمَكَتُنْ».',
        'ويجمعها قولهم: «لَمْ أَرَ عَلَى ظَهْرِ جَبَلٍ سَمَكَتَنْ».'],
      fr: 'Mue = /, quiescente = 0. Sabab léger /0, sabab lourd //, watad joint //0, watad disjoint /0/, petite fāṣila ///0, grande fāṣila ////0. Moyen mnémotechnique : « lam ara ʿalā ẓahri jabalin samakatan ».',
      examples: [],
      quiz: [Q('رمز الوتد المجموع:', 'Le watad majmūʿ s\'écrit :', ['//0', '/0/', '/0', '///0'], 0, 'متحركان فساكن.'),
        Q('«قَامَ» مثال على:', '« qāma » est un exemple de :', ['الوتد المفروق', 'السبب الخفيف', 'الوتد المجموع', 'الفاصلة الصغرى'], 0, 'قَا (/0) + مَ (/) = /0/.'),
        Q('السبب الثقيل:', 'Le sabab lourd :', ['متحركان', 'متحرك فساكن', 'ساكنان', 'ثلاثة متحركات'], 0, 'مثل «لَكَ».')] },
    { id: 'arud-4', subject: 'arud', title: 'التفاعيل العشر', titleFr: 'Les dix pieds',
      body: ['تتألف البحور من عشر تفاعيل: خماسيتان «فعولن» (//0/0) و«فاعلن» (/0//0)، وثمانٍ سباعية.',
        'السباعية: «مفاعيلن» (//0/0/0)، «فاعلاتن» (/0//0/0)، «مستفعلن» (/0/0//0)، «مفاعلتن» (//0///0)، «متفاعلن» (///0//0)، «مفعولاتُ» (/0/0/0/)، و«فاع لاتن» و«مستفع لن» بوتد مفروق.',
        'والفرق بين «مستفعلن» و«مستفع لن»: الأولى وتدها مجموع (علن)، والثانية وتدها مفروق (تفعِ)، فيختلف ما يدخلهما من زحاف.'],
      fr: 'Dix pieds : deux de cinq lettres (faʿūlun, fāʿilun) et huit de sept (mafāʿīlun, fāʿilātun, mustafʿilun, mufāʿalatun, mutafāʿilun, mafʿūlātu, et les formes à watad disjoint fāʿi lātun, mustafʿi lun).',
      examples: [],
      quiz: [Q('ما رمز «فاعلاتن»؟', 'Schéma de fāʿilātun ?', ['/0//0/0', '//0/0/0', '/0/0//0', '///0//0'], 0, 'فا (/0) علا (//0) تن (/0).'),
        Q('كم تفعيلة خماسية؟', 'Combien de pieds de cinq lettres ?', ['اثنتان', 'ثلاث', 'أربع', 'واحدة'], 0, 'فعولن وفاعلن.'),
        Q('«///0//0» هي:', '« ///0//0 » est :', ['متفاعلن', 'مفاعلتن', 'مستفعلن', 'فاعلاتن'], 0, 'مُ تَ فا (///0) عِ لُنْ (//0).')] },
    { id: 'arud-5', subject: 'arud', title: 'أجزاء البيت', titleFr: 'Les parties du vers',
      body: ['البيت شطران: الصدر والعجز.',
        'العروض: آخر تفعيلة في الصدر. الضرب: آخر تفعيلة في العجز. الحشو: ما سوى العروض والضرب.',
        'البيت التام ما استوفى تفعيلات بحره، والمجزوء ما حُذفت عروضه وضربه، والمشطور ما حُذف نصفه، والمنهوك ما حُذف ثلثاه.',
        'التصريع: موافقة العروض للضرب وزناً وقافية، ويكثر في مطلع القصيدة. والتدوير: اشتراك الشطرين في كلمة واحدة.'],
      fr: 'Le vers a deux hémistiches (ṣadr, ʿajuz). ʿArūḍ = dernier pied du ṣadr ; ḍarb = dernier pied du ʿajuz ; ḥashw = le reste. Tāmm, majzūʾ, mashṭūr, manhūk. Taṣrīʿ : ʿarūḍ alignée sur le ḍarb (fréquent au premier vers). Tadwīr : un mot à cheval sur les deux hémistiches.',
      examples: ['maarri-2', 'abufiras-1'],
      quiz: [Q('آخر تفعيلة في العجز تُسمّى:', 'Le dernier pied du ʿajuz s\'appelle :', ['الضرب', 'العروض', 'الحشو', 'القافية'], 0, ''),
        Q('البيت الذي تشترك شطراه في كلمة:', 'Vers dont un mot chevauche les deux hémistiches :', ['المدوَّر', 'المصرَّع', 'المجزوء', 'المنهوك'], 0, ''),
        Q('المجزوء ما حُذف منه:', 'Le majzūʾ a perdu :', ['العروض والضرب', 'نصفه', 'ثلثاه', 'الحشو'], 0, '')] },
    { id: 'arud-6', subject: 'arud', title: 'الزحافات المفردة', titleFr: 'Les altérations simples (zihāf)',
      body: ['الزحاف تغيير يلحق ثواني الأسباب، ولا يلزم في القصيدة غالباً.',
        'الخبن: حذف الثاني الساكن (مستفعلن ← متفعلن = مفاعلن). الإضمار: تسكين الثاني المتحرك (متفاعلن ← متْفاعلن = مستفعلن). الوقص: حذف الثاني المتحرك (متفاعلن ← مفاعلن).',
        'الطي: حذف الرابع الساكن (مستفعلن ← مستعلن = مفتعلن). العصب: تسكين الخامس المتحرك (مفاعلتن ← مفاعلْتن = مفاعيلن). القبض: حذف الخامس الساكن (فعولن ← فعولُ). العقل: حذف الخامس المتحرك (مفاعلتن ← مفاعتن = مفاعلن). الكف: حذف السابع الساكن (مفاعيلن ← مفاعيلُ).'],
      fr: 'Le zihāf touche la seconde lettre d\'un sabab et n\'est pas obligatoire dans tout le poème. Khabn, iḍmār, waqṣ (2e lettre), ṭayy (4e), ʿaṣb, qabḍ, ʿaql (5e), kaff (7e).',
      examples: ['imru-1', 'antara-1'],
      quiz: [Q('حذف الخامس الساكن:', 'Suppression de la 5e quiescente :', ['القبض', 'الكف', 'الخبن', 'الطي'], 0, ''),
        Q('«متفاعلن» ← «مستفعلن» بـ:', 'mutafāʿilun → mustafʿilun par :', ['الإضمار', 'الوقص', 'العصب', 'الخبن'], 0, 'تسكين التاء (الثاني المتحرك).'),
        Q('«مفاعيلن» ← «مفاعيلُ» بـ:', 'mafāʿīlun → mafāʿīlu par :', ['الكف', 'القبض', 'العقل', 'الحذف'], 0, 'حذف النون (السابع الساكن).')] },
    { id: 'arud-7', subject: 'arud', title: 'الزحافات المزدوجة', titleFr: 'Les altérations doubles',
      body: ['الزحاف المزدوج اجتماع زحافين في تفعيلة واحدة.',
        'الخبل: الخبن مع الطي (مستفعلن ← متعلن = فعِلتن). الخزل: الإضمار مع الطي (متفاعلن ← متْفعلن = مفتعلن). الشكل: الخبن مع الكف (فاعلاتن ← فعِلاتُ). النقص: العصب مع الكف (مفاعلتن ← مفاعلْتُ = مفاعيلُ).',
        'وأكثرها مستقبح، فيُحسن بالمتعلم أن يتجنبها في نظمه.'],
      fr: 'Deux zihāf dans un même pied : khabl (khabn + ṭayy), khazl (iḍmār + ṭayy), shakl (khabn + kaff), naqṣ (ʿaṣb + kaff). Souvent peu appréciés.',
      examples: [],
      quiz: [Q('الخبن مع الطي:', 'khabn + ṭayy :', ['الخبل', 'الخزل', 'الشكل', 'النقص'], 0, ''),
        Q('«فاعلاتن» ← «فعِلاتُ» بـ:', 'fāʿilātun → faʿilātu par :', ['الشكل', 'الخبل', 'النقص', 'الكف'], 0, 'حذف الألف (الخبن) والنون (الكف).')] },
    { id: 'arud-8', subject: 'arud', title: 'العلل', titleFr: 'Les altérations finales (ʿilal)',
      body: ['العلة تغيير يلحق العروض والضرب، وإذا وردت في أول القصيدة لزمت في سائرها غالباً.',
        'علل النقص: الحذف (إسقاط السبب الخفيف الأخير: مفاعيلن ← مفاعي = فعولن)، القطف (الحذف مع العصب)، القطع (حذف ساكن الوتد المجموع وتسكين ما قبله: فاعلن ← فاعلْ)، القصر، البتر، الحذذ، الصلم، الوقف، الكشف.',
        'علل الزيادة: الترفيل (زيادة سبب خفيف)، التذييل (زيادة ساكن على الوتد)، التسبيغ (زيادة ساكن على السبب).',
        'وعلل تجري مجرى الزحاف في عدم اللزوم: التشعيث (فاعلاتن ← فالاتن = مفعولن)، والخرم في أول البيت.'],
      fr: 'La ʿilla touche ʿarūḍ et ḍarb et, une fois posée, se maintient dans le poème. Par réduction (ḥadhf, qaṭf, qaṭʿ, qaṣr, batr, ḥadhadh, ṣalm, waqf, kashf), par ajout (tarfīl, tadhyīl, tasbīgh) ; tashʿīth et kharm se comportent comme des zihāf.',
      examples: ['harith-1', 'shabbi-1'],
      quiz: [Q('زيادة سبب خفيف على ما آخره وتد مجموع:', 'Ajout d\'un sabab léger après un watad :', ['الترفيل', 'التذييل', 'التسبيغ', 'الحذف'], 0, ''),
        Q('«مفاعيلن» ← «فعولن» بـ:', 'mafāʿīlun → faʿūlun par :', ['الحذف', 'القطف', 'القصر', 'القبض'], 0, 'سقط السبب الخفيف «لن».'),
        Q('العلة الجارية مجرى الزحاف:', 'ʿIlla qui se comporte comme un zihāf :', ['التشعيث', 'القطع', 'الحذذ', 'التذييل'], 0, '')] },
    { id: 'arud-9', subject: 'arud', title: 'الدوائر العروضية', titleFr: 'Les cercles prosodiques',
      body: ['جمع الخليل البحور في خمس دوائر، يُستخرج من كل دائرة بحورها بتغيير موضع البدء:',
        'دائرة المختلف: الطويل والمديد والبسيط. دائرة المؤتلف: الوافر والكامل. دائرة المجتلب: الهزج والرجز والرمل.',
        'دائرة المشتبه: السريع والمنسرح والخفيف والمضارع والمقتضب والمجتث. دائرة المتفق: المتقارب، ويُلحق بها المتدارك.'],
      fr: 'Cinq cercles : Mukhtalif (ṭawīl, madīd, basīṭ), Muʾtalif (wāfir, kāmil), Mujtalab (hazaj, rajaz, ramal), Mushtabih (sarīʿ, munsariḥ, khafīf, muḍāriʿ, muqtaḍab, mujtathth), Muttafiq (mutaqārib, auquel on rattache le mutadārak).',
      examples: [],
      quiz: [Q('الوافر والكامل من دائرة:', 'Wāfir et kāmil appartiennent au cercle :', ['المؤتلف', 'المختلف', 'المجتلب', 'المتفق'], 0, ''),
        Q('أي البحور من دائرة المجتلب؟', 'Lequel appartient au Mujtalab ?', ['الرمل', 'الطويل', 'الخفيف', 'المتقارب'], 0, '')] },
    { id: 'arud-10', subject: 'arud', title: 'خطوات التقطيع', titleFr: 'Méthode de scansion',
      body: ['1. اضبط البيت بالشكل ضبطاً تاماً. 2. اكتبه كتابة عروضية. 3. ضع تحت كل متحرك (/) وتحت كل ساكن (0).',
        '4. قسّم الرموز على التفاعيل بحسب البحر الذي تظنه. 5. قارن كل تفعيلة بصورها الجائزة، وسمِّ ما دخلها من زحاف أو علة.',
        'وإذا لم يستقم التقسيم فابحث عن موضع الخلل: حرف زائد، أو حرف ناقص، أو ساكن في موضع متحرك.'],
      fr: '1. Vocaliser entièrement. 2. Écrire en graphie prosodique. 3. Noter / et 0. 4. Découper en pieds selon le mètre supposé. 5. Comparer chaque pied à ses formes admises et nommer l\'altération. Si le découpage échoue, localiser la faute.',
      examples: ['zuhayr-1'],
      quiz: [Q('أول خطوات التقطيع:', 'Première étape de la scansion :', ['ضبط البيت بالشكل', 'تقسيم التفاعيل', 'تسمية الزحاف', 'تحديد القافية'], 0, '')] },
    { id: 'qafiya-1', subject: 'qafiya', title: 'حدّ القافية', titleFr: 'Définition de la rime',
      body: ['القافية عند الخليل: من آخر حرف في البيت إلى أول ساكن يليه من قبله، مع حركة الحرف الذي قبل الساكن.',
        'فقد تكون بعض كلمة، أو كلمة، أو أكثر من كلمة.'],
      fr: 'Selon al-Khalīl, la rime va de la dernière lettre du vers jusqu\'à la première quiescente qui la précède, avec la voyelle de la lettre précédant cette quiescente.',
      examples: ['imru-1'],
      quiz: [Q('القافية عند الخليل تبدأ من:', 'Pour al-Khalīl, la rime commence :', ['المتحرك الذي قبل أول ساكن من آخر البيت', 'أول البيت', 'العروض', 'الكلمة الأخيرة دائماً'], 0, '')] },
    { id: 'qafiya-2', subject: 'qafiya', title: 'حروف القافية', titleFr: 'Les lettres de la rime',
      body: ['حروف القافية ستة: الروي، والوصل، والخروج، والردف، والتأسيس، والدخيل.',
        'الروي: الحرف الذي تُبنى عليه القصيدة وتُنسب إليه (لامية، ميمية...). الوصل: حرف مدّ ينشأ عن إشباع حركة الروي، أو هاء تليه. الخروج: حرف مدّ يلي هاء الوصل.',
        'الردف: حرف مدّ أو لين قبل الروي مباشرة. التأسيس: ألف بينها وبين الروي حرف واحد. الدخيل: الحرف المتحرك بين ألف التأسيس والروي.'],
      fr: 'Six lettres : rawī (lettre-pivot qui donne son nom au poème), waṣl (allongement ou hāʾ après le rawī), khurūj (allongement après le hāʾ du waṣl), ridf (voyelle longue juste avant le rawī), taʾsīs (alif séparé du rawī par une lettre), dakhīl (la lettre entre le taʾsīs et le rawī).',
      examples: ['abufiras-1'],
      quiz: [Q('الحرف الذي تُنسب إليه القصيدة:', 'Lettre qui donne son nom au poème :', ['الروي', 'الوصل', 'الردف', 'الدخيل'], 0, ''),
        Q('حرف مدّ قبل الروي مباشرة:', 'Voyelle longue juste avant le rawī :', ['الردف', 'التأسيس', 'الخروج', 'الوصل'], 0, '')] },
    { id: 'qafiya-3', subject: 'qafiya', title: 'أنواع القافية وحركاتها', titleFr: 'Types et voyelles de la rime',
      body: ['القافية المطلقة: ما كان رويّها متحركاً. والمقيدة: ما كان رويّها ساكناً.',
        'وباعتبار عدد المتحركات بين ساكنيها: المتكاوس (أربعة)، والمتراكب (ثلاثة)، والمتدارك (اثنان)، والمتواتر (واحد)، والمترادف (لا متحرك بينهما).',
        'وحركاتها: الرسّ، والإشباع، والحذو، والتوجيه، والمجرى (حركة الروي المطلق)، والنفاذ (حركة هاء الوصل).'],
      fr: 'Rime libre (rawī vocalisé) ou liée (rawī quiescent). Selon le nombre de mues entre ses deux quiescentes : mutakāwis, mutarākib, mutadārak, mutawātir, mutarādif. Ses voyelles : rass, ishbāʿ, ḥadhw, tawjīh, majrā, nafādh.',
      examples: ['shabbi-1', 'mutanabbi-3'],
      quiz: [Q('القافية التي رويّها ساكن:', 'Rime dont le rawī est quiescent :', ['المقيدة', 'المطلقة', 'المتواتر', 'المتكاوس'], 0, ''),
        Q('حركة الروي المطلق:', 'Voyelle du rawī libre :', ['المجرى', 'النفاذ', 'التوجيه', 'الحذو'], 0, '')] },
    { id: 'qafiya-4', subject: 'qafiya', title: 'عيوب القافية', titleFr: 'Défauts de la rime',
      body: ['الإيطاء: تكرار كلمة الروي بلفظها ومعناها في القصيدة قبل أن يفصل بينهما أبيات كثيرة. التضمين: تعلّق القافية بما بعدها.',
        'الإقواء: اختلاف حركة الروي بالضم والكسر. الإصراف: اختلافها بالفتح مع غيره.',
        'الإكفاء: اختلاف الروي بحروف متقاربة المخارج. الإجازة: اختلافه بحروف متباعدة المخارج. السناد: اختلاف ما يُراعى قبل الروي من الحروف والحركات.'],
      fr: 'Īṭāʾ (répétition du mot-rime), taḍmīn (rime dépendant du vers suivant), iqwāʾ (alternance u/i du rawī), iṣrāf (a avec une autre voyelle), ikfāʾ et ijāza (rawī différents, proches ou éloignés), sinād (désaccord avant le rawī).',
      examples: [],
      quiz: [Q('اختلاف حركة الروي بين الضم والكسر:', 'Alternance u/i du rawī :', ['الإقواء', 'الإصراف', 'الإكفاء', 'الإيطاء'], 0, ''),
        Q('تكرار كلمة الروي بلفظها ومعناها:', 'Répétition du mot-rime :', ['الإيطاء', 'التضمين', 'السناد', 'الإجازة'], 0, '')] }
  ];

  /* Programme des autres matières (contenu généré par l'IA sur demande, marqué « à vérifier ») */
  const S = (ar, fr) => ({ ar, fr });
  const SUBJECTS = [
    { id: 'arud', ar: 'العروض', fr: 'Prosodie', builtin: true },
    { id: 'qafiya', ar: 'القافية', fr: 'Rime', builtin: true },
    { id: 'nahw', ar: 'النحو', fr: 'Syntaxe', topics: [S('الكلام وأقسامه', 'La phrase et ses parties'), S('المعرب والمبني', 'Déclinable et indéclinable'), S('النكرة والمعرفة', 'Indéfini et défini'), S('المبتدأ والخبر', 'Sujet et prédicat'), S('كان وأخواتها', 'kāna et ses sœurs'), S('إنّ وأخواتها', 'inna et ses sœurs'), S('الفاعل ونائبه', 'L\'agent et son substitut'), S('المفاعيل', 'Les compléments'), S('الحال', 'Le ḥāl'), S('التمييز', 'Le tamyīz'), S('الاستثناء', 'L\'exception'), S('الإضافة وحروف الجر', 'Annexion et prépositions'), S('التوابع: النعت والعطف والتوكيد والبدل', 'Les appositifs'), S('النداء', 'Le vocatif'), S('أسلوب الشرط', 'La condition'), S('الممنوع من الصرف', 'Le diptote'), S('إعراب الفعل المضارع', 'Les modes de l\'inaccompli')] },
    { id: 'sarf', ar: 'الصرف', fr: 'Morphologie', topics: [S('الميزان الصرفي', 'Le schème'), S('المجرد والمزيد', 'Formes nues et augmentées'), S('الصحيح والمعتل', 'Verbes sains et faibles'), S('المشتقات', 'Les dérivés'), S('المصادر', 'Les noms d\'action'), S('جموع التكسير', 'Les pluriels brisés'), S('التصغير والنسب', 'Diminutif et relatif'), S('الإعلال والإبدال', 'Iʿlāl et ibdāl'), S('الإدغام', 'L\'assimilation')] },
    { id: 'balagha', ar: 'البلاغة', fr: 'Rhétorique', topics: [S('الفصاحة والبلاغة', 'Pureté et éloquence'), S('أقسام علوم البلاغة', 'Les trois sciences'), S('الأسلوب وأنواعه', 'Le style')] },
    { id: 'maani', ar: 'المعاني', fr: 'Science des significations', topics: [S('الخبر والإنشاء', 'Énoncé et énonciation'), S('التقديم والتأخير', 'Antéposition et postposition'), S('الذكر والحذف', 'Mention et ellipse'), S('القصر', 'La restriction'), S('الفصل والوصل', 'Disjonction et conjonction'), S('الإيجاز والإطناب والمساواة', 'Concision, prolixité, équilibre')] },
    { id: 'bayan', ar: 'البيان', fr: 'Science de l\'expression imagée', topics: [S('التشبيه: أركانه وأنواعه', 'La comparaison'), S('الحقيقة والمجاز', 'Sens propre et figuré'), S('الاستعارة', 'La métaphore'), S('المجاز المرسل والعقلي', 'Métonymie et trope rationnel'), S('الكناية', 'La kināya')] },
    { id: 'badi', ar: 'البديع', fr: 'Ornements', topics: [S('الطباق والمقابلة', 'Antithèse'), S('الجناس', 'Paronomase'), S('السجع', 'La prose rimée'), S('التورية', 'L\'équivoque'), S('ردّ العجز على الصدر', 'Le retour de la fin sur le début'), S('حسن التعليل', 'L\'étiologie fantaisiste'), S('المبالغة', 'L\'hyperbole')] },
    { id: 'ishtiqaq', ar: 'الاشتقاق', fr: 'Dérivation', topics: [S('الجذر والأصل', 'Racine et origine'), S('الاشتقاق الصغير والكبير والأكبر', 'Les trois dérivations'), S('أوزان المشتقات', 'Schèmes des dérivés')] },
    { id: 'muajam', ar: 'المعجم العربي', fr: 'Lexicographie', topics: [S('نظام الجذور', 'Le système des racines'), S('مدارس ترتيب المعاجم', 'Les classements des dictionnaires'), S('استعمال لسان العرب والقاموس المحيط', 'Utiliser Lisān al-ʿArab et le Qāmūs'), S('المعجم الشعري', 'Le lexique poétique')] }
  ];

  const THEMES = [['المدح', 'Panégyrique'], ['الرثاء', 'Élégie'], ['الغزل', 'Poésie amoureuse'], ['الحكمة', 'Sagesse'], ['الفخر', 'Fierté'], ['الوصف', 'Description'], ['الزهد', 'Ascèse'], ['الشوق', 'Nostalgie'], ['الحماسة', 'Héroïsme'], ['العتاب', 'Reproche']];

  root.DiwanContent = { METER_CONTENT, PROGRESSION, LESSONS, SUBJECTS, THEMES };
})(typeof self !== 'undefined' ? self : this);

