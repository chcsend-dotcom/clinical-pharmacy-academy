(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  // --- Global App State ---
  let DRUG_INDEX = [];
  let META = null;
  let TOPICS = [];
  const SHARD_CACHE = {}; // { [atc1]: { [drugId]: detailObj } }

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

  // Favorites & Comparator (persisted)
  let favorites = new Set();
  let compareList = []; // array of { id, atc1, name }
  try {
    const f = JSON.parse(localStorage.getItem("cpa_adult_favs") || "[]");
    if (Array.isArray(f)) favorites = new Set(f);
    const c = JSON.parse(localStorage.getItem("cpa_adult_cmp") || "[]");
    if (Array.isArray(c)) compareList = c.slice(0, 3);
  } catch (_) {}

  // Modal & Language State ('zh' | 'en' | 'bi')
  let currentModalDrug = null;
  let currentModalTopic = null;
  let modalSectionFilter = "all";
  let displayLang = "zh";
  try {
    const sl = localStorage.getItem("cpa_formulary_lang");
    if (sl === "zh" || sl === "en" || sl === "bi") displayLang = sl;
  } catch (_) {}

  // Section Metadata
  const SECTION_DEFS = [
    { key: "boxed_warning", icon: "🚨", title: "黑框警訊 (Boxed Warning)", cls: "bbw", short: "黑框警訊" },
    { key: "adult_dosing", icon: "💊", title: "成人實證劑量 (Adult Dosing)", cls: "", short: "成人劑量" },
    { key: "indications", icon: "🎯", title: "核准適應症與非核准用途 (FDA / Off-Label Uses)", cls: "ok", short: "適應症" },
    { key: "renal_adj", icon: "🧪", title: "腎功能不全與透析劑量調整 (Renal & Dialysis)", cls: "adj", short: "腎臟調藥" },
    { key: "hepatic_adj", icon: "🫀", title: "肝功能不全劑量調整 (Hepatic Impairment)", cls: "adj", short: "肝臟調藥" },
    { key: "geriatric_obesity", icon: "👴", title: "高齡與肥胖成人調整 (Older Adult / Obesity)", cls: "adj", short: "高齡/肥胖" },
    { key: "contraindications", icon: "⛔", title: "絕對禁忌症 (Contraindications)", cls: "safety", short: "禁忌症" },
    { key: "precautions", icon: "⚠️", title: "重要警語與注意事項 (Warnings & Precautions)", cls: "safety", short: "警語" },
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

  // Comprehensive Clinical Pharmacology EN -> 繁體中文 Translator (strictly faithful to PDF values)
  const EN_ZH_RULES = [
    // Renal / Hepatic / Dialysis / Special Populations
    [/\bRenal impairment\s*\(adult and pediatric\):?/gi, "腎功能不全（成人適用重點）："],
    [/\bRenal impairment\b/gi, "腎功能不全"],
    [/\bAltered Kidney Function\b/gi, "腎功能異常"],
    [/\bAugmented renal clearance\b/gi, "腎臟廓清率亢進 (ARC)"],
    [/\bHepatic impairment\s*\(cirrhosis\):?/gi, "肝功能不全（肝硬化）："],
    [/\bHepatic impairment\b/gi, "肝功能不全"],
    [/\bOlder adults?\b/gi, "高齡成人"],
    [/\bGeriatric patients?\b/gi, "高齡病人"],
    [/\bProlonged intermittent renal replacement therapy\s*\(PIRRT\)/gi, "延長間歇性腎臟替代療法 (PIRRT)"],
    [/\bContinuous renal replacement therapy\s*\(CRRT\)/gi, "連續性腎臟替代療法 (CRRT)"],
    [/\bHybrid hemodialysis\b/gi, "混合式血液透析"],
    [/\bHemodialysis\b/gi, "血液透析 (HD)"],
    [/\bPeritoneal dialysis\b/gi, "腹膜透析 (PD)"],
    [/\bDialysis\b/gi, "透析治療"],
    [/\bAnephric patients?\b/gi, "無腎病人"],
    [/\bAnuric patients?\b/gi, "無尿病人"],
    [/\bCritically ill\s*\(continuous infusion\)/gi, "重症病人（連續靜脈輸注）"],
    [/\bCritically ill\s*\(intermittent infusion\)/gi, "重症病人（間歇靜脈輸注）"],
    [/\bCritically ill patients?\b/gi, "重症病人"],
    [/\bObesity\b/gi, "肥胖族群"],
    [/\bvolume overload\b/gi, "體液過載"],
    [/\bactual body weight\b/gi, "實際體重 (ABW)"],
    [/\bideal body weight\b/gi, "理想體重 (IBW)"],
    [/\badjusted body weight\b/gi, "校正體重 (AdjBW)"],
    [/\beffluent rates? of\b/gi, "透析廢液流速為"],
    [/\bpre-dialysis serum concentration\b/gi, "透析前血中濃度"],
    [/\badminister after dialysis on dialysis days\b/gi, "透析日應於透析結束後給藥"],
    [/\bafter dialysis ends or during final\b/gi, "於透析結束後或透析最後"],
    [/\binfused over last\b/gi, "於透析最後階段輸注"],
    [/\bdialysis should not delay dose\b/gi, "透析不應延遲首劑給藥"],
    [/\bmeasure trough ([a-z-]+) serum concentrations? to guide therapy\b/gi, "監測 $1 谷底血中濃度 (Trough) 以導引治療"],
    [/\bconcentration monitoring\b/gi, "血中濃度監測 (TDM)"],
    [/\bTherapeutic drug monitoring\b/gi, "治療藥物監測 (TDM)"],
    [/\bserum concentrations?\b/gi, "血中濃度"],
    [/\btrough concentrations?\b/gi, "谷底濃度 (Trough)"],
    [/\bpeak concentrations?\b/gi, "波峰濃度 (Peak)"],
    [/\bshould guide further (?:maintenance )?dosing\b/gi, "應以此導引後續維持劑量"],
    [/\bConsider decrease in dosage with\b/gi, "若合併以下情況應考慮減量："],
    [/\bAnother option is\b/gi, "另一替代方案為"],
    [/\bMaximum doses may not achieve therapeutic efficacy in this population\b/gi, "此族群即使給予最高劑量仍可能無法達到治療療效"],
    [/\bmay also consider switching to a non-renally eliminated agent\b/gi, "亦可考慮改用非經腎臟排除的藥物"],
    [/\bUse generally contraindicated\b/gi, "原則上禁用"],
    [/\bif treatment is necessary, closely monitor\b/gi, "若臨床必須治療，應密切監測"],
    [/\badjust the dose and dosing interval as needed to minimize toxicity due to dramatically increased half-life\b/gi, "因半衰期顯著延長，請依需要調整劑量與給藥間隔以降低毒性"],
    [/\bPatients older than age (\d+) years may take longer to respond to therapy and therefore may require longer duration of therapy compared to younger patients\b/gi, "年滿 $1 歲以上高齡病人對治療反應可能較慢，因此相較年輕成人可能需要較長療程"],

    // Dosing & Frequency Patterns
    [/\bGeneral Dosage Information\b/gi, "一般劑量原則"],
    [/\bImportant Note\b/gi, "重要安全提醒"],
    [/\bDosage guidance\b/gi, "給藥指引"],
    [/\bDosage form information\b/gi, "劑型重要提醒"],
    [/\bNormal Dosage\b/gi, "標準成人劑量"],
    [/\bLoading dose\b/gi, "負荷劑量 (Loading)"],
    [/\bInitial(?:ly)?,\s*/gi, "起始劑量："],
    [/\bMaintenance(?: dose)?,\s*/gi, "維持劑量："],
    [/\bMaintenance dose\b/gi, "維持劑量"],
    [/\bMaximum(?: single| daily| total)? dose\b/gi, "最高上限劑量"],
    [/\bMAX\b/g, "最高上限"],
    [/\bNo less than\b/gi, "不少於"],
    [/\bLess than\b/gi, "小於"],
    [/\bGreater than or equal to\b/gi, "大於或等於"],
    [/\bGreater than\b/gi, "大於"],
    [/\bor greater\b/gi, "或以上"],
    [/\bor less\b/gi, "或以下"],
    [/\bevery (\d+)\s*(?:to|–|-)\s*(\d+)\s*hours?\b/gi, "每 $1–$2 小時一次"],
    [/\bevery (\d+)\s*hours?\b/gi, "每 $1 小時一次 (Q$1H)"],
    [/\bevery (\d+)\s*days?\b/gi, "每 $1 天一次"],
    [/\bevery (\d+)\s*weeks?\b/gi, "每 $1 週一次"],
    [/\bonce daily\b/gi, "每日一次 (QD)"],
    [/\btwice daily\b/gi, "每日兩次 (BID)"],
    [/\b(?:three|3) times (?:a day|daily)\b/gi, "每日三次 (TID)"],
    [/\b(?:four|4) times (?:a day|daily)\b/gi, "每日四次 (QID)"],
    [/\bas needed\b/gi, "必要時 (PRN)"],
    [/\bwith the first bite of each main meal\b/gi, "隨每餐第一口食物服用"],
    [/\bwith food\b/gi, "隨餐服用"],
    [/\bwithout regard to (?:food|meals)\b/gi, "可空腹或隨餐服用"],
    [/\bon an empty stomach\b/gi, "空腹服用"],
    [/\binfused over\b/gi, "靜脈輸注時間"],
    [/\bintravenously\b/gi, "靜脈注射 (IV)"],
    [/\bintramuscularly\b/gi, "肌肉注射 (IM)"],
    [/\bsubcutaneously\b/gi, "皮下注射 (SC)"],
    [/\borally\b/gi, "口服 (PO)"],
    [/\btopically\b/gi, "局部外用"],
    [/\b(?:for|over) (\d+)\s*(?:to|–|-)\s*(\d+)\s*days?\b/gi, "連續 $1–$2 天"],
    [/\b(?:for|over) (\d+)\s*(?:to|–|-)\s*(\d+)\s*minutes?\b/gi, "持續 $1–$2 分鐘"],
    [/\bminutes?\b/gi, "分鐘"],
    [/\bhours?\b/gi, "小時"],
    [/\bweeks?\b/gi, "週"],
    [/\bmonths?\b/gi, "個月"],
    [/\bwithin the first\b/gi, "於最初"],

    // Safety, Contraindications, Warnings, Adverse Effects, Pregnancy, Monitoring
    [/\bare NOT interchangeable\b/gi, "「絕對不可互換使用」"],
    [/\bnot interchangeable\b/gi, "不可互換使用"],
    [/\bContraindicated in\b/gi, "禁用於"],
    [/\bContraindicated\b/gi, "絕對禁忌"],
    [/\bBlack Box Warning\b/gi, "黑框警訊 (Boxed Warning)"],
    [/\bBoxed Warning\b/gi, "黑框警訊"],
    [/\blife-threatening\b/gi, "危及生命"],
    [/\bfatal overdose\b/gi, "致命性過量"],
    [/\bAvoid use in\b/gi, "應避免用於"],
    [/\bAvoid use\b/gi, "避免使用"],
    [/\bDo not use\b/gi, "切勿使用"],
    [/\bUse with caution in\b/gi, "慎用於"],
    [/\bDiscontinue (?:immediately|therapy|use)\b/gi, "立即停藥"],
    [/\bhypersensitivity\b/gi, "過敏反應"],
    [/\banaphylaxis\b/gi, "全身性過敏性休克"],
    [/\bnephrotoxicity\b/gi, "腎毒性"],
    [/\bhepatotoxicity\b/gi, "肝毒性"],
    [/\bototoxicity\b/gi, "耳毒性"],
    [/\bneurotoxicity\b/gi, "神經毒性"],
    [/\bcardiotoxicity\b/gi, "心臟毒性"],
    [/\bmyelosuppression\b/gi, "骨髓抑制"],
    [/\bneutropenia\b/gi, "嗜中性白血球低下"],
    [/\bthrombocytopenia\b/gi, "血小板低下"],
    [/\banemia\b/gi, "貧血"],
    [/\bQT prolongation\b/gi, "QT 間期延長"],
    [/\btorsades de pointes\b/gi, "多型性心室頻脈 (TdP)"],
    [/\bserotonin syndrome\b/gi, "血清素症候群"],
    [/\blactic acidosis\b/gi, "乳酸中毒"],
    [/\brhabdomyolysis\b/gi, "橫紋肌溶解"],
    [/\binfusion(?:-related)? reactions?\b/gi, "輸注相關反應"],
    [/\bdermatologic reactions?, severe\b/gi, "嚴重皮膚不良反應"],
    [/\bextravasation\b/gi, "藥物外滲"],
    [/\bhypotension\b/gi, "低血壓"],
    [/\bhypertension\b/gi, "高血壓"],
    [/\bbradycardia\b/gi, "心搏過緩"],
    [/\btachycardia\b/gi, "心搏過速"],
    [/\bhyperkalemia\b/gi, "高血鉀"],
    [/\bhypokalemia\b/gi, "低血鉀"],
    [/\bhyponatremia\b/gi, "低血鈉"],
    [/\bhypoglycemia\b/gi, "低血糖"],
    [/\bbleeding\b/gi, "出血"],
    [/\bhemorrhage\b/gi, "大出血"],
    [/\bthrombosis\b/gi, "血栓形成"],
    [/\bseizures?\b/gi, "癲癇發作"],
    [/\bdiarrhea\b/gi, "腹瀉"],
    [/\bnausea\b/gi, "噁心"],
    [/\bvomiting\b/gi, "嘔吐"],
    [/\bconstipation\b/gi, "便秘"],
    [/\bheadache\b/gi, "頭痛"],
    [/\bdizziness\b/gi, "頭暈"],
    [/\bdrowsiness\b/gi, "嗜睡"],
    [/\bpruritus\b/gi, "搔癢"],
    [/\brash\b/gi, "皮疹"],
    [/\bPregnancy\b/gi, "懷孕期"],
    [/\bLactation\b/gi, "哺乳期"],
    [/\bBreastfeeding\b/gi, "母乳哺育"],
    [/\bteratogenic(?:ity)?\b/gi, "致畸胎風險"],

    // Common Adult Indications & Infections
    [/\bType 2 diabetes mellitus\b/gi, "第二型糖尿病 (T2DM)"],
    [/\bType 1 diabetes mellitus\b/gi, "第一型糖尿病 (T1DM)"],
    [/\bHeart failure\b/gi, "心衰竭 (HF)"],
    [/\bAtrial fibrillation\b/gi, "心房顫動 (AF)"],
    [/\bDeep vein thrombosis\b/gi, "深層靜脈血栓 (DVT)"],
    [/\bPulmonary embolism\b/gi, "肺栓塞 (PE)"],
    [/\bAcute coronary syndrome\b/gi, "急性冠心症 (ACS)"],
    [/\bMyocardial infarction\b/gi, "心肌梗塞 (MI)"],
    [/\bChronic kidney disease\b/gi, "慢性腎臟病 (CKD)"],
    [/\bAcute kidney injury\b/gi, "急性腎損傷 (AKI)"],
    [/\bCommunity-acquired pneumonia\b/gi, "社區型肺炎 (CAP)"],
    [/\bHospital-acquired pneumonia\b/gi, "院內肺炎 (HAP)"],
    [/\bPneumonia\b/gi, "肺炎"],
    [/\bBacterial meningitis\b/gi, "細菌性腦膜炎"],
    [/\bMeningitis\b/gi, "腦膜炎"],
    [/\bEndocarditis\b/gi, "心內膜炎"],
    [/\bBacteremia\b/gi, "菌血症"],
    [/\bSepticemia\b/gi, "敗血症"],
    [/\bSepsis\b/gi, "敗血症"],
    [/\bOsteomyelitis\b/gi, "骨髓炎"],
    [/\bUrinary tract infection\b/gi, "泌尿道感染 (UTI)"],
    [/\bSkin and soft tissue infection\b/gi, "皮膚與軟組織感染 (SSTI)"],
    [/\bClostridioides difficile(?:-associated diarrhea)?\b/gi, "艱難梭菌感染 (CDI)"],
    [/\bProphylaxis\b/gi, "預防性治療"],
    [/\bTreatment\b/gi, "治療"],
    [/\bMonitor\b/gi, "監測"],
  ];

  function translateClinicalEnToZh(raw) {
    if (!raw) return "";
    let t = String(raw);
    for (const [rx, rep] of EN_ZH_RULES) {
      t = t.replace(rx, rep);
    }
    return t;
  }

  function renderLocalizedClinicalText(raw, lang = displayLang) {
    if (!raw) return "";
    if (lang === "en") return highlightClinicalText(raw);
    if (lang === "zh") return highlightClinicalText(translateClinicalEnToZh(raw));
    // 'bi': side-by-side bilingual
    return `
      <div class="bilingual-grid">
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇹🇼 中文臨床對照</div>
          <div class="source-text">${highlightClinicalText(translateClinicalEnToZh(raw))}</div>
        </div>
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇺🇸 英文實證原文 (PDF)</div>
          <div class="source-text">${highlightClinicalText(raw)}</div>
        </div>
      </div>
    `;
  }

  function setDisplayLang(lang) {
    displayLang = lang;
    try { localStorage.setItem("cpa_formulary_lang", lang); } catch (_) {}
    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((b) => b.classList.toggle("active", b.dataset.mlang === lang));
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
    if (currentModalDrug) renderDrugModal();
    else if (currentModalTopic) renderTopicModalContent();
    renderCompareTab();
  }

  // Clinical Syntax Highlighter (modeled on Pediatric Clinical Hub)
  function highlightClinicalText(raw) {
    if (!raw) return "";
    let h = escapeHtml(raw);
    // Critical safety terms (EN + ZH)
    h = h.replace(
      /(「絕對不可互換使用」|不可互換使用|原則上禁用|絕對禁忌|禁用於|黑框警訊|危及生命|致命性過量|避免使用|切勿使用|立即停藥|腎毒性|肝毒性|耳毒性|全身性過敏性休克|乳酸中毒|橫紋肌溶解|血清素症候群|\b(?:contraindicated|black box|boxed warning|life-threatening|fatal|anaphylaxis|extravasation|necrosis|torsades de pointes|QT prolongation|serotonin syndrome|lactic acidosis|rhabdomyolysis|hepatotoxicity|nephrotoxicity|avoid use|do not use|not interchangeable)\b)/gi,
      '<span class="hl-danger">$1</span>'
    );
    // Strong recommendations / first-line
    h = h.replace(
      /\b(Strong recommendation|first-line|drug of choice|preferred|gold standard|FDA[- ]approved)\b/gi,
      '<span class="hl-strong">$1</span>'
    );
    // Dosing numbers + units
    h = h.replace(
      /(\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min))?|mcg\/kg(?:\/(?:min|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min|m2))?|mcg(?:\/(?:day|dose|min|hr))?|g(?:\/(?:day|dose))?|grams?|mL\/min(?:\/1\.73\s*m2)?|mEq\/L|mmol\/L|%|units?)\b)/gi,
      '<span class="dose-chip">$1</span>'
    );
    // Frequencies & max caps
    h = h.replace(
      /(\b(?:Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|PRN|once daily|twice daily|three times daily|four times daily|every\s+\d+(?:\s*(?:to|–|-)\s*\d+)?\s*(?:hours?|minutes?|days?|weeks?)|MAX(?:IMUM)?\s*(?:daily|single)?\s*(?:dose)?:?\s*\d+(?:,\d+)?(?:\.\d+)?\s*(?:mg|mcg|g|mL|units?)?(?:\/(?:day|dose))?)\b)/gi,
      '<span class="dose-chip">$1</span>'
    );
    // Routes
    h = h.replace(
      /\b(IV|IM|PO|SubQ|SUBQ|Intravenous|Intramuscular|Subcutaneous|Oral|Orally|Topical|Ophthalmic|Inhalation|Intranasal)\b/g,
      '<span class="route-chip">$1</span>'
    );
    // Renal/Lab biomarkers
    h = h.replace(
      /\b(CrCl|eGFR|SCr|Child-Pugh|INR|aPTT|anti-Xa|AUC\/MIC|QTc|ALT|AST|CBC|ANC|K\+|Na\+|Mg2\+|HD|CRRT|CAPD|PD)\b/g,
      '<span class="hl-diag">$1</span>'
    );
    return h;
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

    // Cockcroft-Gault dosing weight rule: ABW if < IBW; IBW if normal; AdjBW if > 120% IBW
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

    // CKD-EPI 2021 (Race-free)
    const kappa = isF ? 0.7 : 0.9;
    const alpha = isF ? -0.241 : -0.302;
    const ratio = scr / kappa;
    const egfr =
      142 *
      Math.pow(Math.min(ratio, 1), alpha) *
      Math.pow(Math.max(ratio, 1), -1.2) *
      Math.pow(0.9938, age) *
      (isF ? 1.012 : 1.0);

    return { age, w, h, scr, isF, ibw, adjbw, bmi, bsa, crcl, egfr, cgWeightLbl };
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
    if (pt.dialysis !== "none") alerts.push({ cls: "danger", text: `透析 (${pt.dialysis})：開啟藥典將自動高亮腎臟／透析調藥` });
    else if (m.crcl < 30) alerts.push({ cls: "danger", text: "CrCl <30：重度腎損，嚴密核對腎臟調藥與禁忌" });
    else if (m.crcl < 60) alerts.push({ cls: "warn", text: "CrCl 30–59：中度腎損，注意腎臟調藥" });
    if (pt.liver === "B" || pt.liver === "C") alerts.push({ cls: "danger", text: `肝硬化 Child-Pugh ${pt.liver}：自動高亮肝臟調藥` });
    if (m.age >= 65) alerts.push({ cls: "warn", text: "高齡 ≥65 歲：注意高齡減量與 Beers 風險" });
    if (m.bmi >= 30) alerts.push({ cls: "info", text: "肥胖 BMI ≥30：注意親脂／親水藥物體重計量" });
    if (pt.preg) alerts.push({ cls: "danger", text: "🤱 孕哺模式：自動高亮懷孕／哺乳安全欄" });

    $("adultAlerts").innerHTML = alerts.map((a) => `<span class="alert-pill ${a.cls}">${a.text}</span>`).join("");
    renderAdultCalculators();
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
        `收錄 ${DRUG_INDEX.length.toLocaleString()} 種成人藥物專論（整合 ${META.total_source_files.toLocaleString()} 份 DynaMed・UpToDate・Micromedex 成人文獻，已排除 ${META.excluded_pediatric_files} 份小兒檔案）＋ ${TOPICS.length} 篇成人臨床指引`;

      renderAtc1Bar();
      renderTopicCatBar();
      renderDrugGrid();
      renderTopicGrid();
      updateFavAndCompareBadges();
      renderCompareTab();

      // Check URL hash or query (?q=vancomycin or ?tab=topics)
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
          `<button class="filter-btn ${activeAtc1 === k ? "active" : ""}" data-atc1="${k}">${shortZh[k]} (${counts[k]})</button>`
      )
      .join("");

    $("atc1Bar").querySelectorAll("[data-atc1]").forEach((btn) => {
      btn.addEventListener("click", () => {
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
        if (!d.atc.some((c) => c.startsWith(activeAtcPrefix))) return false;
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
      list.sort((a, b) => b.sources.length - a.sources.length || b.n_files - a.n_files || a.name.localeCompare(b.name));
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
        if (d.flags.renal) flagPills.push('<span class="badge badge-warning">🧪 腎調藥</span>');
        if (d.flags.hepatic) flagPills.push('<span class="badge badge-warning">🫀 肝調藥</span>');
        if (d.flags.tdm) flagPills.push('<span class="badge badge-ok">⚡ TDM</span>');
        if (d.flags.preg) flagPills.push('<span class="badge badge-violet">🤱 孕哺</span>');

        const routeHtml = d.routes.slice(0, 3).map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ");
        const srcHtml = d.sources.map(sourceBadgeHtml).join(" ");

        return `
          <div class="drug-card" data-open-drug="${d.id}" data-atc1="${d.atc1}">
            <div class="drug-card-head">
              <div>
                <div class="drug-card-title">${escapeHtml(d.name)}</div>
                ${d.cls ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(d.cls)}</div>` : ""}
              </div>
              <div class="drug-card-actions">
                <button class="icon-btn ${isCmp ? "active" : ""}" data-cmp-drug="${d.id}" data-atc1="${d.atc1}" data-name="${escapeHtml(d.name)}" title="加入並排比較">⚖️</button>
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
              <div>${srcHtml} <span style="margin-left:4px;">(${d.n_files} 份文獻)</span></div>
              <span style="color:var(--primary);font-weight:700;">開啟成人專論 →</span>
            </div>
          </div>
        `;
      })
      .join("");

    // Bind card events
    $("drugListGrid").querySelectorAll("[data-open-drug]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-atc-click]") || e.target.closest("[data-cmp-drug]") || e.target.closest("[data-fav-drug]")) return;
        openDrugModal(card.dataset.openDrug, card.dataset.atc1);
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
        toggleCompare(btn.dataset.cmpDrug, btn.dataset.atc1, btn.dataset.name);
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

  // --- ATC Reverse Lookup ---
  function triggerAtcLookup(prefix, label) {
    activeAtcPrefix = prefix;
    activeAtcLabel = label || prefix;
    drugPage = 1;
    $("atcBanner").classList.add("show");
    $("atcBannerText").innerHTML = `<code>${escapeHtml(prefix)}</code> — ${escapeHtml(activeAtcLabel)}`;
    switchTab("formulary");
    renderDrugGrid();
  }

  function clearAtcLookup() {
    activeAtcPrefix = null;
    activeAtcLabel = "";
    $("atcBanner").classList.remove("show");
    drugPage = 1;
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

  function toggleCompare(drugId, atc1, name) {
    const idx = compareList.findIndex((x) => x.id === drugId);
    if (idx >= 0) {
      compareList.splice(idx, 1);
    } else {
      if (compareList.length >= 3) {
        alert("並排比較器最多支援 3 種成人藥物，請先移除其中一項。");
        return;
      }
      compareList.push({ id: drugId, atc1, name });
    }
    savePersist();
    updateFavAndCompareBadges();
    renderDrugGrid();
    renderCompareTab();
    if (currentModalDrug && currentModalDrug.id === drugId) {
      $("btnModalCompare").textContent = compareList.some((x) => x.id === drugId) ? "✓ 已在比較清單" : "⚖️ 加入比較";
    }
  }

  // --- Drug Detail Modal ---
  async function openDrugModal(drugId, atc1) {
    modalSectionFilter = "all";
    $("detailModal").classList.add("open");
    $("detailModalTitle").textContent = "載入中...";
    $("detailModalSub").textContent = "";
    $("detailModalBody").innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">⏳ 正在讀取成人藥典實證專論...</div>';
    $("btnModalCompare").style.display = "inline-flex";
    $("btnModalFav").style.display = "inline-flex";

    try {
      const detail = await getDrugDetail(drugId, atc1);
      if (!detail) throw new Error("找不到該藥品詳細資料");
      currentModalDrug = detail;
      renderDrugModal();
    } catch (err) {
      $("detailModalBody").innerHTML = `<div class="note-box danger">讀取失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  function renderDrugModal() {
    const d = currentModalDrug;
    if (!d) return;

    $("detailModalTitle").textContent = d.name;
    $("detailModalSub").textContent = [
      d.cls || "",
      d.brands ? `商品名: ${d.brands}` : "",
    ].filter(Boolean).join(" ｜ ") || "成人臨床藥典專論（Strictly Adult Evidence）";

    $("btnModalFav").textContent = favorites.has(d.id) ? "★ 已收藏" : "☆ 收藏";
    $("btnModalCompare").textContent = compareList.some((x) => x.id === d.id) ? "✓ 已在比較清單" : "⚖️ 加入比較";

    const m = calcAdultMetrics();
    const renalAlert = m.crcl < 60 || pt.dialysis !== "none";
    const hepaticAlert = pt.liver === "B" || pt.liver === "C";
    const pregAlert = pt.preg;

    const atcBtns = d.atc.length
      ? d.atc
          .map((c) => {
            const c4 = c.slice(0, 5);
            const lbl = (META && META.atc_labels && META.atc_labels[c4]) || c4;
            return `<button class="badge badge-atc" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c} (${escapeHtml(lbl)})</button>`;
          })
          .join(" ")
      : '<span class="badge badge-cat">無 ATC 碼</span>';

    const routesHtml = d.routes.length
      ? d.routes.map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ")
      : '<span class="badge badge-cat">詳見劑量欄</span>';

    const dddHtml = d.ddd && d.ddd.length
      ? `<span><b>📏 WHO DDD：</b> ${d.ddd.map((x) => `<span class="badge badge-info">${escapeHtml(x)}</span>`).join(" ")}</span>`
      : "";

    // Patient-aware banner
    const ptNotes = [];
    if (renalAlert && d.sections.renal_adj) ptNotes.push(`目前病人 CrCl ${fmt(m.crcl, 0)} mL/min${pt.dialysis !== "none" ? ` (${pt.dialysis})` : ""} → 請優先核對下方「腎功能與透析調藥」`);
    if (hepaticAlert && d.sections.hepatic_adj) ptNotes.push(`目前病人 Child-Pugh ${pt.liver} → 請優先核對下方「肝功能調藥」`);
    if (pregAlert && d.sections.pregnancy_lactation) ptNotes.push(`已啟用孕哺模式 → 請優先核對下方「懷孕與哺乳安全」`);

    const availDefs = SECTION_DEFS.filter((sd) => d.sections[sd.key] && d.sections[sd.key].length);

    let html = `
      <div class="meta-strip">
        <span><b>🧬 ATC 反查：</b> ${atcBtns}</span>
        <span><b>💉 途徑：</b> ${routesHtml}</span>
        ${dddHtml}
        <span style="margin-left:auto;">${d.sources.map(sourceBadgeHtml).join(" ")}</span>
      </div>
    `;

    if (ptNotes.length) {
      html += `<div class="note-box warn" style="margin-top:0;margin-bottom:12px;"><strong>🔔 病人參數連動提醒：</strong>${ptNotes.join(" ｜ ")}</div>`;
    }

    // Section Jump Pills
    html += `
      <div class="stage-pills">
        <button class="stage-btn ${modalSectionFilter === "all" ? "active" : ""}" data-msec="all">📄 全部章節 (${availDefs.length})</button>
        ${availDefs
          .map(
            (sd) =>
              `<button class="stage-btn ${modalSectionFilter === sd.key ? "active" : ""}" data-msec="${sd.key}">${sd.icon} ${sd.short}</button>`
          )
          .join("")}
      </div>
    `;

    for (const sd of availDefs) {
      if (modalSectionFilter !== "all" && modalSectionFilter !== sd.key) continue;
      let extraCls = sd.cls;
      let alertTag = "";
      if (sd.key === "renal_adj" && renalAlert) {
        extraCls += " pt-alert";
        alertTag = `<span class="badge badge-critical">🔔 符合目前病人腎功能 (CrCl ${fmt(m.crcl, 0)})</span>`;
      } else if (sd.key === "hepatic_adj" && hepaticAlert) {
        extraCls += " pt-alert";
        alertTag = `<span class="badge badge-critical">🔔 符合目前病人肝功能 (Child-Pugh ${pt.liver})</span>`;
      } else if (sd.key === "pregnancy_lactation" && pregAlert) {
        extraCls += " pt-alert";
        alertTag = `<span class="badge badge-critical">🔔 孕哺模式高亮</span>`;
      }

      const blocksHtml = d.sections[sd.key]
        .map(
          (blk) => `
          <div class="source-block">
            <div class="source-block-head">
              <span>${sourceBadgeHtml(blk.source)} <span style="color:var(--text-muted);margin-left:4px;">${escapeHtml(blk.label)}</span></span>
              <span style="font-size:11px;color:var(--text-muted);font-family:monospace;">${escapeHtml(blk.file)}</span>
            </div>
            ${displayLang === "bi" ? renderLocalizedClinicalText(blk.text, "bi") : `<div class="source-text">${renderLocalizedClinicalText(blk.text, displayLang)}</div>`}
          </div>
        `
        )
        .join("");

      html += `
        <div class="modal-section ${extraCls}">
          <h3 class="modal-section-title"><span>${sd.icon} ${sd.title}</span> ${alertTag}</h3>
          ${blocksHtml}
        </div>
      `;
    }

    html += `
      <div class="source-tag">
        <b>📚 嚴格實證來源（僅擷取自本機成人文獻，未包含任何小兒資料）：</b><br/>
        ${d.files.map((f) => `${sourceBadgeHtml(f.source)} <code>${escapeHtml(f.file)}</code>`).join(" &nbsp; ")}
      </div>
    `;

    $("detailModalBody").innerHTML = html;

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
                      <span>${escapeHtml(d.name)}</span>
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
                      const snippet = blks[0].text.slice(0, 900) + (blks[0].text.length > 900 ? " ..." : "");
                      return `<td>${renderLocalizedClinicalText(snippet, displayLang)}</td>`;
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
          <span style="font-family:monospace;font-size:11px;">${escapeHtml(t.filename.slice(0, 48))}</span>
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
  }

  function renderTopicModalContent() {
    const t = currentModalTopic;
    if (!t) return;
    $("detailModalTitle").textContent = t.title;
    $("detailModalSub").textContent = `DynaMed 成人臨床指引 ｜ ${t.category}${t.updated ? " ｜ Updated " + t.updated : ""}`;

    let html = "";
    if (t.overview) {
      html += `
        <div class="modal-section ok">
          <h3 class="modal-section-title">🎯 Overview &amp; Recommendations（總覽與建議）</h3>
          ${displayLang === "bi" ? renderLocalizedClinicalText(t.overview, "bi") : `<div class="source-text">${renderLocalizedClinicalText(t.overview, displayLang)}</div>`}
        </div>
      `;
    }
    if (t.evaluation) {
      html += `
        <div class="modal-section">
          <h3 class="modal-section-title">🔬 Evaluation &amp; Diagnosis（臨床評估與診斷）</h3>
          ${displayLang === "bi" ? renderLocalizedClinicalText(t.evaluation, "bi") : `<div class="source-text">${renderLocalizedClinicalText(t.evaluation, displayLang)}</div>`}
        </div>
      `;
    }
    if (t.management) {
      html += `
        <div class="modal-section adj">
          <h3 class="modal-section-title">💊 Management &amp; Treatment（實證治療與處置）</h3>
          ${displayLang === "bi" ? renderLocalizedClinicalText(t.management, "bi") : `<div class="source-text">${renderLocalizedClinicalText(t.management, displayLang)}</div>`}
        </div>
      `;
    }
    html += `<div class="source-tag"><b>實證來源 PDF：</b><code>${escapeHtml(t.filename)}</code></div>`;
    $("detailModalBody").innerHTML = html;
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
        <div class="note-box info">請搭配上方藥典內 Vancomycin / Gentamicin 專論之詳細腎功能分級表與 TDM 準則覆核。</div>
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
          <div class="sr-item" data-sr-drug="${d.id}" data-sr-atc1="${d.atc1}">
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
          openDrugModal(el.dataset.srDrug, el.dataset.srAtc1);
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

  // --- Tabs & Event Wiring ---
  function switchTab(tabName) {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  }

  function initEvents() {
    // Tabs
    $("navTabs").querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Patient bar inputs
    const bindPt = (id, key, isBool = false) => {
      $(id).addEventListener("input", () => {
        pt[key] = isBool ? $(id).checked : $(id).value;
        renderPatientBar();
      });
      $(id).addEventListener("change", () => {
        pt[key] = isBool ? $(id).checked : $(id).value;
        renderPatientBar();
      });
    };
    bindPt("ptAge", "age");
    bindPt("ptSex", "sex");
    bindPt("ptWeight", "weight");
    bindPt("ptHeight", "height");
    bindPt("ptScr", "scr");
    bindPt("ptLiver", "liver");
    bindPt("ptDialysis", "dialysis");
    bindPt("ptPreg", "preg", true);

    // Flag filters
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

    // Local drug search & route & sort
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

    // Favorites shortcut button in topbar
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

    // Compare tray & clear
    $("btnOpenCompareTab").addEventListener("click", () => switchTab("compare"));
    $("btnClearCompare").addEventListener("click", () => {
      compareList = [];
      savePersist();
      updateFavAndCompareBadges();
      renderDrugGrid();
      renderCompareTab();
    });

    // Topic local filter
    let tmr2 = null;
    $("topicLocalFilter").addEventListener("input", (e) => {
      clearTimeout(tmr2);
      tmr2 = setTimeout(() => {
        topicQuery = e.target.value;
        topicPage = 1;
        renderTopicGrid();
      }, 140);
    });

    // Modal & Comparator Language Toggle
    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.mlang));
    });
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.lang));
    });
    setDisplayLang(displayLang);

    // Modal controls
    $("btnModalClose").addEventListener("click", closeDetailModal);
    $("detailModal").addEventListener("click", (e) => {
      if (e.target === $("detailModal")) closeDetailModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDetailModal();
    });
    $("btnModalFav").addEventListener("click", () => {
      if (currentModalDrug) toggleFavorite(currentModalDrug.id);
    });
    $("btnModalCompare").addEventListener("click", () => {
      if (currentModalDrug) toggleCompare(currentModalDrug.id, currentModalDrug.atc1, currentModalDrug.name);
    });
  }

  // --- Bootstrap ---
  initTheme();
  initGlobalSearch();
  initEvents();
  renderPatientBar();
  initData();
})();
