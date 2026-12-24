(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  // --- Global App State ---
  let DRUG_INDEX = [];
  let META = null;
  let TOPICS = [];
  const SHARD_CACHE = {};

  // Patient Parameters (Adult >= 18 yr)
  const pt = {
    age: 65,
    sex: "M",
    weight: 70,
    height: 170,
    scr: 1.0,
    liver: "normal",
    dialysis: "none",
    preg: false,
  };

  // Formulary Filters
  let activeAtc1 = "ALL";
  let activeAtcPrefix = null;
  let activeAtcLabel = "";
  const activeFlags = new Set();
  let activeRoute = "";
  let drugQuery = "";
  let drugSort = "name";
  let drugPage = 1;
  const PAGE_SIZE = 48;

  // Topics Filters
  let activeTopicCat = "全部";
  let topicQuery = "";
  let topicPage = 1;
  const TOPIC_PAGE_SIZE = 36;

  // Favorites, Compare & Persistent ZH Translation Cache
  let favorites = new Set();
  let compareList = [];
  let zhCache = {};
  try {
    const f = JSON.parse(localStorage.getItem("cpa_adult_favs") || "[]");
    if (Array.isArray(f)) favorites = new Set(f);
    const c = JSON.parse(localStorage.getItem("cpa_adult_cmp") || "[]");
    if (Array.isArray(c)) compareList = c.slice(0, 3);
    const zc = JSON.parse(localStorage.getItem("cpa_zh_cache_v2") || "{}");
    if (zc && typeof zc === "object") zhCache = zc;
  } catch (_) {}

  // Modal & Language State ('zh' | 'en' | 'bi')
  let currentModalDrug = null;
  let currentModalTopic = null;
  let modalSectionFilter = "all";
  let displayLang = "zh";
  let activeRawPdfPath = "";
  try {
    const sl = localStorage.getItem("cpa_formulary_lang");
    if (sl === "zh" || sl === "en" || sl === "bi") displayLang = sl;
  } catch (_) {}

  const EXTRA_SECTIONS = [
    { key: "indications", icon: "🎯", title: "核准適應症與非核准用途 (Indications)", cls: "ok", short: "適應症" },
    { key: "adverse_effects", icon: "🩺", title: "不良反應 (Adverse Effects)", cls: "", short: "不良反應" },
    { key: "interactions", icon: "🔄", title: "藥物交互作用與代謝 (Drug Interactions & CYP)", cls: "", short: "交互作用" },
    { key: "pregnancy_lactation", icon: "🤱", title: "懷孕與哺乳安全 (Pregnancy & Lactation)", cls: "preg", short: "孕哺安全" },
    { key: "administration", icon: "💉", title: "給藥途徑、稀釋與調配 (Administration)", cls: "", short: "給藥調配" },
    { key: "monitoring", icon: "📊", title: "臨床監測與 TDM 指標 (Monitoring)", cls: "ok", short: "監測/TDM" },
    { key: "moa_pk", icon: "🧬", title: "藥理機轉與藥動學 (MOA & Pharmacokinetics)", cls: "", short: "機轉/PK" },
  ];

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --- Fast Built-in Clinical Glossary Fallback + Full-Sentence Live ZH-TW Translator ---
  const QUICK_ZH_RULES = [
    [/\bRenal impairment\b/gi, "腎功能不全"],
    [/\bAugmented renal clearance\b/gi, "腎臟廓清率亢進 (ARC)"],
    [/\bHepatic impairment\b/gi, "肝功能不全"],
    [/\bOlder adults?\b/gi, "高齡成人"],
    [/\bHemodialysis\b/gi, "血液透析 (HD)"],
    [/\bPeritoneal dialysis\b/gi, "腹膜透析 (PD)"],
    [/\bContinuous renal replacement therapy\b/gi, "連續性腎臟替代療法 (CRRT)"],
    [/\bProlonged intermittent renal replacement therapy\b/gi, "延長間歇性腎臟替代療法 (PIRRT)"],
    [/\bDialysis\b/gi, "透析治療"],
    [/\bObesity\b/gi, "肥胖族群"],
    [/\bContraindicated\b/gi, "絕對禁忌"],
    [/\bBoxed Warning\b/gi, "黑框警訊"],
    [/\bInitial(?:ly)?,\s*/gi, "起始劑量："],
    [/\bMaintenance(?: dose)?,\s*/gi, "維持劑量："],
    [/\bonce daily\b/gi, "每日一次 (QD)"],
    [/\btwice daily\b/gi, "每日兩次 (BID)"],
    [/\b(?:three|3) times (?:a day|daily)\b/gi, "每日三次 (TID)"],
    [/\b(?:four|4) times (?:a day|daily)\b/gi, "每日四次 (QID)"],
    [/\bevery (\d+)\s*(?:to|–|-)\s*(\d+)\s*hours?\b/gi, "每 $1–$2 小時一次"],
    [/\bevery (\d+)\s*hours?\b/gi, "每 $1 小時一次 (Q$1H)"],
    [/\borally\b/gi, "口服"],
    [/\bintravenously\b/gi, "靜脈注射"],
  ];

  function hashKey(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h) ^ str.charCodeAt(i);
    return (h >>> 0).toString(36) + "_" + str.length;
  }

  function quickZhFallback(raw) {
    let t = String(raw || "");
    for (const [rx, rep] of QUICK_ZH_RULES) t = t.replace(rx, rep);
    return t;
  }

  function getCachedZh(raw) {
    if (!raw) return "";
    if (!/[a-zA-Z]{3,}/.test(raw)) return raw;
    const k = hashKey(raw);
    return zhCache[k] || null;
  }

  function saveZhCache() {
    try {
      const keys = Object.keys(zhCache);
      if (keys.length > 2500) {
        // Evict oldest 600 entries to stay well within localStorage quota
        for (let i = 0; i < 600; i++) delete zhCache[keys[i]];
      }
      localStorage.setItem("cpa_zh_cache_v2", JSON.stringify(zhCache));
    } catch (_) {}
  }

  // Common clinical drug names to ALWAYS keep in English (never mistranslate to 阿利沙巴 / 華法林 / etc.)
  const COMMON_DRUGS_EN = [
    "Apixaban", "Rivaroxaban", "Dabigatran", "Edoxaban", "Warfarin", "Heparin", "Enoxaparin", "Fondaparinux", "Argatroban", "Bivalirudin",
    "Aspirin", "Clopidogrel", "Prasugrel", "Ticagrelor", "Cangrelor", "Cilostazol",
    "Vancomycin", "Teicoplanin", "Linezolid", "Daptomycin", "Piperacillin-tazobactam", "Piperacillin", "Tazobactam",
    "Cefepime", "Ceftriaxone", "Cefazolin", "Ceftazidime", "Meropenem", "Imipenem", "Ertapenem", "Aztreonam",
    "Gentamicin", "Tobramycin", "Amikacin", "Levofloxacin", "Ciprofloxacin", "Moxifloxacin", "Azithromycin", "Clarithromycin",
    "Amphotericin B", "Fluconazole", "Voriconazole", "Posaconazole", "Isavuconazole", "Caspofungin", "Micafungin", "Anidulafungin",
    "Metformin", "Insulin", "Empagliflozin", "Dapagliflozin", "Canagliflozin", "Semaglutide", "Tirzepatide", "Liraglutide", "Sitagliptin", "Linagliptin", "Glimepiride", "Pioglitazone",
    "Spironolactone", "Eplerenone", "Finerenone", "Furosemide", "Torsemide", "Bumetanide", "Hydrochlorothiazide", "Chlorthalidone", "Metolazone",
    "Lisinopril", "Enalapril", "Ramipril", "Captopril", "Losartan", "Valsartan", "Candesartan", "Irbesartan", "Sacubitril",
    "Amlodipine", "Nifedipine", "Nicardipine", "Diltiazem", "Verapamil", "Metoprolol", "Carvedilol", "Bisoprolol", "Propranolol", "Esmolol", "Labetalol",
    "Amiodarone", "Digoxin", "Lidocaine", "Flecainide", "Propafenone", "Sotalol", "Dofetilide", "Adenosine", "Atropine",
    "Atorvastatin", "Rosuvastatin", "Simvastatin", "Pravastatin", "Ezetimibe", "Fenofibrate", "Evolocumab", "Alirocumab",
    "Acetaminophen", "Paracetamol", "Ibuprofen", "Naproxen", "Ketorolac", "Celecoxib", "Diclofenac", "Indomethacin", "Meloxicam",
    "Morphine", "Fentanyl", "Hydromorphone", "Oxycodone", "Tramadol", "Methadone", "Naloxone", "Propofol", "Midazolam", "Lorazepam", "Diazepam", "Dexmedetomidine", "Ketamine", "Etomidate", "Rocuronium", "Cisatracurium",
    "Phenytoin", "Fosphenytoin", "Levetiracetam", "Valproate", "Valproic acid", "Carbamazepine", "Lamotrigine", "Lacosamide", "Phenobarbital", "Topiramate", "Gabapentin", "Pregabalin",
    "Lithium", "Clozapine", "Olanzapine", "Quetiapine", "Risperidone", "Haloperidol", "Sertraline", "Fluoxetine", "Escitalopram", "Venlafaxine", "Duloxetine", "Bupropion",
    "Prednisone", "Prednisolone", "Methylprednisolone", "Hydrocortisone", "Dexamethasone", "Fludrocortisone",
    "Omeprazole", "Esomeprazole", "Pantoprazole", "Lansoprazole", "Rabeprazole", "Famotidine", "Sucralfate", "Octreotide", "Lactulose", "Rifaximin",
    "Methotrexate", "Tacrolimus", "Cyclosporine", "Mycophenolate", "Sirolimus", "Everolimus", "Azathioprine", "Cyclophosphamide", "Allopurinol", "Febuxostat", "Colchicine",
    "Norepinephrine", "Epinephrine", "Vasopressin", "Dopamine", "Dobutamine", "Milrinone", "Phenylephrine", "Nitroglycerin", "Nitroprusside",
  ];
  const COMMON_DRUGS_RX = new RegExp(`\\b(?:${COMMON_DRUGS_EN.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");

  function trimCompleteSentence(text, maxLen) {
    const t = String(text || "").trim();
    if (t.length <= maxLen) return t;
    const sub = t.slice(0, maxLen);
    const matches = [...sub.matchAll(/[.。!?;；\n](?:\s|$)/g)];
    if (matches.length && matches[matches.length - 1].index > maxLen * 0.45) {
      return sub.slice(0, matches[matches.length - 1].index + 1).trim();
    }
    return sub.replace(/\s+\S*$/, "").trim() + "。";
  }

  // Protect clinical numbers, units, abbreviations, AND English drug names with Google-Translate-safe tokens (QZX00Q)
  function protectClinicalTokens(text, extraDrugNames = []) {
    const tokens = [];
    const addTok = (m) => {
      const idx = tokens.length;
      tokens.push(m);
      return ` QZX${String(idx).padStart(2, "0")}Q `;
    };
    let masked = String(text)
      .replace(/\bm\s*\(\s*2\s*\)/gi, "m²")
      .replace(/(\b1\.73\s*|\b\/)m2\b/gi, "$1m²")
      .replace(/\s*\(\s*Ref(?:erences?)?(?:\s*[\d,\s–-]+)?\s*\)/gi, "");

    // 1. Protect extra drug names (current monograph drug name etc.)
    const cleanExtras = extraDrugNames.filter((n) => n && n.length >= 4);
    if (cleanExtras.length) {
      const rxExtra = new RegExp(`\\b(?:${cleanExtras.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
      masked = masked.replace(rxExtra, (m) => addTok(m));
    }
    // 2. Protect common clinical drug names
    masked = masked.replace(COMMON_DRUGS_RX, (m) => addTok(m));
    // 3. Protect dosing numbers, units, and clinical abbreviations
    masked = masked.replace(
      /(\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min))?|mcg\/kg(?:\/(?:min|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min|m²|m2))?|mcg(?:\/(?:day|dose|min|hr))?|g(?:\/(?:day|dose))?|mL\/min(?:\/1\.73\s*m²)?|mEq\/L|mmol\/L|ng\*hr\/mL|ng·hr\/mL|IU|%|units?)\b|\b1\.73\s*m²\b|\b(?:CrCl|eGFR|GFR|SCr|Child-Pugh|AUC\/MIC|AUC0-\d+|AUC|HbA1c|PTH|HD|PD|CAPD|CRRT|PIRRT|IV|IM|PO|SubQ|SUBQ|Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|PRN|INR|aPTT|PT|CBC|ANC|anti-Xa|QTc|NSAIDs?|DOACs?|ACEi|ARB)\b)/g,
      (m) => addTok(m)
    );
    return { masked, tokens };
  }

  function restoreClinicalTokens(text, tokens) {
    let out = String(text || "").replace(/\s*QZX\s*(\d{2,3})\s*Q\s*/gi, (_, idx) => {
      const val = tokens[Number(idx)];
      return val !== undefined ? ` ${val} ` : "";
    });
    // Strip any leftover Chinese "(參考文獻)" or citation lists
    out = out.replace(/\s*[（(]\s*參考文獻[^）)]*[）)]/g, "");
    out = out.replace(/\bm\s*\(\s*2\s*\)/gi, "m²");
    out = out.replace(/\s{2,}/g, " ").replace(/\s+([，。；：、）)])/g, "$1").trim();
    return out;
  }

  async function translateBatchToZh(strings, extraDrugNames = []) {
    const todo = [];
    const seen = new Set();
    for (const s of strings) {
      if (!s || !/[a-zA-Z]{3,}/.test(s)) continue;
      const k = hashKey(s);
      if (zhCache[k] || seen.has(k)) continue;
      seen.add(k);
      todo.push({ key: k, raw: s });
    }
    if (!todo.length) return false;

    const SEP = "\n@@@\n";
    let chunk = [];
    let chunkLen = 0;
    const batches = [];
    for (const item of todo) {
      const capped = trimCompleteSentence(item.raw, 1300);
      if (chunkLen + capped.length > 1500 && chunk.length) {
        batches.push(chunk);
        chunk = [];
        chunkLen = 0;
      }
      chunk.push({ ...item, text: capped });
      chunkLen += capped.length + SEP.length;
    }
    if (chunk.length) batches.push(chunk);

    let updated = false;
    await Promise.all(
      batches.slice(0, 10).map(async (b) => {
        try {
          const joined = b.map((x) => x.text).join(SEP);
          const { masked, tokens } = protectClinicalTokens(joined, extraDrugNames);
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(masked)}`;
          const res = await fetch(url);
          if (!res.ok) return;
          const json = await res.json();
          const fullZh = (json[0] || []).map((seg) => seg[0] || "").join("");
          const restored = restoreClinicalTokens(fullZh, tokens);
          const parts = restored.split(/\s*@@@\s*/);
          if (parts.length === b.length) {
            for (let i = 0; i < b.length; i++) {
              zhCache[b[i].key] = parts[i].trim();
            }
            updated = true;
          } else {
            for (const item of b) {
              const { masked: m1, tokens: t1 } = protectClinicalTokens(item.text, extraDrugNames);
              const r1 = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(m1)}`);
              if (!r1.ok) continue;
              const j1 = await r1.json();
              const z1 = restoreClinicalTokens((j1[0] || []).map((seg) => seg[0] || "").join(""), t1);
              if (z1.trim()) {
                zhCache[item.key] = z1.trim();
                updated = true;
              }
            }
          }
        } catch (_) {}
      })
    );
    if (updated) saveZhCache();
    return updated;
  }

  function getLocalizedRaw(raw, lang = displayLang) {
    if (!raw) return "";
    if (lang === "en") return raw;
    return getCachedZh(raw) || quickZhFallback(raw);
  }

  // Clinical Syntax Highlighter (Pediatric Hub Style — rich bold/color/chips so text is scannable!)
  function highlightClinicalText(raw) {
    if (!raw) return "";
    let h = escapeHtml(String(raw).replace(/\bm\s*\(\s*2\s*\)/gi, "m²").replace(/\s*[（(]\s*參考文獻[^）)]*[）)]/g, ""));

    // Bold lead-in topic phrases before colon
    h = h.replace(/(^|\n)([^。；\n<>]{2,32}[：:])(\s*)/g, '$1<span class="lead-term">$2</span>$3');

    // Critical safety / red flags (Red bold pill)
    h = h.replace(
      /(絕對禁忌|禁用於|禁用|切勿超過|切勿使用|切勿|黑框警訊|危及生命|致命|避免使用|謹慎使用|過早停用|立即停藥|休克|出血風險|血栓事件|嚴重腎功能不全|嚴重肝功能不全|腎毒性|肝毒性|耳毒性|過敏性休克|乳酸中毒|橫紋肌溶解|血清素症候群|\b(?:contraindicated|black box|boxed warning|life-threatening|fatal|anaphylaxis|extravasation|necrosis|torsades de pointes|QT prolongation|serotonin syndrome|lactic acidosis|rhabdomyolysis|hepatotoxicity|nephrotoxicity|avoid use|do not use|not interchangeable|bleeding risk|thrombotic events?)\b)/gi,
      '<span class="hl-danger">$1</span>'
    );
    // Strong recommendations / first-line / goals (Green bold pill)
    h = h.replace(
      /(首選|第一線|強烈建議|黃金標準|治療目標|最佳劑量|血糖控制|達標|實證建議|\b(?:Strong recommendation|first-line|drug of choice|preferred|gold standard|FDA[- ]approved)\b)/gi,
      '<span class="hl-strong">$1</span>'
    );
    // Dosing numbers, lab cutoffs, units, frequencies (Blue bold chip)
    h = h.replace(
      /([<>≤≥]\s*\d+(?:\.\d+)?\s*(?:mL\/min(?:\/1\.73\s*m²)?|mg\/dL|mEq\/L|mmol\/L|g\/dL|mcg\/mL|%|歲|小時|天)|\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min))?|mcg\/kg(?:\/(?:min|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min|m²))?|mcg(?:\/(?:day|dose|min|hr))?|g(?:\/(?:day|dose))?|grams?|mL\/min(?:\/1\.73\s*m²)?|mEq\/L|mmol\/L|ng\*hr\/mL|IU|%|units?|倍)\b|\b1\.73\s*m²\b|\b\d+(?:–|-)\d+\s*(?:小時|分鐘|天|週|歲)|\b每(?:日|天|週)\s*(?:一|二|兩|三|四|\d+)\s*次|\b每\s*\d+(?:–|-)?\d*\s*(?:小時|天|週))/gi,
      '<span class="dose-chip">$1</span>'
    );
    h = h.replace(
      /(\b(?:Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|QD|PRN|MAX(?:IMUM)?\s*(?:daily|single)?\s*(?:dose)?:?\s*\d+(?:,\d+)?(?:\.\d+)?\s*(?:mg|mcg|g|mL|units?)?(?:\/(?:day|dose))?)\b)/gi,
      '<span class="dose-chip">$1</span>'
    );
    // Routes (Teal chip)
    h = h.replace(
      /\b(IV|IM|PO|SubQ|SUBQ|Intravenous|Intramuscular|Subcutaneous|Oral|Topical|Ophthalmic|Inhalation|Intranasal)\b/g,
      '<span class="route-chip">$1</span>'
    );
    // Key diagnostic markers, symptoms, and organ conditions (Indigo highlight)
    h = h.replace(
      /(高血鈣|高鈣血症|低血鈣|高血鉀|低血鉀|低血鈉|骨密度低|骨質疏鬆症?|骨折|腎結石|副甲狀腺素|原發性副甲狀腺功能亢進症?|多尿|多飲|便秘|厭食|嘔吐|心房顫動|心房撲動|末期腎病|間歇性血液透析|血液透析|腹膜透析|肝硬化|貧血|血小板低下|肝功能檢查|血清肌酸酐|\b(?:CrCl|eGFR|GFR|SCr|Child-Pugh|INR|aPTT|PT|anti-Xa|AUC\/MIC|AUC0-\d+|AUC|HbA1c|PTH|QTc|ALT|AST|CBC|ANC|HD|CRRT|CAPD|PIRRT|PD)\b)/g,
      '<span class="hl-diag">$1</span>'
    );
    return h;
  }

  function renderRichBulletCards(rawText, lang = displayLang) {
    const text = lang === "en" ? rawText : getLocalizedRaw(rawText, "zh");
    const items = String(text || "")
      .split(/\n+|(?=[●⚬•])/)
      .map((s) => s.replace(/^[●⚬•\-]\s*/, "").trim())
      .filter((s) => s.length >= 6);
    if (!items.length) return `<div class="source-text">${renderLocalizedBlock(rawText, lang)}</div>`;
    if (lang === "bi") {
      return renderLocalizedBlock(rawText, "bi");
    }
    return `<ul class="bullet-list">${items.map((it) => `<li>${highlightClinicalText(it)}</li>`).join("")}</ul>`;
  }

  function renderLocalizedBlock(raw, lang = displayLang) {
    if (!raw) return "";
    if (lang === "en") return highlightClinicalText(raw);
    if (lang === "zh") return highlightClinicalText(getLocalizedRaw(raw, "zh"));
    return `
      <div class="bilingual-grid">
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇹🇼 繁體中文對照</div>
          <div>${highlightClinicalText(getLocalizedRaw(raw, "zh"))}</div>
        </div>
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇺🇸 English 原文</div>
          <div>${highlightClinicalText(raw)}</div>
        </div>
      </div>
    `;
  }

  function sourceBadgeHtml(src) {
    if (src === "UpToDate") return '<span class="badge badge-info">UpToDate</span>';
    if (src === "DynaMed") return '<span class="badge badge-ok">DynaMed</span>';
    if (src === "Micromedex") return '<span class="badge badge-violet">Micromedex</span>';
    return `<span class="badge badge-cat">${escapeHtml(src)}</span>`;
  }

  // --- Theme ---
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("cpa_formulary_theme", theme); } catch (_) {}
    $("btnTheme").textContent = theme === "dark" ? "☀️ 明亮模式" : "🌙 深色模式";
  }
  function initTheme() {
    let saved = "light";
    try { saved = localStorage.getItem("cpa_formulary_theme") || "light"; } catch (_) {}
    applyTheme(saved);
    $("btnTheme").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
  }

  // --- Adult Renal / Body Size Calculations ---
  function calcAdultMetrics() {
    const age = Math.max(18, Number(pt.age) || 65);
    const w = Math.max(30, Number(pt.weight) || 70);
    const h = Math.max(120, Number(pt.height) || 170);
    const scr = Math.max(0.2, Number(pt.scr) || 1.0);
    const isF = pt.sex === "F";

    const heightIn = h / 2.54;
    const ibw = Math.max(35, (isF ? 45.5 : 50) + 2.3 * Math.max(0, heightIn - 60));
    const adjbw = ibw + 0.4 * (w - ibw);
    const bmi = w / ((h / 100) * (h / 100));
    const bsa = Math.sqrt((h * w) / 3600);

    let cgWeight = w;
    let cgWeightLbl = "ABW";
    if (w > ibw * 1.2) {
      cgWeight = adjbw;
      cgWeightLbl = "AdjBW";
    } else if (w >= ibw) {
      cgWeight = ibw;
      cgWeightLbl = "IBW";
    }
    const crcl = ((140 - age) * cgWeight) / (72 * scr) * (isF ? 0.85 : 1.0);

    const kappa = isF ? 0.7 : 0.9;
    const alpha = isF ? -0.241 : -0.302;
    const ratio = scr / kappa;
    const egfr =
      142 *
      Math.pow(Math.min(ratio, 1), alpha) *
      Math.pow(Math.max(ratio, 1), -1.2) *
      Math.pow(0.9938, age) *
      (isF ? 1.012 : 1.0);

    return { age, w, h, scr, isF, ibw, adjbw, bmi, bsa, crcl, egfr, cgWeightLbl, liver: pt.liver, dialysis: pt.dialysis, preg: pt.preg };
  }

  // --- Smart Patient-to-Adjustment Row Matcher ---
  function matchAdjRowToPatient(row, m) {
    const text = `${row.cond} ${row.action}`.toLowerCase();
    const cond = row.cond.toLowerCase();
    const reasons = [];

    // 1. Dialysis exact match
    if (m.dialysis !== "none") {
      if (m.dialysis === "HD" && /\b(?:hemodialysis|hd\b|dialysis)\b/.test(cond)) reasons.push("血液透析 (HD)");
      if (m.dialysis === "PD" && /\b(?:peritoneal|capd|pd\b|dialysis)\b/.test(cond)) reasons.push("腹膜透析 (PD)");
      if (m.dialysis === "CRRT" && /\b(?:crrt|continuous renal replacement|pirrt)\b/.test(cond)) reasons.push("CRRT 連續透析");
    }

    // 2. Renal CrCl / eGFR numeric range match
    if (row.cat === "renal" && m.dialysis === "none") {
      const val = m.crcl;
      let matchedNumeric = false;
      // Range: "30 to 59", "15-29", "30–50"
      const rM = text.match(/(?:crcl|egfr|gfr)[^.\n]{0,20}?(\d{1,3})\s*(?:to|–|-)\s*(\d{1,3})/i);
      if (rM) {
        const lo = Number(rM[1]), hi = Number(rM[2]);
        if (val >= lo && val <= hi) {
          reasons.push(`CrCl ${fmt(val, 0)} 落於 ${lo}–${hi} mL/min`);
          matchedNumeric = true;
        }
      }
      // Less than: "< 30", "less than 30", "<= 30", "≤30"
      const ltM = text.match(/(?:crcl|egfr|gfr)[^.\n]{0,18}?(?:<=?|≤|less than|below)\s*(\d{1,3})/i);
      if (!matchedNumeric && ltM) {
        const th = Number(ltM[1]);
        if (val <= th) {
          reasons.push(`CrCl ${fmt(val, 0)} ≤ ${th} mL/min`);
          matchedNumeric = true;
        }
      }
      // Greater than: ">= 130", "130 mL/min or greater"
      const gtM = text.match(/(?:crcl|egfr|gfr)[^.\n]{0,18}?(?:>=?|≥|greater than)\s*(\d{1,3})|(\d{2,3})\s*ml\/min\s*or\s*greater/i);
      if (!matchedNumeric && gtM) {
        const th = Number(gtM[1] || gtM[2]);
        if (val >= th && th >= 120) {
          reasons.push(`ARC 高廓清率 (CrCl ${fmt(val, 0)} ≥ ${th})`);
          matchedNumeric = true;
        }
      }
      // General renal impairment row if CrCl < 60 and no specific numeric range contradicted it
      if (!matchedNumeric && val < 60 && /renal impairment|kidney impairment/.test(cond) && !/dialysis|hemodialysis|crrt|peritoneal|augmented/.test(cond)) {
        if (!rM && !ltM && !gtM) {
          reasons.push(`CrCl ${fmt(val, 0)} mL/min（腎功能不全）`);
        }
      }
    }

    // 3. Hepatic match
    if (row.cat === "hepatic" && m.liver !== "normal") {
      if (new RegExp(`child[- ]?pugh[^.\\n]{0,15}\\b${m.liver}\\b`, "i").test(text)) {
        reasons.push(`Child-Pugh ${m.liver}`);
      } else if (/hepatic|cirrhosis|liver/.test(cond)) {
        reasons.push(`肝功能 Child-Pugh ${m.liver}`);
      }
    }

    // 4. Geriatric / Obesity match
    if (m.age >= 65 && /older adult|geriatric|elderly|age 65/.test(text)) {
      reasons.push(`高齡 ${m.age} 歲`);
    }
    if (m.bmi >= 30 && /obes|bmi/.test(cond)) {
      reasons.push(`肥胖 BMI ${fmt(m.bmi, 1)}`);
    }

    return reasons;
  }

  function renderPatientBar() {
    const m = calcAdultMetrics();
    const crclCls = m.crcl < 30 || pt.dialysis !== "none" ? "danger" : m.crcl < 60 ? "warn" : "ok";
    const bmiCls = m.bmi >= 30 ? "warn" : "ok";

    $("derivedMetrics").innerHTML = `
      <span class="metric-chip ${crclCls}" title="Cockcroft-Gault (${m.cgWeightLbl})">CrCl: ${fmt(m.crcl, 0)} mL/min</span>
      <span class="metric-chip ${crclCls}" title="CKD-EPI 2021 Race-Free">eGFR: ${fmt(m.egfr, 0)}</span>
      <span class="metric-chip" title="理想體重 / 校正體重">IBW ${fmt(m.ibw, 1)} / AdjBW ${fmt(m.adjbw, 1)} kg</span>
      <span class="metric-chip ${bmiCls}">BMI ${fmt(m.bmi, 1)} · BSA ${fmt(m.bsa, 2)} m²</span>
    `;

    const alerts = [];
    if (pt.dialysis !== "none") alerts.push({ cls: "danger", text: `透析 (${pt.dialysis})：藥典自動標示透析對應劑量` });
    else if (m.crcl < 30) alerts.push({ cls: "danger", text: "CrCl <30：重度腎損，開啟專論自動鎖定腎調藥列" });
    else if (m.crcl < 60) alerts.push({ cls: "warn", text: "CrCl 30–59：中度腎損，開啟專論自動標示腎調藥" });
    if (pt.liver === "B" || pt.liver === "C") alerts.push({ cls: "danger", text: `Child-Pugh ${pt.liver}：自動標示肝臟調藥` });
    else if (pt.liver === "A") alerts.push({ cls: "warn", text: "Child-Pugh A：輕度肝損提醒" });
    if (m.age >= 65) alerts.push({ cls: "warn", text: `高齡 ${m.age} 歲：自動標示高齡減量提醒` });
    if (m.bmi >= 30) alerts.push({ cls: "info", text: `肥胖 BMI ${fmt(m.bmi, 1)}：注意體重計量` });
    if (pt.preg) alerts.push({ cls: "danger", text: "🤱 孕哺模式：自動置頂標示孕哺安全" });

    $("adultAlerts").innerHTML = alerts.map((a) => `<span class="alert-pill ${a.cls}">${a.text}</span>`).join("");
    renderAdultCalculators();
    if (DRUG_INDEX.length) renderDrugGrid();
    if (currentModalDrug) renderDrugModal();
  }

  // --- Data Loading ---
  async function initData() {
    try {
      const [idxRes, metaRes, topRes] = await Promise.all([
        fetch("formulary/data/index.json"),
        fetch("formulary/data/atc_meta.json"),
        fetch("formulary/data/topics.json"),
      ]);
      DRUG_INDEX = await idxRes.json();
      META = await metaRes.json();
      TOPICS = await topRes.json();

      $("badgeDrugs").textContent = DRUG_INDEX.length.toLocaleString();
      $("badgeTopics").textContent = TOPICS.length.toLocaleString();
      $("corpusSubtitle").textContent =
        `收錄 ${DRUG_INDEX.length.toLocaleString()} 種成人藥物專論（DynaMed・UpToDate・Micromedex 成人實證，完全排除小兒）＋ ${TOPICS.length} 篇成人臨床指引`;

      renderAtc1Bar();
      renderTopicCatBar();
      renderDrugGrid();
      renderTopicGrid();
      updateFavAndCompareBadges();
      renderCompareTab();

      const params = new URLSearchParams(location.search);
      if (params.get("tab")) switchTab(params.get("tab"));
      if (params.get("q")) {
        drugQuery = params.get("q");
        $("drugLocalFilter").value = drugQuery;
        renderDrugGrid();
      }
    } catch (err) {
      $("drugListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;color:var(--danger);">載入藥典資料失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadShard(shardKey) {
    const key = shardKey || "OTHER";
    if (SHARD_CACHE[key]) return SHARD_CACHE[key];
    const res = await fetch(`formulary/data/shards/atc_${key}.json`);
    if (!res.ok) throw new Error(`無法載入分片 atc_${key}.json`);
    const data = await res.json();
    SHARD_CACHE[key] = data;
    return data;
  }

  async function getDrugDetail(drugId, shardOrAtc1) {
    const idxEntry = DRUG_INDEX.find((x) => x.id === drugId);
    const key = (idxEntry && idxEntry.shard) || shardOrAtc1 || "OTHER";
    const shard = await loadShard(key);
    return shard[drugId] || null;
  }

  // --- ATC Level-1 Bar ---
  function renderAtc1Bar() {
    const counts = { ALL: DRUG_INDEX.length };
    for (const d of DRUG_INDEX) counts[d.atc1] = (counts[d.atc1] || 0) + 1;

    const order = ["ALL", "A", "B", "C", "D", "G", "H", "J", "L", "M", "N", "P", "R", "S", "V", "OTHER"];
    const shortZh = {
      ALL: "全部系統",
      A: "A 消化代謝",
      B: "B 血液造血",
      C: "C 心血管",
      D: "D 皮膚",
      G: "G 泌尿生殖",
      H: "H 荷爾蒙",
      J: "J 抗感染",
      L: "L 腫瘤免疫",
      M: "M 骨骼肌肉",
      N: "N 神經系統",
      P: "P 抗寄生蟲",
      R: "R 呼吸系統",
      S: "S 感覺器官",
      V: "V 其他",
      OTHER: "複方/未分類",
    };

    $("atc1Bar").innerHTML = order
      .filter((k) => counts[k] > 0)
      .map(
        (k) =>
          `<button class="filter-btn ${!activeAtcPrefix && activeAtc1 === k ? "active" : ""}" data-atc1="${k}">${shortZh[k]} (${counts[k]})</button>`
      )
      .join("");

    $("atc1Bar").querySelectorAll("[data-atc1]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeAtcPrefix = null;
        $("atcBanner").classList.remove("show");
        activeAtc1 = btn.dataset.atc1;
        drugPage = 1;
        renderAtc1Bar();
        renderDrugGrid();
      });
    });
  }

  // --- Filter & Render Drug Grid ---
  function getFilteredDrugs() {
    const q = drugQuery.trim().toLowerCase();
    let list = DRUG_INDEX.filter((d) => {
      if (activeAtcPrefix) {
        if (!d.atc.some((c) => c.toUpperCase().startsWith(activeAtcPrefix.toUpperCase()))) return false;
      } else if (activeAtc1 !== "ALL" && d.atc1 !== activeAtc1) {
        return false;
      }

      if (activeRoute) {
        if (!d.routes.some((r) => r.toLowerCase().includes(activeRoute.toLowerCase()))) return false;
      }

      if (activeFlags.has("bbw") && !d.flags.bbw) return false;
      if (activeFlags.has("renal") && !d.flags.renal) return false;
      if (activeFlags.has("hepatic") && !d.flags.hepatic) return false;
      if (activeFlags.has("preg") && !d.flags.preg) return false;
      if (activeFlags.has("tdm") && !d.flags.tdm) return false;
      if (activeFlags.has("iv") && !d.flags.iv) return false;
      if (activeFlags.has("multi") && d.sources.length < 2) return false;
      if (activeFlags.has("fav") && !favorites.has(d.id)) return false;

      if (q) {
        const hay = `${d.name} ${d.brands} ${d.cls} ${d.atc.join(" ")} ${d.snip}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (drugSort === "atc") {
      list.sort((a, b) => (a.atc[0] || "ZZZ").localeCompare(b.atc[0] || "ZZZ") || a.name.localeCompare(b.name));
    } else if (drugSort === "sources") {
      list.sort((a, b) => b.sources.length - a.sources.length || a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }

  function renderDrugGrid() {
    const filtered = getFilteredDrugs();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (drugPage > totalPages) drugPage = totalPages;
    const start = (drugPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);
    const m = calcAdultMetrics();

    $("drugCountLabel").textContent = `符合 ${filtered.length.toLocaleString()} 種成人藥物（第 ${drugPage} / ${totalPages} 頁）`;

    if (!pageItems.length) {
      $("drugListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:30px;color:var(--text-muted);">查無符合條件的成人藥物，請放寬篩選條件或清除關鍵字。</div>`;
      $("drugPagination").innerHTML = "";
      return;
    }

    $("drugListGrid").innerHTML = pageItems
      .map((d) => {
        const isFav = favorites.has(d.id);
        const isCmp = compareList.some((x) => x.id === d.id);
        const atcHtml = d.atc.length
          ? d.atc
              .slice(0, 2)
              .map((c) => {
                const c4 = c.slice(0, 5);
                const lbl = (META && META.atc_labels && META.atc_labels[c4]) || c4;
                return `<button class="badge badge-atc" data-atc-click="${c4}" data-atc-lbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c}</button>`;
              })
              .join(" ")
          : '<span class="badge badge-cat">無 ATC</span>';

        const flagPills = [];
        if (d.flags.bbw) flagPills.push('<span class="badge badge-critical">🚨 黑框警訊</span>');
        if (d.flags.renal) {
          const hit = m.crcl < 60 || m.dialysis !== "none";
          flagPills.push(`<span class="badge ${hit ? "badge-critical" : "badge-warning"}">${hit ? "🎯 需核對腎調藥" : "🧪 腎調藥"}</span>`);
        }
        if (d.flags.hepatic) {
          const hit = m.liver !== "normal";
          flagPills.push(`<span class="badge ${hit ? "badge-critical" : "badge-warning"}">${hit ? "🎯 需核對肝調藥" : "🫀 肝調藥"}</span>`);
        }
        if (d.flags.tdm) flagPills.push('<span class="badge badge-ok">⚡ TDM</span>');
        if (d.flags.preg) {
          flagPills.push(`<span class="badge ${m.preg ? "badge-critical" : "badge-violet"}">${m.preg ? "🎯 核對孕哺" : "🤱 孕哺"}</span>`);
        }

        const routeHtml = d.routes.slice(0, 3).map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ");
        const srcHtml = d.sources.map(sourceBadgeHtml).join(" ");

        return `
          <div class="drug-card" data-open-drug="${d.id}" data-shard="${d.shard || d.atc1}">
            <div class="drug-card-head">
              <div>
                <div class="drug-card-title">${escapeHtml(d.name)}</div>
                ${d.cls ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(d.cls)}</div>` : ""}
              </div>
              <div class="drug-card-actions">
                <button class="icon-btn ${isCmp ? "active" : ""}" data-cmp-drug="${d.id}" data-shard="${d.shard || d.atc1}" data-name="${escapeHtml(d.name)}" title="加入並排比較">⚖️</button>
                <button class="icon-btn ${isFav ? "active" : ""}" data-fav-drug="${d.id}" title="收藏常用藥籤">${isFav ? "★" : "☆"}</button>
              </div>
            </div>
            <div class="drug-card-meta">
              ${atcHtml}
              ${routeHtml}
            </div>
            ${d.snip ? `<div class="drug-card-snip">${escapeHtml(d.snip)}</div>` : ""}
            <div class="drug-card-meta">${flagPills.join(" ")}</div>
            <div class="drug-card-foot">
              <div>${srcHtml}</div>
              <span style="color:var(--primary);font-weight:700;">開啟成人專論 →</span>
            </div>
          </div>
        `;
      })
      .join("");

    $("drugListGrid").querySelectorAll("[data-open-drug]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-atc-click]") || e.target.closest("[data-cmp-drug]") || e.target.closest("[data-fav-drug]")) return;
        openDrugModal(card.dataset.openDrug, card.dataset.shard);
      });
    });
    $("drugListGrid").querySelectorAll("[data-atc-click]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerAtcLookup(btn.dataset.atcClick, btn.dataset.atcLbl);
      });
    });
    $("drugListGrid").querySelectorAll("[data-fav-drug]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleFavorite(btn.dataset.favDrug);
      });
    });
    $("drugListGrid").querySelectorAll("[data-cmp-drug]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleCompare(btn.dataset.cmpDrug, btn.dataset.shard, btn.dataset.name);
      });
    });

    renderPagination("drugPagination", drugPage, totalPages, (p) => {
      drugPage = p;
      renderDrugGrid();
      window.scrollTo({ top: 180, behavior: "smooth" });
    });
  }

  function renderPagination(containerId, current, total, onPage) {
    if (total <= 1) {
      $(containerId).innerHTML = "";
      return;
    }
    const pages = [];
    const add = (p) => { if (!pages.includes(p) && p >= 1 && p <= total) pages.push(p); };
    add(1);
    for (let p = current - 2; p <= current + 2; p++) add(p);
    add(total);

    let html = `<button class="page-btn" ${current <= 1 ? "disabled" : ""} data-pg="${current - 1}">← 上一頁</button>`;
    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) html += `<span style="color:var(--text-muted);padding:0 4px;">...</span>`;
      html += `<button class="page-btn ${p === current ? "active" : ""}" data-pg="${p}">${p}</button>`;
      prev = p;
    }
    html += `<button class="page-btn" ${current >= total ? "disabled" : ""} data-pg="${current + 1}">下一頁 →</button>`;
    $(containerId).innerHTML = html;
    $(containerId).querySelectorAll("[data-pg]").forEach((b) => {
      b.addEventListener("click", () => onPage(Number(b.dataset.pg)));
    });
  }

  // --- Upgraded ATC Reverse Lookup ---
  function triggerAtcLookup(prefix, label) {
    activeAtcPrefix = String(prefix || "").toUpperCase();
    activeAtc1 = "ALL";
    drugQuery = "";
    $("drugLocalFilter").value = "";
    activeFlags.clear();
    $("flagFilterBar").querySelectorAll("[data-flag]").forEach((b) => b.classList.remove("active"));

    const labels = (META && META.atc_labels) || {};
    const crumb = [];
    if (activeAtcPrefix.length >= 1) crumb.push(`${activeAtcPrefix[0]} (${labels[activeAtcPrefix[0]] || ""})`);
    if (activeAtcPrefix.length >= 3) crumb.push(`${activeAtcPrefix.slice(0, 3)} (${labels[activeAtcPrefix.slice(0, 3)] || ""})`);
    if (activeAtcPrefix.length >= 4) crumb.push(`${activeAtcPrefix.slice(0, 4)} (${labels[activeAtcPrefix.slice(0, 4)] || ""})`);
    if (activeAtcPrefix.length >= 5) crumb.push(`<b>${activeAtcPrefix.slice(0, 5)}</b> (${label || labels[activeAtcPrefix.slice(0, 5)] || ""})`);

    const matchedCount = DRUG_INDEX.filter((d) => d.atc.some((c) => c.startsWith(activeAtcPrefix))).length;
    $("atcBanner").classList.add("show");
    $("atcBannerText").innerHTML = `${crumb.join(" › ")} — <b>共 ${matchedCount} 種同類成人藥物</b>`;
    $("btnAtcExpand3").style.display = activeAtcPrefix.length >= 5 ? "inline-flex" : "none";

    drugPage = 1;
    switchTab("formulary");
    renderAtc1Bar();
    renderDrugGrid();
  }

  function clearAtcLookup() {
    activeAtcPrefix = null;
    activeAtcLabel = "";
    $("atcBanner").classList.remove("show");
    drugPage = 1;
    renderAtc1Bar();
    renderDrugGrid();
  }

  // --- Favorites & Compare ---
  function savePersist() {
    try {
      localStorage.setItem("cpa_adult_favs", JSON.stringify([...favorites]));
      localStorage.setItem("cpa_adult_cmp", JSON.stringify(compareList));
    } catch (_) {}
  }

  function updateFavAndCompareBadges() {
    $("favCountPill").textContent = favorites.size;
    $("badgeCompare").textContent = `${compareList.length} / 3`;
    const tray = $("compareTray");
    if (compareList.length > 0) {
      tray.classList.add("show");
      $("compareTrayText").textContent = `⚖️ 已選 ${compareList.length} 藥：${compareList.map((x) => x.name).join(" vs ")}`;
    } else {
      tray.classList.remove("show");
    }
  }

  function toggleFavorite(drugId) {
    if (favorites.has(drugId)) favorites.delete(drugId);
    else favorites.add(drugId);
    savePersist();
    updateFavAndCompareBadges();
    renderDrugGrid();
    if (currentModalDrug && currentModalDrug.id === drugId) {
      $("btnModalFav").textContent = favorites.has(drugId) ? "★ 已收藏" : "☆ 收藏";
    }
  }

  function toggleCompare(drugId, shard, name) {
    const idx = compareList.findIndex((x) => x.id === drugId);
    if (idx >= 0) {
      compareList.splice(idx, 1);
    } else {
      if (compareList.length >= 3) {
        alert("並排比較器最多支援 3 種成人藥物，請先移除其中一項。");
        return;
      }
      compareList.push({ id: drugId, atc1: shard, name });
    }
    savePersist();
    updateFavAndCompareBadges();
    renderDrugGrid();
    renderCompareTab();
    if (currentModalDrug && currentModalDrug.id === drugId) {
      $("btnModalCompare").textContent = compareList.some((x) => x.id === drugId) ? "✓ 已在比較清單" : "⚖️ 加入比較";
    }
  }

  // --- Drug Detail Modal (Pediatric Hub Visual Standard + Live Patient Matching + Full ZH Translation) ---
  async function openDrugModal(drugId, shardKey) {
    modalSectionFilter = "all";
    currentModalTopic = null;
    $("detailModal").classList.add("open");
    $("detailModalTitle").textContent = "載入中...";
    $("detailModalSub").textContent = "";
    $("detailModalBody").innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">⏳ 正在讀取成人藥典實證專論...</div>';
    $("btnModalCompare").style.display = "inline-flex";
    $("btnModalFav").style.display = "inline-flex";

    try {
      const detail = await getDrugDetail(drugId, shardKey);
      if (!detail) throw new Error("找不到該藥品詳細資料");
      currentModalDrug = detail;
      renderDrugModal();
      // Trigger automatic full-sentence Traditional Chinese translation if in zh or bi mode
      if (displayLang !== "en") {
        autoTranslateDrugDetail(detail);
      }
    } catch (err) {
      $("detailModalBody").innerHTML = `<div class="note-box danger">讀取失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  async function autoTranslateDrugDetail(d) {
    const strings = [];
    (d.dosing_table || []).forEach((r) => { strings.push(r.ind); strings.push(r.dose); });
    (d.adj_table || []).forEach((r) => { strings.push(r.cond); strings.push(r.action); });
    (d.safety_bullets || []).forEach((b) => strings.push(b.text));
    for (const sd of EXTRA_SECTIONS) {
      (d.sections[sd.key] || []).forEach((blk) => strings.push(blk.text));
    }
    const updated = await translateBatchToZh(strings, [d.name]);
    if (updated && currentModalDrug && currentModalDrug.id === d.id) {
      renderDrugModal();
    }
  }

  function inferLocalPdfPath(fileObj) {
    const f = fileObj.file;
    if (fileObj.source === "DynaMed") {
      return /^[A-Z]\d{2}[A-Z]{2}\d{2}-/.test(f)
        ? `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\dynamed-pdf-downloader\\pdfs_atc_2026\\${f}`
        : `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\dynamed-pdf-downloader\\pdfs\\${f}`;
    }
    if (fileObj.source === "UpToDate") {
      if (f.endsWith(".docx")) return `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\uptodate-pdf-downloader\\docx_atc_2026\\${f}`;
      if (f.includes("UpToDate_")) return `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\uptodate-pdf-downloader\\pdfs_missing_atc2026\\${f}`;
      return /^[A-Z]\d{2}[A-Z]{2}\d{2}-/.test(f)
        ? `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\uptodate-pdf-downloader\\pdfs_atc_2026\\${f}`
        : `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\uptodate-pdf-downloader\\pdfs\\${f}`;
    }
    return `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\micromedex-pdf-downloader\\pdfs_atc_2026\\${f}`;
  }

  function openRawPdfModal(drug, fileObj) {
    activeRawPdfPath = inferLocalPdfPath(fileObj);
    $("rawPdfModal").classList.add("open");
    $("rawPdfTitle").textContent = `${fileObj.source} 原檔核對：${fileObj.file}`;
    $("rawPdfSub").textContent = `本機原檔路徑：${activeRawPdfPath}`;

    // Collect every verbatim block from this exact file across all sections
    const matchedBlocks = [];
    for (const [sk, blks] of Object.entries(drug.sections || {})) {
      for (const b of blks) {
        if (b.file === fileObj.file) {
          matchedBlocks.push({ section: sk, text: b.text });
        }
      }
    }

    let html = `
      <div class="note-box info" style="margin-top:0;margin-bottom:14px;">
        以下為直接從 <code>${escapeHtml(fileObj.file)}</code> 擷取之<strong>未翻譯英文實證原文</strong>；若需於本機開啟完整原始 PDF，請點擊右上角「📋 複製本機原檔路徑」。
      </div>
    `;
    if (matchedBlocks.length) {
      html += matchedBlocks
        .map(
          (b) => `
        <div class="modal-section">
          <h4 class="modal-section-title" style="text-transform:uppercase;">📄 ${escapeHtml(b.section)}</h4>
          <div class="source-text">${highlightClinicalText(b.text)}</div>
        </div>
      `
        )
        .join("");
    } else {
      html += '<div class="note-box">此原檔與主來源內容重複已整併，請參閱主專論原文。</div>';
    }
    $("rawPdfBody").innerHTML = html;
  }

  function renderDrugModal() {
    const d = currentModalDrug;
    if (!d) return;

    const isZh = displayLang === "zh";
    const m = calcAdultMetrics();

    $("detailModalTitle").textContent = d.name;
    $("detailModalSub").textContent = [d.cls || "", d.brands ? `商品名：${d.brands}` : ""].filter(Boolean).join(" · ") || "成人臨床實證藥典專論";

    $("btnModalFav").textContent = favorites.has(d.id) ? "★ 已收藏" : "☆ 收藏";
    $("btnModalCompare").textContent = compareList.some((x) => x.id === d.id) ? "✓ 已在比較清單" : "⚖️ 加入比較";

    // ATC Reverse Lookup Buttons with sibling count
    const atcBtns = d.atc.length
      ? d.atc
          .map((c) => {
            const c4 = c.slice(0, 5);
            const lbl = (META && META.atc_labels && META.atc_labels[c4]) || c4;
            const cnt = DRUG_INDEX.filter((x) => x.atc.some((ac) => ac.startsWith(c4))).length;
            return `<button class="badge badge-atc" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c} (${escapeHtml(lbl)} · ${cnt}藥)</button>`;
          })
          .join(" ")
      : '<span class="badge badge-cat">無 ATC 碼</span>';

    const routesHtml = d.routes.length
      ? d.routes.map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ")
      : '<span class="badge badge-cat">詳見劑量表</span>';

    const dddHtml = d.ddd && d.ddd.length
      ? `<span><b>📏 WHO DDD：</b> ${d.ddd.map((x) => `<span class="badge badge-info">${escapeHtml(x)}</span>`).join(" ")}</span>`
      : "";

    let html = `
      <div class="meta-strip">
        <span><b>🧬 ATC 反查：</b> ${atcBtns}</span>
        ${dddHtml}
        <span style="margin-left:auto;"><b>💉 途徑：</b> ${routesHtml}</span>
      </div>
    `;

    // Same-class ATC4 Siblings quick switcher strip inside modal!
    if (d.atc4 && d.atc4.length) {
      const c4 = d.atc4[0];
      const siblings = DRUG_INDEX.filter((x) => x.id !== d.id && x.atc.some((ac) => ac.startsWith(c4))).slice(0, 10);
      if (siblings.length) {
        html += `
          <div class="atc-sibling-strip">
            <strong style="color:var(--accent);">🧬 同類相似藥物 (${escapeHtml(c4)})：</strong>
            ${siblings.map((s) => `<button class="sibling-chip" data-jump-drug="${s.id}" data-jump-shard="${s.shard || s.atc1}">${escapeHtml(s.name)}</button>`).join("")}
            <button class="badge badge-atc" style="margin-left:auto;" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml((META && META.atc_labels && META.atc_labels[c4]) || c4)}">查看全部同類 →</button>
          </div>
        `;
      }
    }

    // --- LIVE PATIENT PARAMETER MATCHING BOX ---
    const adjRows = d.adj_table || [];
    const matchedRows = [];
    adjRows.forEach((r, idx) => {
      const reasons = matchAdjRowToPatient(r, m);
      if (reasons.length) matchedRows.push({ row: r, idx, reasons });
    });

    const hasPregMatch = m.preg && d.sections.pregnancy_lactation && d.sections.pregnancy_lactation.length;
    const isCriticalPt = m.crcl < 30 || m.dialysis !== "none" || m.liver === "B" || m.liver === "C" || m.preg;

    if (matchedRows.length || hasPregMatch) {
      html += `
        <div class="pt-match-card ${isCriticalPt ? "danger" : "warn"}">
          <div class="pt-match-title">
            <span>🎯 當前病人參數即時對應建議</span>
            <span class="badge badge-info">CrCl ${fmt(m.crcl, 0)} mL/min · eGFR ${fmt(m.egfr, 0)} · ${m.age}歲 · ${m.liver === "normal" ? "肝正常" : "Child-Pugh " + m.liver}${m.dialysis !== "none" ? " · " + m.dialysis : ""}${m.preg ? " · 孕哺" : ""}</span>
          </div>
          <ul class="bullet-list">
            ${matchedRows
              .slice(0, 4)
              .map(
                (mr) => `
              <li>
                <span class="badge badge-ok" style="margin-right:6px;">✅ ${escapeHtml(mr.reasons.join(" / "))}</span>
                <b>${escapeHtml(getLocalizedRaw(mr.row.cond, displayLang === "en" ? "en" : "zh"))}：</b>
                ${highlightClinicalText(getLocalizedRaw(mr.row.action, displayLang === "en" ? "en" : "zh"))}
              </li>
            `
              )
              .join("")}
            ${
              hasPregMatch
                ? `<li><span class="badge badge-violet" style="margin-right:6px;">🤱 孕哺模式</span>${highlightClinicalText(getLocalizedRaw(d.sections.pregnancy_lactation[0].text.slice(0, 320), displayLang === "en" ? "en" : "zh"))}</li>`
                : ""
            }
          </ul>
        </div>
      `;
    }

    // Section Filter Pills
    const availExtra = EXTRA_SECTIONS.filter((sd) => d.sections[sd.key] && d.sections[sd.key].length);
    html += `
      <div class="stage-pills">
        <button class="stage-btn ${modalSectionFilter === "all" ? "active" : ""}" data-msec="all">📄 完整專論</button>
        ${d.dosing_table && d.dosing_table.length ? `<button class="stage-btn ${modalSectionFilter === "dosing" ? "active" : ""}" data-msec="dosing">💊 成人劑量表</button>` : ""}
        ${adjRows.length ? `<button class="stage-btn ${modalSectionFilter === "adj" ? "active" : ""}" data-msec="adj">🧪 肝腎/透析調整表${matchedRows.length ? " (" + matchedRows.length + "符合)" : ""}</button>` : ""}
        ${d.safety_bullets && d.safety_bullets.length ? `<button class="stage-btn ${modalSectionFilter === "safety" ? "active" : ""}" data-msec="safety">⚠️ 禁忌與警訊</button>` : ""}
        ${availExtra.map((sd) => `<button class="stage-btn ${modalSectionFilter === sd.key ? "active" : ""}" data-msec="${sd.key}">${sd.icon} ${sd.short}</button>`).join("")}
      </div>
    `;

    // 1. Structured Adult Dosing Table (Pediatric Hub Style!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "dosing") && d.dosing_table && d.dosing_table.length) {
      html += `
        <div class="modal-section eval">
          <h3 class="modal-section-title">💊 ${isZh ? "成人實證劑量對照表（依適應症／途徑）" : "Adult Evidence-Based Dosing Table"}</h3>
          <div class="modal-table-wrap">
            <table class="modal-table">
              <thead>
                <tr>
                  <th>${isZh ? "適應症／臨床情境" : "Indication"}</th>
                  <th>${isZh ? "途徑" : "Route"}</th>
                  <th>${isZh ? "實證建議劑量、頻次與上限" : "Recommended Dose, Frequency & Max"}</th>
                </tr>
              </thead>
              <tbody>
                ${d.dosing_table
                  .map(
                    (r) => `
                  <tr>
                    <td class="col-ind">${escapeHtml(getLocalizedRaw(r.ind, displayLang === "en" ? "en" : "zh"))}</td>
                    <td class="col-route"><span class="badge badge-info">${escapeHtml(r.route)}</span></td>
                    <td>${renderLocalizedBlock(r.dose, displayLang)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // 2. Structured Renal / Hepatic / Dialysis Adjustment Table (with Live Patient Row Glow!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "adj") && adjRows.length) {
      html += `
        <div class="modal-section adj">
          <h3 class="modal-section-title">🧪 ${isZh ? "肝腎功能、透析與特殊族群劑量調整表" : "Renal, Hepatic, Dialysis & Special Population Adjustments"}</h3>
          <div class="modal-table-wrap">
            <table class="modal-table">
              <thead>
                <tr>
                  <th>${isZh ? "腎／肝功能或特殊狀態" : "Condition / Impairment"}</th>
                  <th>${isZh ? "實證劑量調整建議" : "Recommended Adjustment"}</th>
                </tr>
              </thead>
              <tbody>
                ${adjRows
                  .map((r) => {
                    const reasons = matchAdjRowToPatient(r, m);
                    const isMatch = reasons.length > 0;
                    return `
                    <tr class="${isMatch ? "matched-patient-row" : ""}">
                      <td class="col-cond">
                        ${highlightClinicalText(getLocalizedRaw(r.cond, displayLang === "en" ? "en" : "zh"))}
                        ${isMatch ? `<div style="margin-top:4px;"><span class="badge badge-ok">✅ 符合當前病人 (${escapeHtml(reasons[0])})</span></div>` : ""}
                      </td>
                      <td>${renderLocalizedBlock(r.action, displayLang)}</td>
                    </tr>
                  `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // 3. Contraindications & Adult Safety Alerts (Pediatric Hub Pink Box + White Rounded Cards!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "safety") && d.safety_bullets && d.safety_bullets.length) {
      html += `
        <div class="modal-section safety">
          <h3 class="modal-section-title">⚠️ ${isZh ? "黑框警訊、禁忌症與成人安全警訊" : "Boxed Warnings, Contraindications & Safety Alerts"}</h3>
          <ul class="bullet-list">
            ${d.safety_bullets.map((b) => `<li>${renderLocalizedBlock(b.text, displayLang)}</li>`).join("")}
          </ul>
        </div>
      `;
    }

    // 4. Extra Clinical Sections (Indications, Adverse Effects, Interactions, Pregnancy, Admin, Monitoring, MOA/PK)
    for (const sd of availExtra) {
      if (modalSectionFilter !== "all" && modalSectionFilter !== sd.key) continue;
      html += `
        <div class="modal-section ${sd.cls}">
          <h3 class="modal-section-title">${sd.icon} ${sd.title}</h3>
          <ul class="bullet-list">
            ${d.sections[sd.key]
              .map(
                (blk) => `
              <li>
                <div style="margin-bottom:5px;">${sourceBadgeHtml(blk.source)}</div>
                ${renderLocalizedBlock(blk.text, displayLang)}
              </li>
            `
              )
              .join("")}
          </ul>
        </div>
      `;
    }

    // 5. Bottom "對內容有疑慮？直接開啟原檔 PDF 核對" Bar (Pediatric Hub Style!)
    if (d.files && d.files.length) {
      html += `
        <div class="pdf-links-bar">
          <strong>📄 對內容有疑慮？直接開啟原檔 PDF 核對：</strong>
          ${d.files
            .slice(0, 6)
            .map((f, i) => {
              const cls = f.source === "UpToDate" ? "utd" : f.source === "Micromedex" ? "mmx" : "";
              return `<button class="pdf-link-btn ${cls}" data-open-rawpdf="${i}">📄 ${escapeHtml(f.source)} 原檔：${escapeHtml(f.file.replace(/\.(pdf|docx)$/i, ""))} ↗</button>`;
            })
            .join("")}
        </div>
      `;
    }

    $("detailModalBody").innerHTML = html;

    // Bind interactive modal controls
    $("detailModalBody").querySelectorAll("[data-msec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalSectionFilter = btn.dataset.msec;
        renderDrugModal();
      });
    });
    $("detailModalBody").querySelectorAll("[data-modal-atc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeDetailModal();
        triggerAtcLookup(btn.dataset.modalAtc, btn.dataset.modalAtclbl);
      });
    });
    $("detailModalBody").querySelectorAll("[data-jump-drug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openDrugModal(btn.dataset.jumpDrug, btn.dataset.jumpShard);
      });
    });
    $("detailModalBody").querySelectorAll("[data-open-rawpdf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fObj = d.files[Number(btn.dataset.openRawpdf)];
        if (fObj) openRawPdfModal(d, fObj);
      });
    });
  }

  function closeDetailModal() {
    $("detailModal").classList.remove("open");
    currentModalDrug = null;
    currentModalTopic = null;
  }

  // --- Side-by-Side 3-Drug Comparator ---
  async function renderCompareTab() {
    if (!compareList.length) {
      $("compareContent").innerHTML = `
        <div class="card" style="text-align:center;padding:40px;color:var(--text-muted);">
          尚未選擇任何成人藥物。<br/>
          請回到 <b>「📖 專業成人藥典」</b>，點擊任一藥品卡片右上角的 <b>「⚖️」</b> 按鈕（最多 3 藥），即可在此並排比較成人劑量、腎肝調藥、黑框警訊、交互作用與監測指標！
        </div>
      `;
      return;
    }

    $("compareContent").innerHTML = '<div class="card" style="text-align:center;padding:28px;color:var(--text-muted);">⏳ 正在載入並排比較資料...</div>';

    try {
      const details = await Promise.all(compareList.map((item) => getDrugDetail(item.id, item.atc1)));
      const valid = details.filter(Boolean);
      const cmpRows = [
        { key: "atc", lbl: "WHO ATC / 分類", fn: (d) => `${d.atc.join(", ") || "—"}<br/><small>${escapeHtml(d.cls || "")}</small>` },
        { key: "boxed_warning", lbl: "🚨 黑框警訊" },
        { key: "adult_dosing", lbl: "💊 成人劑量" },
        { key: "renal_adj", lbl: "🧪 腎臟與透析調藥" },
        { key: "hepatic_adj", lbl: "🫀 肝臟調藥" },
        { key: "geriatric_obesity", lbl: "👴 高齡／肥胖" },
        { key: "contraindications", lbl: "⛔ 禁忌症" },
        { key: "interactions", lbl: "🔄 藥物交互作用" },
        { key: "pregnancy_lactation", lbl: "🤱 懷孕與哺乳" },
        { key: "monitoring", lbl: "📊 監測與 TDM" },
      ];

      const colW = Math.floor(82 / valid.length);
      let html = `
        <div class="table-wrap">
          <table class="cmp-table">
            <thead>
              <tr>
                <th style="width:18%">比較項目</th>
                ${valid
                  .map(
                    (d) => `
                  <th style="width:${colW}%">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <span style="cursor:pointer;text-decoration:underline;" data-cmp-open="${d.id}" data-cmp-shard="${d.atc1}">${escapeHtml(d.name)}</span>
                      <button class="icon-btn" data-rm-cmp="${d.id}" title="移除">✕</button>
                    </div>
                    <div style="margin-top:4px;">${d.sources.map(sourceBadgeHtml).join(" ")}</div>
                  </th>
                `
                  )
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${cmpRows
                .map((row) => {
                  const cells = valid
                    .map((d) => {
                      if (row.fn) return `<td>${row.fn(d)}</td>`;
                      const blks = d.sections[row.key];
                      if (!blks || !blks.length) return `<td style="color:var(--text-muted);">—（文獻未特別列載）</td>`;
                      const snippet = blks[0].text.slice(0, 750) + (blks[0].text.length > 750 ? " ..." : "");
                      return `<td>${renderLocalizedBlock(snippet, displayLang)}</td>`;
                    })
                    .join("");
                  return `<tr><td class="row-lbl">${row.lbl}</td>${cells}</tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;
      $("compareContent").innerHTML = html;
      $("compareContent").querySelectorAll("[data-rm-cmp]").forEach((btn) => {
        btn.addEventListener("click", () => {
          compareList = compareList.filter((x) => x.id !== btn.dataset.rmCmp);
          savePersist();
          updateFavAndCompareBadges();
          renderDrugGrid();
          renderCompareTab();
        });
      });
      $("compareContent").querySelectorAll("[data-cmp-open]").forEach((el) => {
        el.addEventListener("click", () => openDrugModal(el.dataset.cmpOpen, el.dataset.cmpShard));
      });
    } catch (err) {
      $("compareContent").innerHTML = `<div class="note-box danger">載入比較資料失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  // --- Adult Clinical Topics Library ---
  function renderTopicCatBar() {
    const counts = { 全部: TOPICS.length };
    for (const t of TOPICS) counts[t.category] = (counts[t.category] || 0) + 1;
    const cats = ["全部", ...Object.keys(counts).filter((k) => k !== "全部").sort((a, b) => counts[b] - counts[a])];

    $("topicCatBar").innerHTML = cats
      .map(
        (c) =>
          `<button class="filter-btn ${activeTopicCat === c ? "active" : ""}" data-tcat="${escapeHtml(c)}">${escapeHtml(c)} (${counts[c]})</button>`
      )
      .join("");

    $("topicCatBar").querySelectorAll("[data-tcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTopicCat = btn.dataset.tcat;
        topicPage = 1;
        renderTopicCatBar();
        renderTopicGrid();
      });
    });
  }

  function renderTopicGrid() {
    const q = topicQuery.trim().toLowerCase();
    const filtered = TOPICS.filter((t) => {
      if (activeTopicCat !== "全部" && t.category !== activeTopicCat) return false;
      if (q) {
        const hay = `${t.title} ${t.category} ${t.code} ${t.overview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / TOPIC_PAGE_SIZE));
    if (topicPage > totalPages) topicPage = totalPages;
    const pageItems = filtered.slice((topicPage - 1) * TOPIC_PAGE_SIZE, topicPage * TOPIC_PAGE_SIZE);

    $("topicCountLabel").textContent = `共 ${filtered.length} 篇成人臨床指引（第 ${topicPage} / ${totalPages} 頁）`;

    $("topicListGrid").innerHTML = pageItems
      .map(
        (t) => `
      <div class="drug-card" data-open-topic="${escapeHtml(t.id)}">
        <div class="drug-card-head">
          <div class="drug-card-title">${escapeHtml(t.title)}</div>
          <span class="badge badge-ok">DynaMed</span>
        </div>
        <div class="drug-card-meta">
          <span class="badge badge-info">${escapeHtml(t.category)}</span>
          ${t.code ? `<span class="badge badge-cat">${escapeHtml(t.code)}</span>` : ""}
          ${t.updated ? `<span class="badge badge-cat">Updated ${escapeHtml(t.updated)}</span>` : ""}
        </div>
        <div class="drug-card-snip">${escapeHtml(t.overview.slice(0, 180))}</div>
        <div class="drug-card-foot">
          <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(t.category)}</span>
          <span style="color:var(--primary);font-weight:700;">開啟指引摘要 →</span>
        </div>
      </div>
    `
      )
      .join("");

    $("topicListGrid").querySelectorAll("[data-open-topic]").forEach((card) => {
      card.addEventListener("click", () => {
        const t = TOPICS.find((x) => x.id === card.dataset.openTopic);
        if (t) openTopicModal(t);
      });
    });

    renderPagination("topicPagination", topicPage, totalPages, (p) => {
      topicPage = p;
      renderTopicGrid();
    });
  }

  function openTopicModal(t) {
    currentModalDrug = null;
    currentModalTopic = t;
    $("detailModal").classList.add("open");
    $("btnModalCompare").style.display = "none";
    $("btnModalFav").style.display = "none";
    renderTopicModalContent();
    if (displayLang !== "en") {
      translateBatchToZh([t.overview, t.evaluation, t.management]).then((upd) => {
        if (upd && currentModalTopic && currentModalTopic.id === t.id) renderTopicModalContent();
      });
    }
  }

  function renderTopicModalContent() {
    const t = currentModalTopic;
    if (!t) return;
    $("detailModalTitle").textContent = t.title;
    $("detailModalSub").textContent = `DynaMed 成人臨床指引 · ${t.category}${t.updated ? " · Updated " + t.updated : ""}`;

    let html = "";
    if (t.overview) {
      html += `
        <div class="modal-section ok">
          <h3 class="modal-section-title">🎯 Overview &amp; Recommendations（總覽與實證建議）</h3>
          ${renderRichBulletCards(t.overview, displayLang)}
        </div>
      `;
    }
    if (t.evaluation) {
      html += `
        <div class="modal-section eval">
          <h3 class="modal-section-title">🔬 Evaluation &amp; Diagnosis（臨床評估與診斷）</h3>
          ${renderRichBulletCards(t.evaluation, displayLang)}
        </div>
      `;
    }
    if (t.management) {
      html += `
        <div class="modal-section adj">
          <h3 class="modal-section-title">💊 Management &amp; Treatment（實證治療與處置）</h3>
          ${renderRichBulletCards(t.management, displayLang)}
        </div>
      `;
    }
    html += `
      <div class="pdf-links-bar">
        <strong>📄 原檔 PDF 核對：</strong>
        <button class="pdf-link-btn" id="btnTopicCopyPdf">📄 DynaMed 原檔：${escapeHtml(t.filename)}（點擊複製本機路徑）</button>
      </div>
    `;
    $("detailModalBody").innerHTML = html;
    const copyBtn = $("btnTopicCopyPdf");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const p = `C:\\Users\\linea\\.gemini\\antigravity\\scratch\\dynamed-pdf-downloader\\pdfs_clinical_topics\\${t.filename}`;
        navigator.clipboard?.writeText(p);
        copyBtn.textContent = "✅ 已複製本機 PDF 路徑！";
      });
    }
  }

  // --- Adult Clinical Calculators ---
  function renderAdultCalculators() {
    const m = calcAdultMetrics();
    const vancLoadLow = Math.round((m.w * 20) / 250) * 250;
    const vancLoadHigh = Math.min(3000, Math.round((m.w * 25) / 250) * 250);
    const vancMaint = Math.min(2000, Math.round((m.w * 15) / 250) * 250);
    const vancInt = pt.dialysis === "HD" ? "依透析後血中濃度補藥" : m.crcl >= 60 ? "Q8–12H" : m.crcl >= 30 ? "Q24H" : "Q48H 或單劑後測濃度";

    const agWt = m.w > m.ibw * 1.2 ? m.adjbw : m.w;
    const gentaExt = agWt * 5;
    const gentaHigh = agWt * 7;

    $("adultCalcGrid").innerHTML = `
      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">🧪 成人腎功能與體位計量總表（即時連動）</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <tbody>
              <tr><td class="row-lbl">Cockcroft-Gault CrCl</td><td><b>${fmt(m.crcl, 1)} mL/min</b> <small>(採用 ${m.cgWeightLbl})</small></td></tr>
              <tr><td class="row-lbl">CKD-EPI 2021 eGFR</td><td><b>${fmt(m.egfr, 1)} mL/min/1.73m²</b></td></tr>
              <tr><td class="row-lbl">理想體重 (IBW)</td><td><b>${fmt(m.ibw, 1)} kg</b></td></tr>
              <tr><td class="row-lbl">校正體重 (AdjBW)</td><td><b>${fmt(m.adjbw, 1)} kg</b> <small>(IBW + 0.4×(ABW−IBW))</small></td></tr>
              <tr><td class="row-lbl">BMI / BSA (Mosteller)</td><td><b>BMI ${fmt(m.bmi, 1)} kg/m²</b> ｜ <b>BSA ${fmt(m.bsa, 2)} m²</b></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">💉 成人高警訊抗菌藥體重估算（Vancomycin / AG）</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <tbody>
              <tr><td class="row-lbl">Vancomycin 負荷劑量<br/><small>(20–25 mg/kg ABW)</small></td><td><span class="dose-chip">${vancLoadLow}–${vancLoadHigh} mg IV × 1</span> <small>(單次上限 3,000 mg)</small></td></tr>
              <tr><td class="row-lbl">Vancomycin 維持估算<br/><small>(15 mg/kg ABW)</small></td><td><span class="dose-chip">${vancMaint} mg IV ${vancInt}</span> <small>(目標 AUC/MIC 400–600)</small></td></tr>
              <tr><td class="row-lbl">Gentamicin / Tobramycin<br/><small>(5–7 mg/kg ${m.w > m.ibw * 1.2 ? "AdjBW" : "ABW"})</small></td><td><span class="dose-chip">${fmt(gentaExt, 0)}–${fmt(gentaHigh, 0)} mg IV</span> <small>(延長間隔法，依腎功能拉長間距)</small></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">⚖️ 成人類固醇等效劑量速查表</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <thead><tr><th>藥物</th><th>等效抗發炎劑量</th><th>礦物皮質素活性</th><th>半衰期</th></tr></thead>
            <tbody>
              <tr><td><b>Hydrocortisone</b></td><td><span class="dose-chip">20 mg</span></td><td>1 (強)</td><td>8–12 hr</td></tr>
              <tr><td><b>Prednisone / Prednisolone</b></td><td><span class="dose-chip">5 mg</span></td><td>0.8</td><td>12–36 hr</td></tr>
              <tr><td><b>Methylprednisolone</b></td><td><span class="dose-chip">4 mg</span></td><td>0.5</td><td>12–36 hr</td></tr>
              <tr><td><b>Dexamethasone</b></td><td><span class="dose-chip">0.75 mg</span></td><td>0 (無)</td><td>36–72 hr</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">🔬 校正血鈣與 Phenytoin 校正濃度</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <label style="font-size:12.5px;font-weight:700;">Albumin (g/dL) <input id="calcAlb" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12.5px;font-weight:700;">總 Ca (mg/dL) <input id="calcCa" class="param-input" type="number" step="0.1" value="8.0" /></label>
          <label style="font-size:12.5px;font-weight:700;">Phenytoin (mcg/mL) <input id="calcPht" class="param-input" type="number" step="0.5" value="10" /></label>
        </div>
        <div id="calcCorrOut" class="note-box info"></div>
      </div>
    `;

    const updateCorr = () => {
      const alb = Math.max(0.5, Number($("calcAlb").value) || 2.8);
      const ca = Number($("calcCa").value) || 8.0;
      const pht = Number($("calcPht").value) || 10;
      const corrCa = ca + 0.8 * (4.0 - alb);
      const factor = m.crcl < 10 || pt.dialysis !== "none" ? 0.1 : 0.2;
      const corrPht = pht / (factor * alb + 0.1);
      $("calcCorrOut").innerHTML = `
        <b>校正血鈣 (Corrected Ca)：</b> <span class="dose-chip">${fmt(corrCa, 2)} mg/dL</span><br/>
        <b>Winter-Tozer 校正 Phenytoin：</b> <span class="dose-chip">${fmt(corrPht, 1)} mcg/mL</span>
        <small>(係數 ${factor}${factor === 0.1 ? "，重度腎衰/透析" : "，一般成人"}；治療窗 10–20 mcg/mL)</small>
      `;
    };
    ["calcAlb", "calcCa", "calcPht"].forEach((id) => $(id).addEventListener("input", updateCorr));
    updateCorr();
  }

  // --- Global Instant Search Dropdown ---
  function initGlobalSearch() {
    const inp = $("globalSearch");
    const clr = $("searchClear");
    const dd = $("searchDropdown");

    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      clr.style.display = q ? "block" : "none";
      if (q.length < 2) {
        dd.style.display = "none";
        return;
      }

      const drugHits = DRUG_INDEX.filter((d) =>
        `${d.name} ${d.brands} ${d.atc.join(" ")} ${d.cls}`.toLowerCase().includes(q)
      ).slice(0, 8);

      const topicHits = TOPICS.filter((t) =>
        `${t.title} ${t.category} ${t.code}`.toLowerCase().includes(q)
      ).slice(0, 5);

      if (!drugHits.length && !topicHits.length) {
        dd.innerHTML = '<div style="padding:14px;color:var(--text-muted);font-size:13px;">查無符合結果</div>';
        dd.style.display = "block";
        return;
      }

      let html = "";
      if (drugHits.length) {
        html += '<div class="sr-group-title">📖 成人藥典專論</div>';
        html += drugHits
          .map(
            (d) => `
          <div class="sr-item" data-sr-drug="${d.id}" data-sr-shard="${d.shard || d.atc1}">
            <div>
              <div class="sr-item-title">${escapeHtml(d.name)}</div>
              <div class="sr-item-sub">${escapeHtml(d.atc.join(", "))} ${d.cls ? "· " + escapeHtml(d.cls) : ""}</div>
            </div>
            <div>${d.sources.map(sourceBadgeHtml).join(" ")}</div>
          </div>
        `
          )
          .join("");
      }
      if (topicHits.length) {
        html += '<div class="sr-group-title">📚 成人臨床指引</div>';
        html += topicHits
          .map(
            (t) => `
          <div class="sr-item" data-sr-topic="${escapeHtml(t.id)}">
            <div>
              <div class="sr-item-title">${escapeHtml(t.title)}</div>
              <div class="sr-item-sub">${escapeHtml(t.category)} ${t.updated ? "· Updated " + escapeHtml(t.updated) : ""}</div>
            </div>
            <span class="badge badge-ok">DynaMed</span>
          </div>
        `
          )
          .join("");
      }

      dd.innerHTML = html;
      dd.style.display = "block";

      dd.querySelectorAll("[data-sr-drug]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          openDrugModal(el.dataset.srDrug, el.dataset.srShard);
        });
      });
      dd.querySelectorAll("[data-sr-topic]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          const t = TOPICS.find((x) => x.id === el.dataset.srTopic);
          if (t) openTopicModal(t);
        });
      });
    });

    clr.addEventListener("click", () => {
      inp.value = "";
      clr.style.display = "none";
      dd.style.display = "none";
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) dd.style.display = "none";
    });
  }

  function setDisplayLang(lang) {
    displayLang = lang;
    try { localStorage.setItem("cpa_formulary_lang", lang); } catch (_) {}
    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((b) => b.classList.toggle("active", b.dataset.mlang === lang));
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
    if (currentModalDrug) {
      renderDrugModal();
      if (lang !== "en") autoTranslateDrugDetail(currentModalDrug);
    } else if (currentModalTopic) {
      renderTopicModalContent();
      if (lang !== "en") {
        translateBatchToZh([currentModalTopic.overview, currentModalTopic.evaluation, currentModalTopic.management]).then((u) => {
          if (u && currentModalTopic) renderTopicModalContent();
        });
      }
    }
    renderCompareTab();
  }

  function switchTab(tabName) {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  }

  function syncPatientFromExternal(obj) {
    if (obj.age) { pt.age = obj.age; $("ptAge").value = obj.age; }
    if (obj.sex) { pt.sex = obj.sex; $("ptSex").value = obj.sex; }
    if (obj.weight) { pt.weight = obj.weight; $("ptWeight").value = obj.weight; }
    if (obj.height) { pt.height = obj.height; $("ptHeight").value = obj.height; }
    if (obj.scr) { pt.scr = obj.scr; $("ptScr").value = obj.scr; }
    if (obj.liver) { pt.liver = obj.liver; $("ptLiver").value = obj.liver; }
    if (obj.dialysis) { pt.dialysis = obj.dialysis; $("ptDialysis").value = obj.dialysis; }
    if (typeof obj.preg === "boolean") { pt.preg = obj.preg; $("ptPreg").checked = obj.preg; }
    renderPatientBar();
  }

  function initEvents() {
    $("navTabs").querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    const bindPt = (id, key, isBool = false) => {
      const handler = () => {
        pt[key] = isBool ? $(id).checked : $(id).value;
        renderPatientBar();
      };
      $(id).addEventListener("input", handler);
      $(id).addEventListener("change", handler);
    };
    bindPt("ptAge", "age");
    bindPt("ptSex", "sex");
    bindPt("ptWeight", "weight");
    bindPt("ptHeight", "height");
    bindPt("ptScr", "scr");
    bindPt("ptLiver", "liver");
    bindPt("ptDialysis", "dialysis");
    bindPt("ptPreg", "preg", true);

    $("flagFilterBar").querySelectorAll("[data-flag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const f = btn.dataset.flag;
        if (activeFlags.has(f)) {
          activeFlags.delete(f);
          btn.classList.remove("active");
        } else {
          activeFlags.add(f);
          btn.classList.add("active");
        }
        drugPage = 1;
        renderDrugGrid();
      });
    });

    let tmr = null;
    $("drugLocalFilter").addEventListener("input", (e) => {
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        drugQuery = e.target.value;
        drugPage = 1;
        renderDrugGrid();
      }, 140);
    });
    $("routeFilter").addEventListener("change", (e) => {
      activeRoute = e.target.value;
      drugPage = 1;
      renderDrugGrid();
    });
    $("drugSortGroup").querySelectorAll("[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        drugSort = btn.dataset.sort;
        $("drugSortGroup").querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("active", x === btn));
        drugPage = 1;
        renderDrugGrid();
      });
    });

    $("btnClearAtc").addEventListener("click", clearAtcLookup);
    $("btnAtcExpand3").addEventListener("click", () => {
      if (activeAtcPrefix && activeAtcPrefix.length >= 4) {
        const p3 = activeAtcPrefix.slice(0, 4);
        triggerAtcLookup(p3, (META && META.atc_labels && META.atc_labels[p3]) || p3);
      }
    });
    $("btnAtcCompareTop3").addEventListener("click", () => {
      const top3 = getFilteredDrugs().slice(0, 3);
      if (!top3.length) return;
      compareList = top3.map((d) => ({ id: d.id, atc1: d.shard || d.atc1, name: d.name }));
      savePersist();
      updateFavAndCompareBadges();
      renderDrugGrid();
      renderCompareTab();
      switchTab("compare");
    });

    $("btnFavToggle").addEventListener("click", () => {
      switchTab("formulary");
      const favBtn = $("flagFilterBar").querySelector('[data-flag="fav"]');
      if (activeFlags.has("fav")) {
        activeFlags.delete("fav");
        favBtn.classList.remove("active");
      } else {
        activeFlags.add("fav");
        favBtn.classList.add("active");
      }
      drugPage = 1;
      renderDrugGrid();
    });

    $("btnOpenCompareTab").addEventListener("click", () => switchTab("compare"));
    $("btnClearCompare").addEventListener("click", () => {
      compareList = [];
      savePersist();
      updateFavAndCompareBadges();
      renderDrugGrid();
      renderCompareTab();
    });

    let tmr2 = null;
    $("topicLocalFilter").addEventListener("input", (e) => {
      clearTimeout(tmr2);
      tmr2 = setTimeout(() => {
        topicQuery = e.target.value;
        topicPage = 1;
        renderTopicGrid();
      }, 140);
    });

    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.mlang));
    });
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.lang));
    });
    setDisplayLang(displayLang);

    $("btnModalClose").addEventListener("click", closeDetailModal);
    $("detailModal").addEventListener("click", (e) => {
      if (e.target === $("detailModal")) closeDetailModal();
    });
    $("btnRawPdfClose").addEventListener("click", () => $("rawPdfModal").classList.remove("open"));
    $("rawPdfModal").addEventListener("click", (e) => {
      if (e.target === $("rawPdfModal")) $("rawPdfModal").classList.remove("open");
    });
    $("btnCopyPdfPath").addEventListener("click", () => {
      if (!activeRawPdfPath) return;
      navigator.clipboard?.writeText(activeRawPdfPath);
      $("btnCopyPdfPath").textContent = "✅ 已複製路徑！";
      setTimeout(() => ($("btnCopyPdfPath").textContent = "📋 複製本機原檔路徑"), 1800);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("rawPdfModal").classList.contains("open")) $("rawPdfModal").classList.remove("open");
        else closeDetailModal();
      }
    });
    $("btnModalFav").addEventListener("click", () => {
      if (currentModalDrug) toggleFavorite(currentModalDrug.id);
    });
    $("btnModalCompare").addEventListener("click", () => {
      if (currentModalDrug) toggleCompare(currentModalDrug.id, currentModalDrug.atc1, currentModalDrug.name);
    });
  }

  // Expose clean API for Rx & Lab Clinical Reviewer (rx_reviewer.js)
  window.ADULT_FORMULARY_API = {
    getIndex: () => DRUG_INDEX,
    getMeta: () => META,
    getTopics: () => TOPICS,
    getDrugDetail,
    calcAdultMetrics,
    matchAdjRowToPatient,
    syncPatient: syncPatientFromExternal,
    openDrugModal,
    openTopicModal,
    highlightClinicalText,
    getLocalizedRaw,
    translateBatchToZh,
    trimCompleteSentence,
  };

  initTheme();
  initGlobalSearch();
  initEvents();
  renderPatientBar();
  initData();
})();
