/*
 * mislakaParser.js — ניתוח קובצי XML של המסלקה הפנסיונית (ממשק אחזקות, מבנה אחיד 009).
 *
 * פונקציה טהורה: מקבלת [{ name, text }] ומחזירה את מבני הנתונים שהממשק מציג,
 * יחד עם דוח אבחון (report) שמפרט אילו קבצים/מוצרים דולגו ולמה.
 *
 * עקרון: קובץ פגום או מוצר לא נתמך לעולם לא מפילים את התהליך כולו —
 * הם מדולגים, נרשמים ב-report, וכל שאר הנתונים ממשיכים להיות מוצגים.
 *
 * עובד בדפדפן (window.MislakaParser) וב-Node (module.exports, לבדיקות).
 */
(function (root) {
  'use strict';

  /** קודי SUG-MUTZAR לפי XSD (1–10). קוד "2" מפוצל ל-2_1 (ותיקה) / 2_2 (חדשה). */
  const PRODUCT_NAMES = Object.freeze({
    '1': 'פוליסת ביטוח חיים משולב חיסכון',
    '2': 'קרן פנסיה',
    '2_1': 'קרן פנסיה ותיקה',
    '2_2': 'קרן פנסיה חדשה',
    '3': 'קופת גמל',
    '4': 'קרן השתלמות',
    '5': 'פוליסת חיסכון טהור',
    '6': 'פוליסת סיכון טהור (ריסק מוות ו/או פוליסת אכ"ע SA)',
    '7': 'ביטוח חיים משכנתא',
    '8': 'פוליסת סיכון טהור קולקטיב',
    '9': 'קופת גמל להשקעה',
    '10': 'חיסכון לכל ילד',
  });
  const SUPPORTED_CODES = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  const NIL_ATTRS = ['xsi:nil', 'p2:nil', 'p3:nil', 'p4:nil', 'p5:nil', 'p6:nil', 'p7:nil', 'p8:nil'];
  const MAX_FILE_BYTES = 50 * 1024 * 1024;

  /** [יתרה, צבירה ללא פרמיות, צבירה צפויה, קצבה צפויה, קצבת זקנה] לכל מוצר */
  function emptySums() {
    const sums = {};
    for (const key of ['1', '2', '2_1', '2_2', '3', '4', '5', '6', '7', '8', '9', '10']) sums[key] = [0, 0, 0, 0, 0];
    return sums;
  }

  /* ---------------- עזרי XML ---------------- */

  function cleanVal(val, def = null) {
    if (val === undefined || val === null || typeof val === 'object') return def;
    return val;
  }
  function first(parent, tag) {
    return (parent && parent.getElementsByTagName) ? parent.getElementsByTagName(tag)[0] || null : null;
  }
  function all(parent, tag) {
    return (parent && parent.getElementsByTagName) ? Array.from(parent.getElementsByTagName(tag)) : [];
  }
  function text(parent, tag) {
    const el = first(parent, tag);
    if (!el) return null;
    for (const attr of NIL_ATTRS) if (el.getAttribute && el.getAttribute(attr) === 'true') return null;
    return (el.textContent == null ? '' : String(el.textContent)).trim() || null;
  }
  function sliceDate8(v) {
    const s = cleanVal(v, null);
    if (!s) return null;
    return String(s).slice(6, 8) + '/' + String(s).slice(4, 6) + '/' + String(s).slice(0, 4);
  }
  function last9Digits(v) {
    const s = cleanVal(v, null);
    if (!s) return null;
    const digits = String(s).replace(/\D+/g, '');
    return digits ? digits.slice(-9) : null;
  }
  function toNumber(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }

  /** מחזיר Document או זורק שגיאה קריאה (XML לא תקין). */
  function parseXml(xmlText, DOMParserImpl) {
    const doc = new DOMParserImpl().parseFromString(xmlText, 'text/xml');
    if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length) {
      throw new MislakaFileError('הקובץ אינו XML תקין (ייתכן שהוא חתוך או פגום)');
    }
    return doc;
  }

  class MislakaFileError extends Error {}

  /* ---------------- הניתוח ---------------- */

  /**
   * @param {{name:string, text:string}[]} files
   * @param {{DOMParser?: any, now?: Date}} [options]
   */
  function parseMislakaFiles(files, options = {}) {
    const DOMParserImpl = options.DOMParser || root.DOMParser;
    const currentYear = (options.now || new Date()).getFullYear();

    const state = {
      personal: { shemPrati: '', shemMishpacha: '', misparCellulari: '', eMail: '', misparZihuyLakoach: '' },
      taarichLeyda: '',
      gil: '',
      taarichNechnut: '',
      gilPrishaValue: '',
      sums: emptySums(),
      pirteiHeshbon: [],
      sheabudIkulHalvaa: [],
      kodMaslulSet: new Set(),
    };
    const report = { totalFiles: files.length, processedFiles: [], skippedFiles: [], unsupportedProducts: [], warnings: [] };

    for (const file of files) {
      try {
        if (!file || typeof file.text !== 'string' || !file.text.trim()) throw new MislakaFileError('הקובץ ריק');
        if (file.text.length > MAX_FILE_BYTES) throw new MislakaFileError('הקובץ גדול מדי לעיבוד');
        const doc = parseXml(file.text, DOMParserImpl);
        const mimshak = first(doc, 'Mimshak');
        if (!mimshak) throw new MislakaFileError('אינו קובץ מסלקה (חסר רכיב Mimshak)');
        const yeshutYatzran = first(mimshak, 'YeshutYatzran');
        if (!yeshutYatzran) throw new MislakaFileError('חסרים פרטי יצרן (YeshutYatzran)');

        const provider = text(yeshutYatzran, 'SHEM-YATZRAN') || '';
        const products = all(first(yeshutYatzran, 'Mutzarim'), 'Mutzar');
        if (!products.length) {
          report.skippedFiles.push({ file: file.name, provider, reason: 'לא נמצאו מוצרים בקובץ' });
          continue;
        }

        let usedProducts = 0;
        for (const mutzar of products) {
          const outcome = parseProduct(mutzar, yeshutYatzran, state, currentYear);
          if (outcome.unsupported) {
            report.unsupportedProducts.push({ file: file.name, provider, code: outcome.code, reason: outcome.reason });
          } else {
            usedProducts++;
          }
        }
        if (usedProducts) report.processedFiles.push({ file: file.name, provider });
      } catch (err) {
        const reason = err instanceof MislakaFileError ? err.message : 'שגיאה לא צפויה בקריאת הקובץ';
        report.skippedFiles.push({ file: file && file.name, reason, detail: err && err.message });
      }
    }

    const pratimIshim = Object.assign({}, state.personal, { taarichLeyda: state.taarichLeyda, gil: state.gil });
    const accounts = state.pirteiHeshbon.filter(item => Number(item.totalChisachonV) > 0);
    const pitzuimData = [];
    for (const item of state.pirteiHeshbon) {
      if (item.yitrotKaspeyPizoyim && item.yitrotKaspeyPizoyim.length) pitzuimData.push(...item.yitrotKaspeyPizoyim);
    }

    return {
      pratimIshim,
      taarichLeyda: state.taarichLeyda,
      gil: state.gil,
      sumSugMutzar: state.sums,
      pirteiHeshbon: state.pirteiHeshbon,
      accounts,
      pathwaySummary: buildPathwaySummary(accounts),
      statusData: state.sheabudIkulHalvaa,
      pitzuimData,
      kodMaslulSet: state.kodMaslulSet,
      report,
    };
  }

  /** ניתוח רכיב Mutzar אחד. מחזיר {unsupported:true,...} במקום לזרוק כשהמוצר לא נתמך. */
  function parseProduct(mutzar, yeshutYatzran, state, currentYear) {
    const netuneiMutzar = first(mutzar, 'NetuneiMutzar');
    const sugMutzar = cleanVal(text(netuneiMutzar, 'SUG-MUTZAR'));
    if (!sugMutzar) return { unsupported: true, code: null, reason: 'סוג מוצר חסר בקובץ' };
    if (!SUPPORTED_CODES.has(sugMutzar)) return { unsupported: true, code: sugMutzar, reason: `סוג מוצר ${sugMutzar} אינו נתמך` };

    readPersonalDetails(first(netuneiMutzar, 'YeshutLakoach'), state, currentYear);

    // מעסיקים: "סוג-מספר-מפר-שם"
    const employers = all(netuneiMutzar, 'YeshutMaasik').map(m =>
      `${cleanVal(text(m, 'SUG-MEZAHE-MAASIK')) || ''}-${cleanVal(text(m, 'MISPAR-MEZAHE-MAASIK')) || ''}-` +
      `${cleanVal(text(m, 'MPR-MAASIK-BE-YATZRAN'))}-${cleanVal(text(m, 'SHEM-MAASIK')) || 'לא ידוע'}`);
    const employerList = Array.from(new Set(employers));

    let pensiaVatikaOHadasha = '';
    for (const heshbon of all(first(mutzar, 'HeshbonotOPolisot'), 'HeshbonOPolisa')) {
      if (sugMutzar === '2') pensiaVatikaOHadasha = cleanVal(text(heshbon, 'PENSIA-VATIKA-O-HADASHA'));
      parseAccount(heshbon, { sugMutzar, pensiaVatikaOHadasha, employerList }, state);
    }
    return { unsupported: false };
  }

  function readPersonalDetails(yeshutLakoach, state, currentYear) {
    const p = state.personal;
    const get = tag => cleanVal(yeshutLakoach ? text(yeshutLakoach, tag) : '');
    if (p.shemPrati === '') p.shemPrati = get('SHEM-PRATI');
    if (p.shemMishpacha === '') p.shemMishpacha = get('SHEM-MISHPACHA');
    if (p.misparCellulari === '') p.misparCellulari = get('MISPAR-CELLULARI') || '';
    if (p.eMail === '') p.eMail = get('E-MAIL') || '';
    if (p.misparZihuyLakoach === '') p.misparZihuyLakoach = last9Digits(get('MISPAR-ZIHUY-LAKOACH'));
    if (state.taarichLeyda === '' || state.taarichLeyda == null) {
      const birth = get('TAARICH-LEYDA');
      const birthYear = birth ? parseInt(String(birth).slice(0, 4), 10) : NaN;
      if (Number.isFinite(birthYear)) {
        state.taarichLeyda = birth;
        state.gil = currentYear - birthYear;
      }
    }
  }

  function parseAccount(heshbon, ctx, state) {
    const { sugMutzar, pensiaVatikaOHadasha, employerList } = ctx;
    const sums = state.sums;
    const balanceKey = sugMutzar !== '2' ? sugMutzar : (pensiaVatikaOHadasha === '1' ? '2_1' : '2_2');

    if (state.taarichNechnut === '') state.taarichNechnut = sliceDate8(cleanVal(text(heshbon, 'TAARICH-NECHONUT')));
    const statusPolisaOCheshbon = cleanVal(text(heshbon, 'STATUS-POLISA-O-CHESHBON'));
    const taarichHitztarfutMutzar = cleanVal(text(heshbon, 'TAARICH-HITZTARFUT-MUTZAR'));
    const shemMaslulHabituah = cleanVal(text(first(heshbon, 'MaslulBituach'), 'SHEM-MASLUL-HABITUAH')) || '';
    const sugPolisa = cleanVal(text(heshbon, 'SUG-POLISA'));
    const ksafimPturim = cleanVal(text(heshbon, 'TIKUN-190'));
    const allocations = all(heshbon, 'PirteiTaktziv');

    /* הפקדה אחרונה + יתרות לפי מוצר */
    let lastDeposit = [];
    for (const p of allocations) {
      const lastDepositBlock = first(p, 'PirteiHafkadaAchrona');
      if (statusPolisaOCheshbon === '1' && lastDepositBlock) {
        for (const d of all(lastDepositBlock, 'PerutPirteiHafkadaAchrona')) {
          const entry = {
            taarichHafkadHachrona: cleanVal(text(d, 'TAARICH-ERECH-HAFKADA')),
            sugHafkada: cleanVal(text(d, 'SUG-HAFKADA')),
            totalHafkadaHachrona: cleanVal(text(d, 'TOTAL-HAFKADA')),
          };
          if (!lastDeposit.length || Number(lastDeposit[0].taarichHafkadHachrona) < Number(entry.taarichHafkadHachrona)) {
            lastDeposit = [entry];
          }
        }
      }
      for (const y of all(first(first(p, 'BlockItrot'), 'Yitrot'), 'PerutYitrot')) {
        sums[balanceKey][0] = (sums[balanceKey][0] || 0) + parseFloat(cleanVal(text(y, 'TOTAL-ERKEI-PIDION')) || 0);
      }
    }

    /* יתרות לגיל פרישה (ביטוח חיים / פנסיה חדשה) */
    let mekademGilPrishaTzafuy = '';
    if (sugMutzar === '1' || (sugMutzar === '2' && pensiaVatikaOHadasha === '2')) {
      const retirement = first(heshbon, 'YitraLefiGilPrisha');
      if (retirement) {
        const kupa = first(first(retirement, 'Kupot'), 'Kupa');
        const num = tag => parseFloat(cleanVal(text(retirement, tag)) || 0);
        const key = sugMutzar === '2' ? '2_' + pensiaVatikaOHadasha : sugMutzar;
        sums[key][1] += num('TZVIRAT-CHISACHON-CHAZUYA-LELO-PREMIYOT');
        sums[key][2] += num('TOTAL-CHISACHON-MITZTABER-TZAFUY');
        sums[key][3] += num('KITZVAT-HODSHIT-TZFUYA');
        sums[key][4] += parseFloat(cleanVal(kupa ? text(kupa, 'SCHUM-KITZVAT-ZIKNA') : '') || 0);
        const gilPrisha = cleanVal(text(retirement, 'GIL-PRISHA')) || '';
        mekademGilPrishaTzafuy = cleanVal(text(retirement, 'MEKADEM-MOVTACH-LEPRISHA')) || '';
        if (!state.gilPrishaValue && gilPrisha) state.gilPrishaValue = gilPrisha;
      }
    }

    const misparPolisaOHeshbon = cleanVal(text(heshbon, 'MISPAR-POLISA-O-HESHBON'), 0);
    const shemTochnit = cleanVal(text(heshbon, 'SHEM-TOCHNIT'));
    const sheabud = first(heshbon, 'PerutShiabudIkul');
    const halvaa = first(heshbon, 'Halvaa');
    const tvia = first(heshbon, 'PirteyTvia');
    state.sheabudIkulHalvaa.push({
      sugMutzar,
      pensiaVatikaOHadasha,
      misparPolisaOHeshbon,
      hutalSHiabud: cleanVal(sheabud ? text(sheabud, 'HUTAL-SHIABUD') : ''),
      hutalIkul: cleanVal(sheabud ? text(sheabud, 'HUTAL-IKUL') : ''),
      yeshHalvaaBamutzar: cleanVal(halvaa ? text(halvaa, 'YESH-HALVAA-BAMUTZAR') : ''),
      yeshTvia: cleanVal(tvia ? text(tvia, 'YESH-TVIA') : ''),
    });

    /* רשומה לכל PirteiTaktziv */
    let shemMaasik = '';
    for (const p of allocations) {
      const employment = first(p, 'PirteiHaasaka');
      const pirteiHaasaka = [{
        kodChisuvSacharHeshbon: cleanVal(text(employment, 'KOD-CHISHUV-SACHAR-POLISA-O-HESHBON')) || 0,
        sacharPolisa: cleanVal(text(employment, 'SACHAR-POLISA')) || 0,
      }];
      const yitrotElement = first(first(p, 'BlockItrot'), 'Yitrot');
      const employerCode = cleanVal(text(first(p, 'PirteiOved'), 'MPR-MAASIK-BE-YATZRAN'));
      if (employerCode) {
        for (const e of employerList) {
          const parts = e.split('-');
          if (parts[2] === employerCode && Number(parts[0]) !== 6) { shemMaasik = parts[3]; break; }
          shemMaasik = 'לא ידוע';
        }
      }

      let yitratKaspeyTagmulimValue = 0;
      for (const n of all(yitrotElement, 'NesilutTag')) {
        yitratKaspeyTagmulimValue += parseFloat(cleanVal(text(n, 'YITRAT-KASPEY-TAGMULIM')) || 0);
      }

      const severance = parseSeverance(first(yitrotElement, 'YitrotShonot'), sugMutzar, misparPolisaOHeshbon);

      let totalChisachon = 0;
      for (const y of all(yitrotElement, 'PerutYitrot')) {
        totalChisachon += parseFloat(cleanVal(text(y, 'TOTAL-ERKEI-PIDION')) || 0);
      }

      const tracks = parseTracks(p, { sugMutzar, pensiaVatikaOHadasha, totalChisachon }, state.kodMaslulSet);

      const heshbonObj = {
        misparPolisaOHeshbon,
        statusPolisaOCheshbon,
        sugMutzar,
        shemTochnit,
        totalChisachon: totalChisachon.toLocaleString('he-IL', { maximumFractionDigits: 0 }) + 'שח',
        totalChisachonV: parseFloat(totalChisachon),
        mafyenMaslulim: tracks,
      };
      if (ksafimPturim) heshbonObj.ksafimPturim = ksafimPturim;
      if (sugPolisa) heshbonObj.sugPolisa = sugPolisa;
      if (mekademGilPrishaTzafuy) heshbonObj.mekademGilPrishaTzafuy = mekademGilPrishaTzafuy;
      if (taarichHitztarfutMutzar) heshbonObj.taarichHitztarfutMutzar = taarichHitztarfutMutzar;
      if (shemMaslulHabituah) heshbonObj.shemMaslulHabituah = shemMaslulHabituah;
      if (shemMaasik) heshbonObj.shemMaasik = shemMaasik;
      if (yitratKaspeyTagmulimValue > 0) heshbonObj.yitratKaspeyTagmulimValue = Math.round(yitratKaspeyTagmulimValue);
      if (severance) heshbonObj.yitrotKaspeyPizoyim = [severance];
      if (lastDeposit.length) heshbonObj.PirteiHafkadaAchrona = lastDeposit;
      heshbonObj.pirteiHaasaka = pirteiHaasaka;
      state.pirteiHeshbon.push(heshbonObj);
    }
  }

  const SEVERANCE_FIELDS = [
    ['pitzuimPturimMaavidimKodmim', 'TZVIRAT-PITZUIM-PTURIM-MAAVIDIM-KODMIM'],
    ['erechPidionPitzuimLeKitzbaMaavidimKodmim', 'ERECH-PIDION-PITZUIM-LEKITZBA-MAAVIDIM-KODMIM'],
    ['tzviratPitzuimMaavidimKodmimBeretzefKitzba', 'TZVIRAT-PITZUIM-MAAVIDIM-KODMIM-BERETZEF-KITZBA'],
    ['tzviratPitzuimMaavidimKodmimBeretzefZechuyot', 'TZVIRAT-PITZUIM-MAAVIDIM-KODMIM-BERETZEF-ZECHUYOT'],
    ['tzviratPitzuim31121999LeKitzba', 'TZVIRAT-PITZUIM-31-12-1999-LEKITZBA'],
    ['erechPidionPitzuimMaasikNochechi', 'ERECH-PIDION-PITZUIM-MAASIK-NOCHECHI'],
    ['erechPidionMarkivPitzuimLemasNochechi', 'ERECH-PIDION-MARKIV-PITZUIM-LEMAS-NOCHECHI'],
    ['erechPidionPitzuimMaavidimKodmimRetzefZehuyut', 'ERECH-PIDION-PITZUIM-MAAVIDIM-KODMIM-RETZEF-ZEHUYUT'],
    ['erechPidionPitzuimLeHonMaavidimKodmim', 'ERECH-PIDION-PITZUIM-LEHON-MAAVIDIM-KODMIM'],
    ['yitratPitzuimLeLoHitchashbenot', 'YITRAT-PITZUIM-LELO-HITCHASHBENOT'],
  ];

  /** יתרות פיצויים — מחזיר רשומה רק אם יש סכום חיובי כלשהו. */
  function parseSeverance(block, sugMutzar, misparPolisaOHeshbon) {
    if (!block) return null;
    const raw = {};
    let any = false;
    for (const [key, tag] of SEVERANCE_FIELDS) {
      raw[key] = cleanVal(text(block, tag)) || 0;
      if (raw[key] > 0) any = true;
    }
    if (!any) return null;
    const rec = { sugMutzar, misparPolisaOHeshbon };
    for (const [key] of SEVERANCE_FIELDS) rec[key] = parseFloat(raw[key]);
    rec.kayamRetzefPitzuimKitzba = cleanVal(text(block, 'KAYAM-RETZEF-PITZUIM-KITZBA')) || 0;
    rec.kayamRetzefPitzuimZechuyot = cleanVal(text(block, 'KAYAM-RETZEF-ZECHUYOT-PITZUIM')) || 0;
    return rec;
  }

  /** מסלולי השקעה בחשבון — מאוחדים לפי קוד מסלול. */
  function parseTracks(allocation, ctx, kodMaslulSet) {
    const { sugMutzar, pensiaVatikaOHadasha, totalChisachon } = ctx;
    let feeFromDeposit = 0, feeFromBalance = 0;
    const fees = all(first(first(allocation, 'PerutHotzaot'), 'MivneDmeiNihul'), 'PerutMivneDmeiNihul');
    for (const d of fees) {
      if (String(cleanVal(text(d, 'DMEI-NIHUL-ACHIDIM'))) !== '1') continue;   // רק דמי ניהול באחוזים
      const type = String(cleanVal(text(d, 'SUG-HOTZAA')) || 0);
      const rate = parseFloat(cleanVal(text(d, 'SHEUR-DMEI-NIHUL')) || '') || 0;
      if (type === '1') feeFromBalance = rate;
      else if (type === '2') feeFromDeposit = rate;
    }

    const byCode = new Map();
    for (const m of all(allocation, 'PerutMasluleiHashkaa')) {
      const code = cleanVal(text(m, 'KOD-MASLUL-HASHKAA')) || '';
      if (pensiaVatikaOHadasha !== '' && pensiaVatikaOHadasha !== 'null') kodMaslulSet.add(`${code}-${sugMutzar}-${pensiaVatikaOHadasha}`);
      else if (code !== '' && code !== 'null') kodMaslulSet.add(`${code}-${sugMutzar}-0`);
      const amount = parseFloat(cleanVal(text(m, 'SCHUM-TZVIRA-BAMASLUL')) || 0);
      if (amount == 0) continue; // eslint-disable-line eqeqeq
      if (byCode.has(code)) {
        const t = byCode.get(code);
        t.schumTzvira += amount;
        t.count += 1;
      } else if (totalChisachon > 0) {
        byCode.set(code, {
          kodMaslolHashkaa: code,
          shemMaslulHashkaa: cleanVal(text(m, 'SHEM-MASLUL-HASHKAA')) || '',
          schumTzvira: amount,
          sheurDmeyNihulHafkadMivne: feeFromDeposit || parseFloat(cleanVal(text(m, 'SHEUR-DMEI-NIHUL-HAFKADA-MIVNE')) || 0),
          sheurDmeyNihulHisachonMivne: feeFromBalance || parseFloat(cleanVal(text(m, 'SHEUR-DMEI-NIHUL-HISACHON-MIVNE')) || 0),
          tesuaNeto: cleanVal(text(m, 'TSUA-NETO')) || '',
          shiurAlotShnatitZpuiaLmslulHashkah: cleanVal(text(m, 'SHIUR-ALUT-SHNATIT-ZPUIA-LMSLUL-HASHKAH')) || '',
          kodSugMaslul: cleanVal(text(m, 'KOD-SUG-MASLUL')) || '',
          pensiaVatikaOHadasha,
          count: 1,
        });
      }
    }
    return Array.from(byCode.values());
  }

  /** סכום צבירה לפי (מוצר, שם מסלול) — לטבלת "סיכום לפי מסלול". */
  function buildPathwaySummary(accounts) {
    const summary = new Map();
    for (const acc of accounts) {
      for (const t of acc.mafyenMaslulim) {
        const key = `${acc.sugMutzar}__${t.shemMaslulHashkaa}`;
        if (!summary.has(key)) summary.set(key, { sugMutzar: acc.sugMutzar, shemMaslulHashkaa: t.shemMaslulHashkaa, totalSchumTzvira: 0 });
        summary.get(key).totalSchumTzvira += t.schumTzvira || 0;
      }
    }
    return Array.from(summary.values()).map(item => Object.assign(item, { sugMutzar: PRODUCT_NAMES[item.sugMutzar] }));
  }

  /** קריאת File (דפדפן) כטקסט, עם הגבלת זמן כדי שקובץ תקוע לא יתקע את הממשק. */
  function readFileAsText(file, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const timer = setTimeout(() => { reader.abort(); reject(new MislakaFileError('קריאת הקובץ ארכה זמן רב מדי')); }, timeoutMs);
      reader.onload = e => { clearTimeout(timer); resolve(e.target.result); };
      reader.onerror = () => { clearTimeout(timer); reject(new MislakaFileError('לא ניתן לקרוא את הקובץ')); };
      reader.readAsText(file);
    });
  }

  const api = { parseMislakaFiles, readFileAsText, PRODUCT_NAMES, SUPPORTED_CODES, MislakaFileError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MislakaParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
