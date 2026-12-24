(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
  const esc = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const SAMPLE_1 = `72歲男性，體重 65 kg，身高 168 cm，SCr 2.6 mg/dL，AST 42 U/L，ALT 38 U/L，K 5.8 mEq/L，Na 131 mEq/L，Albumin 2.7 g/dL，Total Ca 7.8 mg/dL，Plt 95k，Hb 9.2 g/dL。
目前處方用藥：
1. Vancomycin 1000 mg IV Q12H x 5 days (Trough 24.5 mcg/mL)
2. Apixaban 5 mg PO BID x 14 days
3. Spironolactone 25 mg PO QD x 30 days
4. Metformin 850 mg PO BID x 30 days
5. Piperacillin-tazobactam 4.5 g IV Q6H x 5 days`;

  const SAMPLE_2 = `58歲女性，體重 58 kg，身高 158 cm，肝硬化 Child-Pugh C，SCr 1.4 mg/dL，AST 148 U/L，ALT 280 U/L，ALP 115 U/L，Total Bilirubin 4.2 mg/dL，INR 2.1，Albumin 2.4 g/dL，Plt 68k。
目前處方用藥：
1. Acetaminophen 1000 mg PO Q6H x 7 days
2. Ibuprofen 400 mg PO TID x 5 days
3. Rivaroxaban 20 mg PO QD x 30 days
4. Atorvastatin 40 mg PO QD x 30 days`;

  let lastParsedPt = null;
  const selectedAllergies = new Set();
  const selectedDiseases = new Set();

  // --- Medi-Span Level Allergy & Cross-Reactivity Matrix ---
  const ALLERGY_RULES = {
    penicillin: {
      label: "Penicillin 盤尼西林過敏",
      direct: /\b(?:penicillin|amoxicillin|ampicillin|piperacillin|oxacillin|nafcillin|dicloxacillin|ticarcillin|augmentin|unasyn|tazocin)\b/i,
      cross: /\b(?:cephalexin|cefadroxil|cefazolin|cefuroxime|ceftriaxone|cefotaxime|ceftazidime|cefepime|meropenem|imipenem|ertapenem)\b/i,
      directMsg: "屬於 Penicillin 類抗生素，對盤尼西林過敏病人為絕對禁忌（高過敏性休克風險）！",
      crossMsg: "為 β-lactam 類藥物（頭孢菌素／碳青黴烯）：交叉過敏率低（<1–2%，主要取決於 R1 側鏈相似度），若非嚴重 IgE 休克或 SJS/TEN 史可審慎評估選用不同側鏈藥物。",
    },
    cephalosporin: {
      label: "Cephalosporin 頭孢菌素過敏",
      direct: /\b(?:cefazolin|cephalexin|cefuroxime|ceftriaxone|cefotaxime|ceftazidime|cefepime|ceftaroline|ceftolozane)\b/i,
      cross: /\b(?:amoxicillin|ampicillin|piperacillin|aztreonam)\b/i,
      directMsg: "屬於頭孢菌素類，請核對 R1 側鏈是否相同，嚴重過敏史應避免使用！",
      crossMsg: "注意 Ceftazidime 與 Aztreonam 共用相同 R1 側鏈具交叉過敏風險。",
    },
    sulfa: {
      label: "Sulfonamide 磺胺類過敏",
      direct: /\b(?:sulfamethoxazole|sulfadiazine|sulfasalazine|baktar|co-trimoxazole|trimethoprim)\b/i,
      cross: /\b(?:furosemide|hydrochlorothiazide|chlorthalidone|acetazolamide|celecoxib|glimepiride|glyburide)\b/i,
      directMsg: "屬於抗菌磺胺類 (Sulfonamide antimicrobial)，磺胺過敏病人應禁用！",
      crossMsg: "為非抗菌磺胺衍生物（如利尿劑、Celecoxib）：臨床交叉過敏極罕見（除曾發生 SJS/TEN 外通常非絕對禁忌），仍建議衛教觀察皮疹。",
    },
    nsaid: {
      label: "NSAID / Aspirin 過敏",
      direct: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|indomethacin|meloxicam|celecoxib|etoricoxib|aspirin|piroxicam|mefenamic)\b/i,
      cross: null,
      directMsg: "屬於 NSAID / Aspirin 類藥物，具高度交叉過敏、氣喘誘發 (AERD) 與血管性水腫風險，建議改用 Acetaminophen 或非 NSAID 止痛藥。",
    },
    vancomycin: {
      label: "Vancomycin 過敏",
      direct: /\b(?:vancomycin)\b/i,
      cross: /\b(?:teicoplanin)\b/i,
      directMsg: "請區分「輸注反應 (Red Man Syndrome，可降速至 ≥2 小時並加抗組織胺)」與「真性 IgE 過敏／DRESS／SJS（應改用 Linezolid 或 Daptomycin）」。",
      crossMsg: "Teicoplanin 與 Vancomycin 同屬 Glycopeptide 類，曾發生嚴重過敏者需審慎評估。",
    },
    fluoroquinolone: {
      label: "Fluoroquinolone 過敏",
      direct: /\b(?:ciprofloxacin|levofloxacin|moxifloxacin|ofloxacin|norfloxacin)\b/i,
      cross: null,
      directMsg: "屬於 Fluoroquinolone 類，對該類過敏病人建議避免同類藥物並更換其他抗菌類別。",
    },
    opioid: {
      label: "Opioid 類鴉片過敏",
      direct: /\b(?:morphine|codeine|hydromorphone|oxycodone|fentanyl|meperidine|tramadol|methadone)\b/i,
      cross: null,
      directMsg: "請區分「肥大細胞組織胺釋放（皮膚搔癢，非真性過敏）」與「真性過敏」；若對 Morphine 過敏可考慮改用不同化學結構之 Fentanyl。",
    },
  };

  // --- Medi-Span Level Drug-Disease Contraindication Matrix ---
  const DISEASE_RULES = [
    { key: "hf", label: "心衰竭 (HFrEF)", rx: /\b(?:ibuprofen|naproxen|diclofenac|ketorolac|celecoxib|indomethacin|meloxicam|pioglitazone|rosiglitazone|cilostazol|diltiazem|verapamil|flecainide|propafenone|saxagliptin)\b/i, msg: "心衰竭 (HFrEF) 禁忌／應避免使用：可能導致體液滯留、負性肌力或惡化心衰竭住院風險。" },
    { key: "asthma", label: "氣喘 / COPD", rx: /\b(?:propranolol|nadolol|timolol|sotalol|carvedilol|labetalol|aspirin|ibuprofen|naproxen|ketorolac)\b/i, msg: "氣喘／氣道高反應病人慎用或禁用（非選擇性 β-blocker 恐誘發支氣管痙攣；NSAID 恐誘發 AERD）。" },
    { key: "cirrhosis", label: "肝硬化", rx: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|celecoxib|rivaroxaban|edoxaban|methotrexate|isoniazid|valpro|acetaminophen)\b/i, msg: "肝硬化高警訊藥物：NSAID 恐誘發 HRS-AKI 與靜脈曲張出血；Child-Pugh B/C 禁用 Rivaroxaban；Acetaminophen 每日總量上限須 ≤2 g。" },
    { key: "gib", label: "消化性潰瘍 / 出血", rx: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|indomethacin|aspirin|clopidogrel|warfarin|apixaban|rivaroxaban|dabigatran|edoxaban|enoxaparin|heparin)\b/i, msg: "消化道出血／潰瘍高風險藥物：建議避免 NSAID，若必須使用抗凝／抗血小板劑請併開 PPI 護胃並密切追蹤 Hb。" },
    { key: "qtc", label: "QTc 延長病史", rx: /\b(?:amiodarone|sotalol|dofetilide|haloperidol|quetiapine|olanzapine|ziprasidone|levofloxacin|moxifloxacin|azithromycin|clarithromycin|fluconazole|voriconazole|ondansetron|methadone|citalopram|escitalopram)\b/i, msg: "具 QTc 延長與 Torsades de Pointes (TdP) 風險：務必監測心電圖 QTc 並維持血鉀 K⁺ ≥4.0、血鎂 Mg²⁺ ≥2.0。" },
    { key: "mg", label: "重症肌無力 (MG)", rx: /\b(?:ciprofloxacin|levofloxacin|moxifloxacin|azithromycin|clarithromycin|erythromycin|gentamicin|tobramycin|amikacin|magnesium|propranolol|procainamide)\b/i, msg: "重症肌無力 (MG) 絕對／相對禁忌藥物：可能惡化肌無力甚至誘發肌無力危象！" },
    { key: "g6pd", label: "G6PD 缺乏症", rx: /\b(?:rasburicase|sulfamethoxazole|dapsone|primaquine|nitrofurantoin|methylene blue|ciprofloxacin)\b/i, msg: "G6PD 缺乏症高溶血風險藥物（特別是 Rasburicase、磺胺類、Primaquine、Nitrofurantoin 為禁忌）！" },
  ];

  async function extractFileText(file) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (ext === "txt" || ext === "csv" || ext === "md") return await file.text();
    if (ext === "docx") {
      if (!window.JSZip) throw new Error("Word (.docx) 解析模組載入中，請稍候 2 秒再試。");
      const buf = await file.arrayBuffer();
      const zip = await window.JSZip.loadAsync(buf);
      const xmlFile = zip.file("word/document.xml");
      if (!xmlFile) throw new Error("無效的 .docx 檔案");
      const doc = new DOMParser().parseFromString(await xmlFile.async("string"), "application/xml");
      return [...doc.getElementsByTagName("w:p")]
        .map((p) => [...p.getElementsByTagName("w:t")].map((t) => t.textContent || "").join(""))
        .filter((x) => x.trim())
        .join("\n");
    }
    if (ext === "pdf") {
      if (!window.pdfjsLib) throw new Error("PDF 解析模組載入中，請稍候 2 秒再試。");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages = [];
      for (let i = 1; i <= Math.min(pdf.numPages, 20); i++) {
        const pg = await pdf.getPage(i);
        const content = await pg.getTextContent();
        pages.push(content.items.map((it) => it.str).join(" "));
      }
      return pages.join("\n");
    }
    throw new Error(`不支援的檔案格式：.${ext}`);
  }

  function parsePatientAndLabs(text) {
    const out = {
      age: null, sex: null, weight: null, height: null, scr: null,
      ast: null, alt: null, alp: null, tbil: null, inr: null, alb: null,
      k: null, na: null, ca: null, mg: null, hb: null, plt: null, wbc: null, hba1c: null, vancTrough: null,
      liver: "normal", liverExplicit: false,
      dialysis: "none", preg: false,
    };

    const mAge = text.match(/(\d{2,3})\s*(?:歲|y\/o|yo|yr|years?\s*old)/i) || text.match(/(?:Age|年齡)\s*[:：=]?\s*(\d{2,3})/i);
    if (mAge) out.age = Number(mAge[1]);

    if (/(?:女性|女\b|female|\bF\b(?=\s*[,，/]))/i.test(text)) out.sex = "F";
    else if (/(?:男性|男\b|male|\bM\b(?=\s*[,，/]))/i.test(text)) out.sex = "M";

    const mWt = text.match(/(?:體重|BW|WT|Weight)\s*[:：=]?\s*(\d{2,3}(?:\.\d+)?)\s*kg/i) || text.match(/\b(\d{2,3}(?:\.\d+)?)\s*kg\b/i);
    if (mWt) out.weight = Number(mWt[1]);

    const mHt = text.match(/(?:身高|BH|HT|Height)\s*[:：=]?\s*(\d{3}(?:\.\d+)?)\s*cm/i) || text.match(/\b(\d{3})\s*cm\b/i);
    if (mHt) out.height = Number(mHt[1]);

    const grabNum = (rx) => { const m = text.match(rx); return m ? Number(m[1]) : null; };
    out.scr = grabNum(/(?:SCr|Scr|Creatinine|肌酸酐)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.ast = grabNum(/\b(?:AST|GOT)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.alt = grabNum(/\b(?:ALT|GPT)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.alp = grabNum(/\b(?:ALP|Alk[- ]?P|鹼性磷酸酶)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.tbil = grabNum(/(?:T-?Bil|Total\s*Bilirubin|總膽紅素)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.inr = grabNum(/\bINR\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.alb = grabNum(/(?:Albumin|Alb|白蛋白)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.k = grabNum(/(?:^|[\s,，;；])(?:K\+?|\bPotassium|血鉀)\s*[:：=]?\s*(\d+(?:\.\d+)?)/im);
    out.na = grabNum(/(?:^|[\s,，;；])(?:Na\+?|\bSodium|血鈉)\s*[:：=]?\s*(\d{2,3}(?:\.\d+)?)/im);
    out.ca = grabNum(/(?:Total\s*Ca|Ca2?\+|血鈣)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.mg = grabNum(/(?:\bMg2?\+|血鎂)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.hb = grabNum(/(?:\bHb|\bHgb|血紅素)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.hba1c = grabNum(/(?:HbA1c|A1C)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.vancTrough = grabNum(/(?:Trough|谷底濃度)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);

    const mPlt = text.match(/(?:\bPlt|Platelet|血小板)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(k|K)?/i);
    if (mPlt) {
      let val = Number(mPlt[1]);
      if (mPlt[2] || val < 1000) val = val * 1000;
      out.plt = val;
    }

    const mCp = text.match(/Child[- ]?Pugh\s*(?:Class\s*)?([ABC])\b/i);
    if (mCp) { out.liver = mCp[1].toUpperCase(); out.liverExplicit = true; }
    else if (/(?:肝硬化|cirrhosis)/i.test(text)) { out.liver = "B"; out.liverExplicit = true; }

    if (/\b(?:CRRT|CVVH|CVVHDF)\b/i.test(text)) out.dialysis = "CRRT";
    else if (/(?:血液透析|\bHD\b|hemodialysis)/i.test(text)) out.dialysis = "HD";
    else if (/(?:腹膜透析|\bCAPD\b|\bPD\b|peritoneal dialysis)/i.test(text)) out.dialysis = "PD";

    if (/(?:懷孕|孕婦|妊娠|哺乳|pregnant|pregnancy|lactation|breastfeeding)/i.test(text)) out.preg = true;
    return out;
  }

  function parseOrderedDrugs(text, drugIndex) {
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const found = [];
    const seenIds = new Set();
    const sorted = [...drugIndex].sort((a, b) => b.name.length - a.name.length);

    for (const ln of lines) {
      const lowLn = ln.toLowerCase();
      for (const d of sorted) {
        if (seenIds.has(d.id)) continue;
        const nm = d.name.toLowerCase();
        if (nm.length < 4) continue;
        const variants = [nm];
        if (nm.includes(" and ")) variants.push(nm.replace(/ and /g, "-"), nm.replace(/ and /g, "/"));
        if (nm.includes("+")) variants.push(nm.replace(/\+/g, "-"), nm.replace(/\+/g, " "));

        let matched = false;
        for (const v of variants) {
          const idx = lowLn.indexOf(v);
          if (idx >= 0) {
            const before = idx === 0 ? " " : lowLn[idx - 1];
            const after = idx + v.length >= lowLn.length ? " " : lowLn[idx + v.length];
            if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) { matched = true; break; }
          }
        }
        if (!matched) continue;

        seenIds.add(d.id);
        const doseM = ln.match(/(\d+(?:\.\d+)?\s*(?:mg|mcg|gm|g|mL|units?|IU|mEq))/i);
        const freqM = ln.match(/\b(Q\d+(?:–|-)?\d*H|QD|BID|TID|QID|QOD|QHS|PRN|STAT|QW|once daily|twice daily|daily)\b/i);
        const routeM = ln.match(/\b(IVD|IVF|IVGTT|IVP|IV|PO|IM|SC|SubQ|Topical|Inhaled|SL)\b/i);
        const durM = ln.match(/(?:x|×|for|共)\s*(\d+)\s*(?:days?|d\b|天|週|weeks?)/i) || ln.match(/Day\s*(\d+)/i);

        let routeNorm = routeM ? routeM[1].toUpperCase() : "";
        if (/^(?:IVD|IVF|IVGTT|IVP)$/.test(routeNorm)) routeNorm = "IV";

        found.push({
          drug: d,
          rawLine: ln,
          dose: doseM ? doseM[1].replace(/gm\b/i, "g") : "未標明劑量",
          freq: freqM ? freqM[1].toUpperCase() : "未標明頻次",
          route: routeNorm,
          duration: durM ? `${durM[1]} 天` : "",
        });
      }
    }
    return found;
  }

  async function runRxReview() {
    const api = window.ADULT_FORMULARY_API;
    if (!api) return;
    const text = ($("rxFreeText").value || "").trim();
    if (!text) {
      $("rxReportWrap").innerHTML = '<div class="note-box warn">請先輸入病人用藥與檢驗資料，或上傳 TXT / Word / PDF 檔案。</div>';
      return;
    }

    $("rxReportWrap").innerHTML = '<div class="card" style="text-align:center;padding:28px;color:var(--text-muted);">⏳ 正在執行 Medi-Span 級 7 大臨床決策引擎比對（3,142 成人藥典 × 413 成人指引）...</div>';

    const parsed = parsePatientAndLabs(text);
    lastParsedPt = parsed;

    // Track EXACTLY which demographics were assumed vs user-provided!
    const assumedNotes = [];
    const missingLabs = [];

    const effAge = parsed.age ?? 65;
    if (parsed.age === null) assumedNotes.push("未輸入「年齡」→ 暫以 65 歲假設（可能影響 CrCl 與高齡風險判定）");

    const effSex = parsed.sex ?? "M";
    if (parsed.sex === null) assumedNotes.push("未輸入「性別」→ 暫以男性 (M) 假設（女性 CrCl 需 ×0.85）");

    const effW = parsed.weight ?? 70;
    if (parsed.weight === null) assumedNotes.push("未輸入「體重 (kg)」→ 目前暫以 70 kg 假設估算 CrCl！請務必補填真實體重以精準計算 CrCl 與依體重計量藥物（如 Vancomycin mg/kg）");

    const effH = parsed.height ?? 170;
    if (parsed.height === null) assumedNotes.push("未輸入「身高 (cm)」→ 暫以 170 cm 假設估算 IBW / AdjBW / BMI");

    const effScr = parsed.scr ?? 1.0;
    if (parsed.scr === null) assumedNotes.push("未輸入「SCr (肌酸酐)」→ 暫以 1.0 mg/dL 假設，建議補填 SCr 以精確審查腎臟調藥！");

    const isF = effSex === "F";
    const ibw = Math.max(35, (isF ? 45.5 : 50) + 2.3 * Math.max(0, effH / 2.54 - 60));
    const adjbw = ibw + 0.4 * (effW - ibw);
    const cgW = effW > ibw * 1.2 ? adjbw : effW >= ibw ? ibw : effW;
    const crcl = ((140 - effAge) * cgW) / (72 * effScr) * (isF ? 0.85 : 1.0);
    const bmi = effW / ((effH / 100) * (effH / 100));

    // Combine quick-select comorbidities with free-text keywords
    const activeDiseases = new Set(selectedDiseases);
    if (parsed.liverExplicit || /(?:肝硬化|cirrhosis)/i.test(text)) activeDiseases.add("cirrhosis");
    if (/(?:心衰竭|HFrEF|CHF)/i.test(text)) activeDiseases.add("hf");
    if (/(?:氣喘|asthma|COPD)/i.test(text)) activeDiseases.add("asthma");
    if (/(?:重症肌無力|myasthenia)/i.test(text)) activeDiseases.add("mg");
    if (/(?:G6PD|蠶豆症)/i.test(text)) activeDiseases.add("g6pd");

    const effMetrics = {
      age: effAge, w: effW, h: effH, scr: effScr, isF, ibw, adjbw, bmi, crcl, egfr: crcl,
      liver: parsed.liverExplicit ? parsed.liver : (activeDiseases.has("cirrhosis") ? "B" : "normal"),
      dialysis: parsed.dialysis,
      preg: parsed.preg,
    };

    const orders = parseOrderedDrugs(text, api.getIndex());
    const details = await Promise.all(orders.map((o) => api.getDrugDetail(o.drug.id, o.drug.shard || o.drug.atc1)));
    const topics = api.getTopics();

    // Drug-specific missing required labs check!
    const orderedNamesLower = orders.map((o) => o.drug.name.toLowerCase());
    if (orderedNamesLower.some((n) => n.includes("vancomycin"))) {
      if (parsed.weight === null) missingLabs.push("使用 Vancomycin：極需「真實體重 (kg)」以計算 20–25 mg/kg 負荷劑量與 15 mg/kg 維持劑量");
      if (parsed.vancTrough === null) missingLabs.push("使用 Vancomycin：建議補填「Vancomycin Trough / AUC」血中濃度與「已使用天數」以導引下劑時機");
    }
    if (orderedNamesLower.some((n) => n.includes("acyclovir") || n.includes("valacyclovir"))) {
      if (parsed.weight === null) missingLabs.push("使用 Acyclovir：若改靜脈給藥需「理想體重 (IBW)」，且建議提供「適應症（帶狀皰疹 vs 單純皰疹）」與「使用天數」");
    }
    if (orderedNamesLower.some((n) => /apixaban|rivaroxaban|dabigatran|edoxaban|warfarin/.test(n))) {
      if (parsed.hb === null || parsed.plt === null) missingLabs.push("使用抗凝劑 (DOAC/Warfarin)：建議提供「Hb、Plt（出血風險）」與「AST/ALT/T-Bil（肝功能）」");
      if (orderedNamesLower.some((n) => n.includes("warfarin")) && parsed.inr === null) missingLabs.push("使用 Warfarin：缺少「INR」數值，請補填以評估抗凝達標或過量");
    }
    if (orderedNamesLower.some((n) => /spironolactone|lisinopril|enalapril|ramipril|losartan|valsartan|irbesartan|candesartan/.test(n)) && parsed.k === null) {
      missingLabs.push("使用影響血鉀藥物 (RAASi / 保鉀利尿劑)：缺少「血鉀 K⁺」數值，請補填以防高血鉀");
    }
    if (orderedNamesLower.some((n) => /atorvastatin|rosuvastatin|simvastatin|acetaminophen|methotrexate|voriconazole|amiodarone/.test(n)) && parsed.ast === null && parsed.alt === null) {
      missingLabs.push("使用潛在肝毒性藥物：缺少「AST / ALT / ALP / T-Bil」肝功能數值（若有異常可連動 R-Ratio 肝毒性分型）");
    }

    // Pre-translate matched drug adjustment/safety snippets to 100% Traditional Chinese
    const toZh = [];
    const orderedNames = orders.map((o) => o.drug.name);
    details.forEach((det) => {
      if (!det) return;
      (det.adj_table || []).forEach((r) => { toZh.push(r.cond); toZh.push(r.action); });
      if (det.dosing_table && det.dosing_table[0]) toZh.push(api.trimCompleteSentence(det.dosing_table[0].dose, 380));
      if (det.sections.boxed_warning && det.sections.boxed_warning[0]) toZh.push(api.trimCompleteSentence(det.sections.boxed_warning[0].text, 380));
      if (det.sections.monitoring && det.sections.monitoring[0]) toZh.push(api.trimCompleteSentence(det.sections.monitoring[0].text, 380));
    });
    await api.translateBatchToZh(toZh, orderedNames);

    // --- Medi-Span Engine 1: Allergy & Cross-Sensitivity Alerts ---
    const allergyAlerts = [];
    for (const aKey of selectedAllergies) {
      const rule = ALLERGY_RULES[aKey];
      if (!rule) continue;
      for (const o of orders) {
        if (rule.direct.test(o.drug.name)) {
          allergyAlerts.push({ sev: "danger", drug: o.drug.name, label: rule.label, msg: rule.directMsg });
        } else if (rule.cross && rule.cross.test(o.drug.name)) {
          allergyAlerts.push({ sev: "warn", drug: o.drug.name, label: `${rule.label}（交叉過敏評估）`, msg: rule.crossMsg });
        }
      }
    }

    // --- Medi-Span Engine 2: Drug-Disease Contraindication Alerts ---
    const diseaseAlerts = [];
    for (const dr of DISEASE_RULES) {
      if (!activeDiseases.has(dr.key)) continue;
      for (const o of orders) {
        if (dr.rx.test(o.drug.name)) {
          diseaseAlerts.push({ sev: "danger", drug: o.drug.name, disease: dr.label, msg: dr.msg });
        }
      }
    }

    // --- Medi-Span Engine 3: Lab Conflicts + One-Click MDCalc Triggers ---
    const labFindings = [];
    const findTopic = (kw) => topics.find((t) => t.title.toLowerCase().includes(kw.toLowerCase()));

    if (effMetrics.crcl < 30 || effMetrics.dialysis !== "none") {
      labFindings.push({
        sev: "danger",
        title: `重度腎功能不全 / 透析 (CrCl ${fmt(effMetrics.crcl, 0)} mL/min${parsed.weight === null ? " [暫以 70 kg 假設]" : ""}${effMetrics.dialysis !== "none" ? ", " + effMetrics.dialysis : ""})`,
        detail: "所有經腎排除藥物皆須嚴格減量、拉長間隔或停藥（如 Acyclovir、Vancomycin、Metformin、DOAC、NSAID、保鉀利尿劑）。",
        topic: findTopic("acute kidney injury") || findTopic("chronic kidney disease"),
        calcId: "calc-fena",
        calcLabel: "🧪 開啟 FENa / AKI 鑑別計算機",
      });
    } else if (effMetrics.crcl < 60) {
      labFindings.push({
        sev: "warn",
        title: `中度腎功能不全 (CrCl ${fmt(effMetrics.crcl, 0)} mL/min${parsed.weight === null ? " [暫以 70 kg 假設]" : ""})`,
        detail: "多數腎臟排除抗菌藥與抗凝劑須依 CrCl 調整頻次或劑量。",
        topic: findTopic("chronic kidney disease"),
      });
    }
    if (parsed.alt !== null && parsed.alp !== null && (parsed.alt > 40 || parsed.alp > 120)) {
      const rVal = (parsed.alt / 40) / (parsed.alp / 120);
      const rType = rVal >= 5 ? "肝細胞型 (Hepatocellular)" : rVal <= 2 ? "膽汁鬱積型 (Cholestatic)" : "混合型 (Mixed)";
      labFindings.push({
        sev: "danger",
        title: `疑似藥物性肝損傷 (DILI) — 自動算得 R-Ratio = ${fmt(rVal, 2)}（${rType}）`,
        detail: `依 ALT ${parsed.alt} (ULN 40) 與 ALP ${parsed.alp} (ULN 120) 估算 R-Ratio 為 ${fmt(rVal, 2)}；建議使用 Naranjo 量表與 R-Ratio 計算機進一步檢視可疑肝毒性用藥！`,
        topic: findTopic("abnormal liver") || findTopic("drug-induced liver"),
        calcId: "calc-rratio",
        calcLabel: "🫀 開啟 R-Ratio 肝毒性計算機",
      });
    } else if (effMetrics.liver !== "normal" || (parsed.ast && parsed.ast > 120) || (parsed.alt && parsed.alt > 120)) {
      labFindings.push({
        sev: "danger",
        title: `肝功能異常 / 肝硬化 (${effMetrics.liver !== "normal" ? "Child-Pugh " + effMetrics.liver : `AST ${parsed.ast || "-"} / ALT ${parsed.alt || "-"}`})`,
        detail: "請核對肝臟代謝與肝毒性藥物（Acetaminophen ≤2 g/day、禁用 NSAID、Child-Pugh B/C 禁用 Rivaroxaban），並建議補填 ALP 以計算 R-Ratio 肝毒性分型。",
        topic: findTopic("abnormal liver") || findTopic("cirrhosis"),
        calcId: "calc-rratio",
        calcLabel: "🫀 開啟 R-Ratio / MELD 3.0 計算機",
      });
    }
    if (parsed.k !== null && parsed.k >= 5.5) {
      labFindings.push({ sev: "danger", title: `高血鉀危急值 (K⁺ = ${parsed.k} mEq/L)`, detail: "立即停用／檢視 Spironolactone、ACEi/ARB、NSAID、TMP-SMX，評估心電圖與降鉀處置。", topic: findTopic("hyperkalemia") });
    }
    if (parsed.na !== null && parsed.na < 135) {
      labFindings.push({ sev: "warn", title: `低血鈉 (Na⁺ = ${parsed.na} mEq/L)`, detail: "評估體液狀態與可能引起 SIADH 之藥物，矯正速度勿超過 6–8 mEq/L/24h。", topic: findTopic("hyponatremia") });
    }
    if (parsed.ca !== null && parsed.alb !== null) {
      const corrCa = parsed.ca + 0.8 * (4.0 - parsed.alb);
      labFindings.push({ sev: corrCa < 8.5 || corrCa > 10.5 ? "warn" : "ok", title: `校正血鈣 = ${fmt(corrCa, 2)} mg/dL（總 Ca ${parsed.ca} / Albumin ${parsed.alb}）`, detail: corrCa < 8.5 ? "校正後仍偏低，評估低血鈣與血鎂。" : corrCa > 10.5 ? "校正後偏高，評估高血鈣原因。" : "白蛋白校正後落於正常範圍。", topic: null });
    }
    if (parsed.plt !== null && parsed.plt < 150000) {
      labFindings.push({ sev: parsed.plt < 100000 ? "danger" : "warn", title: `血小板低下 (Plt = ${parsed.plt.toLocaleString()} /μL)`, detail: "高度警覺出血風險與藥物誘發血小板低下（HIT、Linezolid、Piperacillin、Vancomycin）。", topic: findTopic("thrombocytopenia"), calcId: "calc-4ts", calcLabel: "🩸 開啟 4Ts HIT 評分" });
    }
    if (parsed.hb !== null && parsed.hb < 10) {
      labFindings.push({ sev: "warn", title: `貧血 (Hb = ${parsed.hb} g/dL)`, detail: "併用抗凝劑或 NSAID 須密切追蹤腸胃道出血徵象。", topic: findTopic("anemia in adults") });
    }
    if (parsed.vancTrough !== null && parsed.vancTrough > 20) {
      labFindings.push({ sev: "danger", title: `Vancomycin Trough 過高 (${parsed.vancTrough} mcg/mL)`, detail: "腎毒性風險大增，建議立即暫停下劑並以 AUC/MIC 400–600 重新導引。", topic: null, calcId: "calc-vanc", calcLabel: "💉 開啟 Vancomycin 劑量計算機" });
    }

    // --- Medi-Span Engine 4 & 5: Duplicate ATC4 + Severity-Graded Cross-Drug Interactions ---
    const atc4Map = {};
    orders.forEach((o) => (o.drug.atc4 || []).forEach((c4) => { (atc4Map[c4] = atc4Map[c4] || []).push(o.drug.name); }));
    const dupAtc = Object.entries(atc4Map).filter(([, arr]) => arr.length >= 2);

    const crossInteractions = [];
    for (let i = 0; i < orders.length; i++) {
      const detA = details[i];
      if (!detA || !detA.sections.interactions) continue;
      const intText = detA.sections.interactions.map((b) => b.text).join("\n").toLowerCase();
      for (let j = 0; j < orders.length; j++) {
        if (i === j) continue;
        const shortB = orders[j].drug.name.toLowerCase().split(/[\s\-+]/)[0];
        if (shortB.length >= 5 && intText.includes(shortB)) {
          const pairKey = [orders[i].drug.name, orders[j].drug.name].sort().join(" + ");
          if (!crossInteractions.some((x) => x.pair === pairKey)) {
            const rawFull = detA.sections.interactions.map((b) => b.text).join("\n");
            const idxHit = intText.indexOf(shortB);
            const excerpt = api.trimCompleteSentence(rawFull.slice(Math.max(0, idxHit - 60), Math.min(rawFull.length, idxHit + 320)), 320);
            crossInteractions.push({ sev: "Moderate", pair: pairKey, sourceDrug: orders[i].drug.name, excerpt });
          }
        }
      }
    }
    // High-alert Major clinical DDI checks (Medi-Span Major Tier)
    const hasDrug = (rx) => orderedNamesLower.some((n) => rx.test(n));
    if (hasDrug(/vancomycin/) && hasDrug(/piperacillin/)) {
      crossInteractions.unshift({ sev: "Major", pair: "Vancomycin + Piperacillin-tazobactam", sourceDrug: "重症腎毒性警訊", excerpt: "併用 Vancomycin 與 Piperacillin-tazobactam 顯著增加急性腎損傷 (AKI) 風險（約 2–3 倍），建議改以 Cefepime 或 Meropenem 替代。" });
    }
    if (hasDrug(/vancomycin/) && hasDrug(/acyclovir/)) {
      crossInteractions.unshift({ sev: "Major", pair: "Vancomycin + Acyclovir", sourceDrug: "雙重腎毒性疊加警訊", excerpt: "Vancomycin 與 Acyclovir 皆具顯著腎毒性（Acyclovir 易造成腎小管結晶沉積），在 CrCl 低下時併用會大幅加重 AKI 風險，務必嚴格調整兩者腎臟劑量並充足補水。" });
    }
    if (hasDrug(/apixaban|rivaroxaban|dabigatran|edoxaban|warfarin/) && hasDrug(/ibuprofen|naproxen|ketorolac|diclofenac|celecoxib/)) {
      crossInteractions.unshift({ sev: "Major", pair: "抗凝劑 + NSAID", sourceDrug: "重大出血警訊", excerpt: "併用口服抗凝劑與 NSAID 會顯著增加腸胃道與大出血風險，應避免併用並改用其他止痛方案。" });
    }
    if (hasDrug(/meropenem|ertapenem|imipenem/) && hasDrug(/valpro/)) {
      crossInteractions.unshift({ sev: "Major", pair: "Carbapenem + Valproate", sourceDrug: "絕對避免併用", excerpt: "Carbapenem 會使 Valproate 血中濃度驟降 60–90% 並誘發癲癇重積，切勿併用！" });
    }

    // --- Render Report ---
    const soapLines = [`【成人臨床藥學 Medi-Span 級處方與檢驗判讀報告】`];
    soapLines.push(`病人摘要：${effAge}歲${parsed.age === null ? "(假設)" : ""} ${isF ? "女" : "男"}${parsed.sex === null ? "(假設)" : ""}｜體重 ${effW} kg${parsed.weight === null ? "(假設)" : ""}｜SCr ${effScr}${parsed.scr === null ? "(假設)" : ""}｜CrCl ${fmt(effMetrics.crcl, 0)} mL/min`);

    let html = `
      <div class="card" style="margin-bottom:14px;border:2px solid var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 style="margin:0;color:var(--primary-dark);">📊 Medi-Span 級綜合臨床判讀摘要</h3>
          <button id="btnCopySoap" class="btn-outline">📋 複製藥師照會建議 (SOAP)</button>
        </div>
        <div class="meta-strip" style="margin-bottom:10px;">
          <span class="badge ${parsed.age === null ? "badge-warning" : "badge-info"}">${effAge} 歲 ${isF ? "女" : "男"}${parsed.age === null || parsed.sex === null ? " (含預設)" : ""}</span>
          <span class="badge ${parsed.weight === null ? "badge-warning" : "badge-info"}">${effW} kg${parsed.weight === null ? " [假設值]" : ""} / ${effH} cm${parsed.height === null ? " [假設值]" : ""}</span>
          <span class="badge ${effMetrics.crcl < 30 ? "badge-critical" : effMetrics.crcl < 60 ? "badge-warning" : "badge-ok"}">SCr ${effScr} → CrCl ${fmt(effMetrics.crcl, 0)} mL/min${parsed.weight === null ? " (暫估)" : ""}</span>
          <span class="badge badge-ok">辨識 ${orders.length} 藥</span>
          <span class="badge ${allergyAlerts.length + diseaseAlerts.length ? "badge-critical" : "badge-ok"}">過敏/共病警訊 ${allergyAlerts.length + diseaseAlerts.length}</span>
          <span class="badge ${crossInteractions.length ? "badge-critical" : "badge-ok"}">交互作用 ${crossInteractions.length}</span>
        </div>
    `;

    // Missing Parameters & Assumed Values Banner (Explicitly requested by user!)
    if (assumedNotes.length || missingLabs.length) {
      html += `
        <div class="rx-finding-card warn" style="border-width:1.5px;">
          <div style="font-weight:800;color:var(--warn);margin-bottom:6px;">⚠️ 缺漏資料與系統假設值提醒（以下判讀已先依現有資料產出，補填缺漏數據後將更精準）：</div>
          <ul class="bullet-list">
            ${assumedNotes.map((n) => `<li><span class="badge badge-warning" style="margin-right:6px;">參數假設</span>${esc(n)}</li>`).join("")}
            ${missingLabs.map((n) => `<li><span class="badge badge-info" style="margin-right:6px;">建議補填檢驗</span>${esc(n)}</li>`).join("")}
          </ul>
        </div>
      `;
    }

    // Allergy & Disease Contraindications
    if (allergyAlerts.length || diseaseAlerts.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--danger);">🚨 過敏史交叉反應與疾病禁忌審查 (Medi-Span Allergy &amp; Drug-Disease)</h4>`;
      for (const aa of allergyAlerts) {
        soapLines.push(`- [過敏警訊] ${aa.drug} (${aa.label}): ${aa.msg}`);
        html += `<div class="rx-finding-card ${aa.sev}"><strong>🚨 ${esc(aa.drug)} — ${esc(aa.label)}</strong><div style="font-size:13px;margin-top:4px;">${esc(aa.msg)}</div></div>`;
      }
      for (const da of diseaseAlerts) {
        soapLines.push(`- [疾病禁忌] ${da.drug} (${da.disease}): ${da.msg}`);
        html += `<div class="rx-finding-card danger"><strong>⛔ ${esc(da.drug)} — ${esc(da.disease)} 禁忌／警訊</strong><div style="font-size:13px;margin-top:4px;">${esc(da.msg)}</div></div>`;
      }
    }

    // Lab Findings + One-Click MDCalc Launchers
    if (labFindings.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--text);">🔬 檢驗數值判讀、對應實證指引與臨床計算機</h4>`;
      for (const lf of labFindings) {
        soapLines.push(`- [檢驗] ${lf.title}：${lf.detail}`);
        html += `
          <div class="rx-finding-card ${lf.sev}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${lf.sev === "danger" ? "🚨" : lf.sev === "warn" ? "⚠️" : "✅"} ${esc(lf.title)}</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${lf.calcId ? `<button class="badge badge-violet" style="cursor:pointer;" data-open-calc="${lf.calcId}">${esc(lf.calcLabel)}</button>` : ""}
                ${lf.topic ? `<button class="badge badge-atc" data-rx-topic="${esc(lf.topic.id)}">📚 DynaMed 指引：${esc(lf.topic.title)}</button>` : ""}
              </div>
            </div>
            <div style="font-size:13px;margin-top:4px;">${esc(lf.detail)}</div>
          </div>
        `;
      }
    }

    // Duplicate ATC & Cross-Drug Interactions
    if (dupAtc.length || crossInteractions.length) {
      html += `<h4 style="margin:14px 0 8px;color:var(--danger);">🔄 同類重複用藥與交互作用嚴重度審查 (DDI &amp; Duplicate Therapy)</h4>`;
      for (const [c4, arr] of dupAtc) {
        soapLines.push(`- [重複用藥] ATC ${c4}：${arr.join(" + ")}`);
        html += `<div class="rx-finding-card danger"><strong>⛔ 疑似同類重複用藥 (ATC ${esc(c4)})：</strong> ${esc(arr.join(" ＋ "))}</div>`;
      }
      for (const ci of crossInteractions) {
        soapLines.push(`- [交互作用/${ci.sev}] ${ci.pair}：${ci.excerpt}`);
        html += `
          <div class="rx-finding-card ${ci.sev === "Major" ? "danger" : "warn"}">
            <strong>${ci.sev === "Major" ? "🚨 [Major 重大交互作用]" : "⚡ [Moderate 交互作用]"} ${esc(ci.pair)}</strong> <small style="color:var(--text-muted);">(${esc(ci.sourceDrug)})</small>
            <div style="font-size:13px;margin-top:4px;">${api.highlightClinicalText(api.getLocalizedRaw(ci.excerpt, "zh"))}</div>
          </div>
        `;
      }
    }

    // Per-Drug Evidence-Based Audit
    html += `<h4 style="margin:14px 0 8px;color:var(--primary-dark);">💊 逐藥處方劑量、頻次與安全性實證判讀</h4>`;
    if (!orders.length) {
      html += '<div class="note-box warn">未辨識出英文成分藥名（請輸入英文學名如 Vancomycin、Acyclovir、Apixaban、Metformin 等）。</div>';
    } else {
      for (let i = 0; i < orders.length; i++) {
        const o = orders[i];
        const det = details[i];
        if (!det) continue;

        const adjRows = det.adj_table || [];
        const matchedAdj = adjRows
          .map((r) => ({ row: r, reasons: api.matchAdjRowToPatient(r, effMetrics) }))
          .filter((x) => x.reasons.length > 0);

        // Specific high-impact dose/frequency mismatch alerts!
        const orderSpecificAlerts = [];
        const lowName = o.drug.name.toLowerCase();
        if (lowName.includes("acyclovir") && effMetrics.crcl <= 25 && /(?:Q4H|Q5H|Q6H|5\s*TIMES)/i.test(o.freq)) {
          orderSpecificAlerts.push(`目前醫囑頻次 ${o.freq} 在 CrCl ${fmt(effMetrics.crcl, 0)} mL/min 下「明顯過高」！口服 Acyclovir 800 mg 於 CrCl 10–25 mL/min 應延長為 Q8H（CrCl <10 應為 Q12H），未減頻極易導致急性神經毒性（譫妄／抽搐）與腎小管結晶阻塞！`);
        }
        if (lowName.includes("vancomycin") && effMetrics.crcl < 30 && /(?:QD|Q24H|Q12H|Q8H)/i.test(o.freq)) {
          orderSpecificAlerts.push(`目前醫囑 Vancomycin ${o.dose} ${o.freq} 在 CrCl ${fmt(effMetrics.crcl, 0)} mL/min 下具高蓄積風險！建議改採「先給負荷劑量 20–25 mg/kg（須補填真實體重），後續依 24 小時血中濃度 (Trough / AUC) 導引給藥，不可固定每日給藥 (QD)」。`);
        }
        if (lowName.includes("metformin") && effMetrics.crcl < 30) {
          orderSpecificAlerts.push(`CrCl ${fmt(effMetrics.crcl, 0)} mL/min (<30) 絕對禁用 Metformin（高度乳酸中毒風險），建議立即停藥！`);
        }

        const hasBbw = det.sections.boxed_warning && det.sections.boxed_warning.length > 0;
        const isDanger = orderSpecificAlerts.length > 0 || matchedAdj.some((x) => /contraindicat|avoid use|do not use|禁用/i.test(x.row.action));

        soapLines.push(`- [用藥] ${o.drug.name} (${o.dose} ${o.route} ${o.freq} ${o.duration}): ${orderSpecificAlerts.join(" ") || (matchedAdj[0] ? matchedAdj[0].row.cond + " -> " + matchedAdj[0].row.action.slice(0, 120) : "依成人實證劑量核對")}`);

        html += `
          <div class="rx-finding-card ${isDanger ? "danger" : matchedAdj.length || hasBbw ? "warn" : "ok"}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <div>
                <strong style="font-size:15px;color:var(--primary-dark);">${i + 1}. ${esc(o.drug.name)}</strong>
                <span class="dose-chip" style="margin-left:6px;">${esc(o.dose)}</span>
                ${o.route ? `<span class="route-chip" style="margin-left:4px;">${esc(o.route)}</span>` : ""}
                <span class="dose-chip" style="margin-left:4px;">${esc(o.freq)}</span>
                ${o.duration ? `<span class="badge badge-cat" style="margin-left:4px;">療程 ${esc(o.duration)}</span>` : ""}
              </div>
              <button class="badge badge-atc" data-rx-drug="${o.drug.id}" data-rx-shard="${o.drug.shard || o.drug.atc1}">📖 開啟完整成人專論 →</button>
            </div>
            ${
              orderSpecificAlerts.length
                ? `<div class="note-box danger" style="margin-top:0;margin-bottom:8px;"><strong>🚨 劑量／頻次緊急異常判定：</strong>${orderSpecificAlerts.map((a) => esc(a)).join("<br/>")}</div>`
                : ""
            }
            ${
              matchedAdj.length
                ? `<div style="margin-bottom:6px;">
                    <div style="font-size:12.5px;font-weight:800;color:${isDanger ? "var(--danger)" : "var(--warn)"};margin-bottom:4px;">🎯 符合本病人狀態之實證調整建議：</div>
                    <ul class="bullet-list">
                      ${matchedAdj
                        .slice(0, 3)
                        .map(
                          (x) =>
                            `<li><span class="badge badge-ok" style="margin-right:5px;">${esc(x.reasons.join(" / "))}</span><b>${esc(api.getLocalizedRaw(x.row.cond, "zh"))}：</b>${api.highlightClinicalText(api.getLocalizedRaw(x.row.action, "zh"))}</li>`
                        )
                        .join("")}
                    </ul>
                  </div>`
                : det.dosing_table && det.dosing_table.length
                ? `<div style="font-size:12.5px;margin-bottom:5px;"><b>💊 實證成人標準劑量對照：</b>${api.highlightClinicalText(api.getLocalizedRaw(api.trimCompleteSentence(det.dosing_table[0].dose, 380), "zh"))}</div>`
                : ""
            }
            ${
              hasBbw
                ? `<div style="font-size:12.5px;color:var(--danger);margin-top:4px;"><b>🚨 黑框警訊：</b>${api.highlightClinicalText(api.getLocalizedRaw(api.trimCompleteSentence(det.sections.boxed_warning[0].text, 380), "zh"))}</div>`
                : ""
            }
            ${
              det.sections.monitoring && det.sections.monitoring.length
                ? `<div style="font-size:12.5px;color:var(--text-muted);margin-top:4px;"><b>📊 建議監測指標：</b>${api.highlightClinicalText(api.getLocalizedRaw(api.trimCompleteSentence(det.sections.monitoring[0].text, 380), "zh"))}</div>`
                : ""
            }
          </div>
        `;
      }
    }

    html += `</div>`;
    $("rxReportWrap").innerHTML = html;

    $("btnCopySoap")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(soapLines.join("\n"));
      $("btnCopySoap").textContent = "✅ 已複製 SOAP 照會報告！";
      setTimeout(() => ($("btnCopySoap").textContent = "📋 複製藥師照會建議 (SOAP)"), 1800);
    });
    $("rxReportWrap").querySelectorAll("[data-rx-drug]").forEach((b) => {
      b.addEventListener("click", () => api.openDrugModal(b.dataset.rxDrug, b.dataset.rxShard));
    });
    $("rxReportWrap").querySelectorAll("[data-rx-topic]").forEach((b) => {
      b.addEventListener("click", () => {
        const t = topics.find((x) => x.id === b.dataset.rxTopic);
        if (t) api.openTopicModal(t);
      });
    });
    $("rxReportWrap").querySelectorAll("[data-open-calc]").forEach((b) => {
      b.addEventListener("click", () => {
        api.switchTab("calc");
        setTimeout(() => {
          const el = document.getElementById(b.dataset.openCalc);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.style.outline = "3px solid var(--primary)";
            setTimeout(() => (el.style.outline = ""), 2200);
          }
        }, 120);
      });
    });
  }

  function initRxReviewer() {
    const drop = $("rxDropzone");
    const inp = $("rxFileInput");
    if (!drop || !inp) return;

    const handleFile = async (file) => {
      if (!file) return;
      $("rxFileStatus").textContent = `⏳ 正在本機解析檔案：${file.name}...`;
      try {
        const txt = await extractFileText(file);
        $("rxFreeText").value = txt.trim();
        $("rxFileStatus").textContent = `✅ 已成功解析 ${file.name}（${txt.length.toLocaleString()} 字元），正在自動判讀...`;
        runRxReview();
      } catch (err) {
        $("rxFileStatus").textContent = `❌ 解析失敗：${err.message}`;
      }
    };

    drop.addEventListener("click", () => inp.click());
    inp.addEventListener("change", (e) => handleFile(e.target.files[0]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragover"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("dragover"); handleFile(e.dataTransfer.files[0]); });

    $("rxAllergyBar")?.querySelectorAll("[data-allergy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.allergy;
        if (selectedAllergies.has(k)) { selectedAllergies.delete(k); btn.classList.remove("active"); }
        else { selectedAllergies.add(k); btn.classList.add("active"); }
        if ($("rxFreeText").value.trim()) runRxReview();
      });
    });
    $("rxDiseaseBar")?.querySelectorAll("[data-disease]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.disease;
        if (selectedDiseases.has(k)) { selectedDiseases.delete(k); btn.classList.remove("active"); }
        else { selectedDiseases.add(k); btn.classList.add("active"); }
        if ($("rxFreeText").value.trim()) runRxReview();
      });
    });

    $("btnRxSample1").addEventListener("click", () => { $("rxFreeText").value = SAMPLE_1; $("rxFileStatus").textContent = "已載入範例 1"; runRxReview(); });
    $("btnRxSample2").addEventListener("click", () => { $("rxFreeText").value = SAMPLE_2; $("rxFileStatus").textContent = "已載入範例 2（含 ALT/ALP 觸發 R-Ratio 肝毒性判讀）"; runRxReview(); });
    $("btnRxClear").addEventListener("click", () => { $("rxFreeText").value = ""; $("rxReportWrap").innerHTML = ""; $("rxFileStatus").textContent = "尚未上傳檔案"; });
    $("btnRunRxReview").addEventListener("click", runRxReview);
    $("btnSyncRxToBar").addEventListener("click", () => {
      const parsed = lastParsedPt || parsePatientAndLabs($("rxFreeText").value || "");
      window.ADULT_FORMULARY_API?.syncPatient(parsed);
      $("btnSyncRxToBar").textContent = "✅ 已同步至上方病人參數列！";
      setTimeout(() => ($("btnSyncRxToBar").textContent = "🔄 將解析之病人參數同步至上方參數列"), 1800);
    });
  }

  document.addEventListener("DOMContentLoaded", initRxReviewer);
  if (document.readyState !== "loading") initRxReviewer();
})();
