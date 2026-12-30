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

  // Lab-only terms that must NEVER be misidentified as drug orders when followed by lab units (g/dL, mEq/L, U/L, etc.)
  const LAB_TERM_RE = /\b(?:albumin|calcium|potassium|sodium|magnesium|phosphate|chloride|bicarbonate|glucose|bilirubin|creatinine|urea|hemoglobin|platelet|lactate|troponin|ferritin|iron|folate|vitamin\s*b12|zinc|copper)\b/i;
  const LAB_UNIT_RE = /\b(?:g\/dL|mg\/dL|mEq\/L|mmol\/L|U\/L|IU\/L|ng\/mL|pg\/mL|k\/uL|\/uL|\/μL|%|umol\/L|μmol\/L)\b/i;

  const ALLERGY_RULES = {
    penicillin: {
      label: "Penicillin 盤尼西林過敏",
      direct: /\b(?:penicillin|amoxicillin|ampicillin|piperacillin|oxacillin|nafcillin|dicloxacillin|ticarcillin)\b/i,
      cross: /\b(?:cephalexin|cefadroxil|cefazolin|cefuroxime|ceftriaxone|cefotaxime|ceftazidime|cefepime|meropenem|imipenem|ertapenem)\b/i,
      directMsg: "屬於 Penicillin 類抗生素，對盤尼西林過敏病人應避免使用（高過敏性休克風險）。",
      crossMsg: "為 β-lactam 類藥物：交叉過敏取決於 R1 側鏈相似度，若非嚴重 IgE 休克或 SJS/TEN 史可審慎評估不同側鏈藥物。",
    },
    cephalosporin: {
      label: "Cephalosporin 頭孢菌素過敏",
      direct: /\b(?:cefazolin|cephalexin|cefuroxime|ceftriaxone|cefotaxime|ceftazidime|cefepime|ceftaroline|ceftolozane)\b/i,
      cross: /\b(?:amoxicillin|ampicillin|piperacillin|aztreonam)\b/i,
      directMsg: "屬於頭孢菌素類，請核對 R1 側鏈是否相同，嚴重過敏史應避免使用。",
      crossMsg: "注意 Ceftazidime 與 Aztreonam 共用相同 R1 側鏈具交叉過敏風險。",
    },
    sulfa: {
      label: "Sulfonamide 磺胺類過敏",
      direct: /\b(?:sulfamethoxazole|sulfadiazine|sulfasalazine|trimethoprim)\b/i,
      cross: /\b(?:furosemide|hydrochlorothiazide|chlorthalidone|acetazolamide|celecoxib|glimepiride|glyburide)\b/i,
      directMsg: "屬於抗菌磺胺類，磺胺過敏病人應避免使用。",
      crossMsg: "為非抗菌磺胺衍生物：臨床交叉過敏極罕見（除 SJS/TEN 史外通常非絕對禁忌）。",
    },
    nsaid: {
      label: "NSAID / Aspirin 過敏",
      direct: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|indomethacin|meloxicam|celecoxib|etoricoxib|aspirin|piroxicam)\b/i,
      cross: null,
      directMsg: "屬於 NSAID / Aspirin 類藥物，具交叉過敏與血管性水腫風險，建議改用非 NSAID 止痛藥。",
    },
    vancomycin: {
      label: "Vancomycin 過敏",
      direct: /\b(?:vancomycin)\b/i,
      cross: /\b(?:teicoplanin)\b/i,
      directMsg: "請區分輸注反應（可降速並加抗組織胺）與真性 IgE 過敏／DRESS／SJS。",
      crossMsg: "Teicoplanin 與 Vancomycin 同屬 Glycopeptide 類，曾發生嚴重過敏者需審慎評估。",
    },
    fluoroquinolone: {
      label: "Fluoroquinolone 過敏",
      direct: /\b(?:ciprofloxacin|levofloxacin|moxifloxacin|ofloxacin|norfloxacin)\b/i,
      cross: null,
      directMsg: "屬於 Fluoroquinolone 類，過敏病人建議避免同類藥物。",
    },
    opioid: {
      label: "Opioid 類鴉片過敏",
      direct: /\b(?:morphine|codeine|hydromorphone|oxycodone|fentanyl|meperidine|tramadol|methadone)\b/i,
      cross: null,
      directMsg: "請區分組織胺釋放反應與真性過敏；若對 Morphine 真性過敏可評估不同結構之 Fentanyl。",
    },
  };

  const DISEASE_RULES = [
    { key: "hf", label: "心衰竭 (HFrEF)", rx: /\b(?:ibuprofen|naproxen|diclofenac|ketorolac|celecoxib|indomethacin|meloxicam|pioglitazone|rosiglitazone|cilostazol|diltiazem|verapamil|flecainide|propafenone|saxagliptin)\b/i, msg: "心衰竭高警訊藥物：可能導致體液滯留、負性肌力或惡化心衰竭。" },
    { key: "asthma", label: "氣喘 / COPD", rx: /\b(?:propranolol|nadolol|timolol|sotalol|carvedilol|labetalol|aspirin|ibuprofen|naproxen|ketorolac)\b/i, msg: "氣喘／氣道高反應病人慎用或避免（非選擇性 β-blocker 或 NSAID）。" },
    { key: "cirrhosis", label: "肝硬化", rx: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|celecoxib|rivaroxaban|edoxaban|methotrexate|isoniazid|valpro|acetaminophen)\b/i, msg: "肝硬化高警訊藥物：請核對 Child-Pugh 分級與肝臟調藥／總量上限。" },
    { key: "gib", label: "消化性潰瘍 / 出血", rx: /\b(?:ibuprofen|naproxen|ketorolac|diclofenac|indomethacin|aspirin|clopidogrel|warfarin|apixaban|rivaroxaban|dabigatran|edoxaban|enoxaparin|heparin)\b/i, msg: "消化道出血高風險藥物：避免 NSAID，抗凝／抗血小板劑須評估 PPI 保護與追蹤 Hb。" },
    { key: "qtc", label: "QTc 延長病史", rx: /\b(?:amiodarone|sotalol|dofetilide|haloperidol|quetiapine|olanzapine|ziprasidone|levofloxacin|moxifloxacin|azithromycin|clarithromycin|fluconazole|voriconazole|ondansetron|methadone|citalopram|escitalopram)\b/i, msg: "具 QTc 延長風險：監測心電圖並維持 K⁺ ≥4.0 mEq/L、Mg²⁺ ≥2.0 mg/dL。" },
    { key: "mg", label: "重症肌無力 (MG)", rx: /\b(?:ciprofloxacin|levofloxacin|moxifloxacin|azithromycin|clarithromycin|erythromycin|gentamicin|tobramycin|amikacin|magnesium|propranolol|procainamide)\b/i, msg: "重症肌無力高警訊藥物：可能惡化肌無力或誘發危象。" },
    { key: "g6pd", label: "G6PD 缺乏症", rx: /\b(?:rasburicase|sulfamethoxazole|dapsone|primaquine|nitrofurantoin|methylene blue|ciprofloxacin)\b/i, msg: "G6PD 缺乏症高溶血風險藥物（特別是 Rasburicase、磺胺類、Primaquine、Nitrofurantoin）。" },
  ];

  // --- Client-Side File Extraction (TXT / DOCX / PDF — reads ALL pages with page markers, NEVER auto-runs!) ---
  async function extractFileText(file) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (ext === "txt" || ext === "csv" || ext === "md") {
      const txt = await file.text();
      if (!txt.trim()) throw new Error("檔案內容為空");
      return { text: txt, meta: `TXT 純文字（${txt.length.toLocaleString()} 字元）` };
    }
    if (ext === "docx") {
      if (!window.JSZip) throw new Error("Word (.docx) 解析模組尚未載入完成");
      const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
      const xmlFile = zip.file("word/document.xml");
      if (!xmlFile) throw new Error("無效的 .docx 檔案（找不到 word/document.xml）");
      const doc = new DOMParser().parseFromString(await xmlFile.async("string"), "application/xml");
      const body = doc.getElementsByTagName("w:body")[0];
      if (!body) throw new Error("Word 檔案缺少 w:body 內容");

      // Table-aware DOCX reader: preserves document order and expands w:gridSpan (colspan) & w:vMerge (rowspan)
      const lines = [];
      let tableCount = 0;
      for (const child of [...body.childNodes]) {
        const tag = child.nodeName;
        if (tag === "w:p") {
          const t = [...child.getElementsByTagName("w:t")].map((n) => n.textContent || "").join("").trim();
          if (t) lines.push(t);
        } else if (tag === "w:tbl") {
          tableCount++;
          const prevRow = [];
          const trs = [...child.childNodes].filter((n) => n.nodeName === "w:tr");
          for (const tr of trs) {
            const rowCells = [];
            let colIdx = 0;
            const tcs = [...tr.childNodes].filter((n) => n.nodeName === "w:tc");
            for (const tc of tcs) {
              const tcPr = [...tc.childNodes].find((n) => n.nodeName === "w:tcPr");
              let span = 1;
              let vmerge = null;
              if (tcPr) {
                const gs = [...tcPr.childNodes].find((n) => n.nodeName === "w:gridSpan");
                if (gs) span = Math.max(1, parseInt(gs.getAttribute("w:val") || "1", 10) || 1);
                const vm = [...tcPr.childNodes].find((n) => n.nodeName === "w:vMerge");
                if (vm) vmerge = vm.getAttribute("w:val") || "continue";
              }
              let cellTxt = [...tc.getElementsByTagName("w:p")]
                .map((p) => [...p.getElementsByTagName("w:t")].map((n) => n.textContent || "").join("").trim())
                .filter(Boolean)
                .join(" ")
                .trim();
              if (vmerge === "continue" && !cellTxt && colIdx < prevRow.length) {
                cellTxt = prevRow[colIdx];
              }
              for (let k = 0; k < span; k++) {
                rowCells.push(cellTxt);
                colIdx++;
              }
            }
            if (rowCells.some((c) => c)) {
              lines.push(rowCells.filter(Boolean).join(" | "));
              prevRow.length = 0;
              prevRow.push(...rowCells);
            }
          }
        }
      }
      if (!lines.length) throw new Error("Word 檔案內無可讀取文字");
      return { text: lines.join("\n"), meta: `Word (.docx) 共 ${lines.length} 行（含 ${tableCount} 個表格，已展開合併儲存格）` };
    }
    if (ext === "pdf") {
      if (!window.pdfjsLib) throw new Error("PDF 解析模組尚未載入完成");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const totalPages = pdf.numPages;
      const pages = [];
      let emptyPages = 0;
      for (let i = 1; i <= totalPages; i++) {
        const pg = await pdf.getPage(i);
        const content = await pg.getTextContent();
        // Preserve line breaks by comparing vertical Y coordinate of PDF items
        let lastY = null;
        const lines = [];
        let curLine = [];
        for (const it of content.items) {
          const y = it.transform ? Math.round(it.transform[5]) : null;
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
            lines.push(curLine.join(" ").trim());
            curLine = [];
          }
          if (it.str) curLine.push(it.str);
          lastY = y;
        }
        if (curLine.length) lines.push(curLine.join(" ").trim());
        const pgTxt = lines.filter(Boolean).join("\n");
        if (!pgTxt.trim()) emptyPages++;
        else pages.push(`[第 ${i} 頁]\n${pgTxt}`);
      }
      if (!pages.length) throw new Error(`PDF 共 ${totalPages} 頁，但皆為掃描影像或無文字層（無法直接萃取文字）`);
      return {
        text: pages.join("\n\n"),
        meta: `PDF 共 ${totalPages} 頁（已讀 ${totalPages - emptyPages} 頁${emptyPages ? `，${emptyPages} 頁為空白／掃描頁` : ""}）`,
      };
    }
    throw new Error(`不支援的檔案格式：.${ext}（支援 .txt / .docx / .pdf）`);
  }

  // --- Negation-Aware Clinical State Checker ---
  function detectNegatedOrConfirmed(text, posRe, negRe) {
    if (negRe.test(text)) return "denied";
    if (posRe.test(text)) return "confirmed";
    return "unknown";
  }

  // --- P0-03: Strict Patient & Lab Parser (preserves raw units, negation states, and missing flags) ---
  function parsePatientAndLabs(text) {
    const out = {
      age: null, sex: null, weight: null, height: null, scr: null, scrUnit: "mg/dL",
      ast: null, alt: null, alp: null, tbil: null, inr: null, alb: null,
      k: null, na: null, ca: null, mg: null, hb: null, plt: null, hba1c: null, vancTrough: null,
      cirrhosisState: "unknown", // confirmed | denied | unknown
      liverClass: null,          // A | B | C | null (NEVER inferred from cirrhosis alone!)
      dialysisState: "unknown",  // confirmed | denied | unknown
      dialysisType: "none",      // HD | PD | CRRT | none
      pregState: "unknown",      // confirmed | denied | unknown
      allergyDenied: /(?:無藥物過敏|無過敏史|NKDA|no known drug allergies)/i.test(text),
    };

    const mAge = text.match(/(\d{1,3})\s*(?:歲|y\/o|yo|yr|years?\s*old)/i) || text.match(/(?:Age|年齡)\s*[:：=]?\s*(\d{1,3})/i);
    if (mAge) out.age = Number(mAge[1]);

    if (/(?:女性|女\b|female|\bF\b(?=\s*[,，/]))/i.test(text)) out.sex = "F";
    else if (/(?:男性|男\b|male|\bM\b(?=\s*[,，/]))/i.test(text)) out.sex = "M";

    const mWt = text.match(/(?:體重|BW|WT|Weight)\s*[:：=]?\s*(\d{2,3}(?:\.\d+)?)\s*kg/i) || text.match(/\b(\d{2,3}(?:\.\d+)?)\s*kg\b/i);
    if (mWt) out.weight = Number(mWt[1]);

    const mHt = text.match(/(?:身高|BH|HT|Height)\s*[:：=]?\s*(\d{3}(?:\.\d+)?)\s*cm/i) || text.match(/\b(\d{3})\s*cm\b/i);
    if (mHt) out.height = Number(mHt[1]);

    // SCr with unit check (mg/dL vs umol/L)
    const mScr = text.match(/(?:SCr|Scr|Creatinine|肌酸酐)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(umol\/L|μmol\/L|mg\/dL)?/i);
    if (mScr) {
      const val = Number(mScr[1]);
      if (mScr[2] && /mol/i.test(mScr[2])) {
        out.scr = val / 88.4;
        out.scrUnit = `${val} μmol/L (換算 ${fmt(out.scr, 2)} mg/dL)`;
      } else {
        out.scr = val;
        out.scrUnit = "mg/dL";
      }
    }

    const grabNum = (rx) => { const m = text.match(rx); return m ? Number(m[1]) : null; };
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

    // Negation-aware Cirrhosis / Liver Class (NEVER auto-infer Child-Pugh B from cirrhosis!)
    out.cirrhosisState = detectNegatedOrConfirmed(
      text,
      /(?:肝硬化|cirrhosis)/i,
      /(?:無|否認|非|沒有|排除|no|without|denies)\s*(?:肝硬化|cirrhosis)/i
    );
    const mCp = text.match(/Child[- ]?Pugh\s*(?:Class\s*)?([ABC])\b/i);
    if (mCp && out.cirrhosisState !== "denied") {
      out.liverClass = mCp[1].toUpperCase();
    }

    // Negation-aware Dialysis
    out.dialysisState = detectNegatedOrConfirmed(
      text,
      /(?:血液透析|腹膜透析|\bHD\b|\bPD\b|\bCAPD\b|\bCRRT\b|hemodialysis|peritoneal dialysis)/i,
      /(?:無|未|否認|沒有|非|no|not on|without|denies)\s*(?:血液透析|腹膜透析|透析|洗腎|hemodialysis|peritoneal dialysis|dialysis|\bHD\b|\bPD\b|\bCRRT\b)/i
    );
    if (out.dialysisState === "confirmed") {
      if (/\b(?:CRRT|CVVH|CVVHDF)\b/i.test(text)) out.dialysisType = "CRRT";
      else if (/(?:腹膜透析|\bCAPD\b|\bPD\b|peritoneal dialysis)/i.test(text)) out.dialysisType = "PD";
      else out.dialysisType = "HD";
    }

    // Negation-aware Pregnancy / Lactation
    out.pregState = detectNegatedOrConfirmed(
      text,
      /(?:懷孕|孕婦|妊娠|哺乳|pregnant|pregnancy|lactation|breastfeeding)/i,
      /(?:未|無|否認|非|沒有|not|no|without|non-)\s*(?:懷孕|孕婦|妊娠|哺乳|pregnant|pregnancy|lactation|breastfeeding)/i
    );

    return out;
  }

  // --- P0-03: Strict Line- & Segment-Scoped Medication Parser ---
  // * NEVER parses lab lines (Albumin 2.7 g/dL) as drug orders
  // * Masks combination drug spans so Piperacillin-tazobactam is 1 order, NOT 3
  // * Removes global seenIds deduplication so 2 Metformin orders both remain
  // * Separates Day N (current day) vs x N days / weeks (total duration)
  // * Handles multiple drugs on the same line with independent dose/route/freq/duration
  function parseOrderedDrugs(text, drugIndex) {
    const rawLines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const orders = [];
    const sorted = [...drugIndex].sort((a, b) => b.name.length - a.name.length);

    const SALT_RE = /\b(?:sodium|potassium|hydrochloride|hcl|calcium|magnesium|sulfate|acetate|phosphate|maleate|tartrate|mesylate|besylate|fumarate|citrate|succinate|monohydrate|dihydrate|trihydrate|anhydrous)\b/gi;

    // Pre-compile lightweight matcher list (only drugs >= 4 chars), including salt-free combo variants & aliases
    const candidates = sorted
      .filter((d) => d.name && d.name.length >= 4)
      .map((d) => {
        const nm = d.name.toLowerCase();
        const varSet = new Set([nm]);
        for (const al of d.aliases || []) {
          if (al && al.length >= 4) varSet.add(al.toLowerCase());
        }
        if (nm.includes(" and ") || nm.includes("+") || nm.includes("/")) {
          const parts = nm.split(/\s*(?:\+|\/|\band\b)\s*/i).map((p) => p.replace(SALT_RE, "").replace(/\s+/g, " ").trim()).filter(Boolean);
          if (parts.length >= 2) {
            varSet.add(parts.join("-"));
            varSet.add(parts.join("/"));
            varSet.add(parts.join(" + "));
            varSet.add(parts.join(" and "));
            varSet.add(parts.join(" "));
          }
          if (nm.includes(" and ")) varSet.add(nm.replace(/ and /g, "-")), varSet.add(nm.replace(/ and /g, "/"));
          if (nm.includes("+")) varSet.add(nm.replace(/\+/g, "-")), varSet.add(nm.replace(/\+/g, " "));
        }
        const variants = [...varSet].sort((a, b) => b.length - a.length);
        const isCombo = nm.includes("+") || nm.includes(" and ") || nm.includes("/");
        return { d, variants, isCombo, maxLen: variants[0].length };
      })
      .sort((a, b) => (b.isCombo ? 1 : 0) - (a.isCombo ? 1 : 0) || b.maxLen - a.maxLen);

    rawLines.forEach((line, lineIdx) => {
      // Skip pure demographic / lab / allergy / stopped-drug header lines
      if (/^(?:目前處方用藥|處方用藥|用藥清單|檢驗|過敏|病史|\[第\s*\d+\s*頁\])[:：]?$/i.test(line)) return;
      if (/(?:無藥物過敏|無過敏史|NKDA|對.{1,20}過敏)/i.test(line)) return;

      const isStopped = /(?:已停用|停藥|discontinued|dc['’]?d|stopped|過去用藥|prior)/i.test(line);

      // Split multi-drug line cleanly by ';' or ',' when the comma separates distinct drug clauses (not inside parentheses)
      const segments = line.split(/[;；]+/).flatMap((part) => {
        // Also split on comma ONLY if both sides contain a dosing number + mg/g/mcg/mL/units
        const subs = part.split(/[,，]\s*/);
        const outSegs = [];
        for (const s of subs) {
          const hasDose = /\d+(?:\.\d+)?\s*(?:mg|mcg|gm|g\b|mL|units?|IU|mEq)/i.test(s);
          if (outSegs.length && !hasDose && !/\b(?:QD|BID|TID|QID|Q\d+H|PO|IV|IM|SC)\b/i.test(s)) {
            outSegs[outSegs.length - 1] += ", " + s;
          } else {
            outSegs.push(s);
          }
        }
        return outSegs;
      });

      for (const seg of segments) {
        const segClean = seg.trim();
        if (!segClean || segClean.length < 4) continue;

        // If this segment is clearly a lab value (e.g. "Albumin 2.7 g/dL", "SCr 2.6 mg/dL", "K 5.8 mEq/L"), skip!
        if (LAB_UNIT_RE.test(segClean) && LAB_TERM_RE.test(segClean) && !/\b(?:IV|PO|IM|SC|QD|BID|TID|QID|Q\d+H|infusion|tablet|capsule)\b/i.test(segClean)) {
          continue;
        }
        // Skip pure demographic/negation sentences
        if (/(?:歲(?:男|女)|體重|身高|無肝硬化|未懷孕|無血液透析)/.test(segClean) && !/\b(?:PO|IV|IM|SC|QD|BID|TID|QID|Q\d+H)\b/i.test(segClean)) {
          continue;
        }

        // Mask matched spans so combination drugs (Piperacillin-tazobactam) do NOT also match component words!
        let maskedLow = segClean.toLowerCase();

        for (const item of candidates) {
          let hitIdx = -1;
          let hitLen = 0;
          for (const v of item.variants) {
            const idx = maskedLow.indexOf(v);
            if (idx >= 0) {
              const before = idx === 0 ? " " : maskedLow[idx - 1];
              const after = idx + v.length >= maskedLow.length ? " " : maskedLow[idx + v.length];
              if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) {
                hitIdx = idx;
                hitLen = v.length;
                break;
              }
            }
          }
          if (hitIdx < 0) continue;

          // Double-check it's not a lab analyte with lab unit right after it (e.g., "Albumin 2.7 g/dL")
          const afterSlice = segClean.slice(hitIdx + hitLen, hitIdx + hitLen + 28);
          if (LAB_TERM_RE.test(item.d.name) && /^\s*[:：=]?\s*\d+(?:\.\d+)?\s*(?:g\/dL|mg\/dL|mEq\/L|mmol\/L)/i.test(afterSlice)) {
            continue;
          }

          // Mask out this drug's character span so sub-ingredients aren't re-matched
          maskedLow = maskedLow.slice(0, hitIdx) + " ".repeat(hitLen) + maskedLow.slice(hitIdx + hitLen);

          // Parse dose, route, freq, duration ONLY from this segment!
          const doseM = segClean.match(/(\d+(?:\.\d+)?\s*(?:mg|mcg|gm|g\b|mL|units?|IU|mEq))/i);
          const freqM = segClean.match(/\b(Q\d+(?:–|-)?\d*H|QD|BID|TID|QID|QOD|QHS|PRN|STAT|QW|once daily|twice daily|daily)\b/i);
          const routeM = segClean.match(/\b(IVD|IVF|IVGTT|IVP|IV|PO|IM|SC|SubQ|Topical|Inhaled|SL)\b/i);

          // Distinguish duration (x 2 weeks / x 7 days) vs current therapy day (Day 2)
          let durationText = "";
          let durationDays = null;
          const durWk = segClean.match(/(?:x|×|for|共)\s*(\d+)\s*(?:weeks?|wks?|週)/i);
          const durDay = segClean.match(/(?:x|×|for|共)\s*(\d+)\s*(?:days?|d\b|天)/i);
          const curDay = segClean.match(/\bDay\s*(\d+)\b/i);
          if (durWk) {
            durationDays = Number(durWk[1]) * 7;
            durationText = `${durWk[1]} 週（${durationDays} 天）`;
          } else if (durDay) {
            durationDays = Number(durDay[1]);
            durationText = `${durDay[1]} 天`;
          } else if (curDay) {
            durationText = `目前已用第 ${curDay[1]} 天（非總療程）`;
          }

          let routeNorm = routeM ? routeM[1].toUpperCase() : "";
          if (/^(?:IVD|IVF|IVGTT|IVP)$/.test(routeNorm)) routeNorm = "IV";

          orders.push({
            orderNo: orders.length + 1,
            lineNo: lineIdx + 1,
            drug: item.d,
            rawSegment: segClean,
            dose: doseM ? doseM[1].replace(/gm\b/i, "g") : "未標明劑量",
            freq: freqM ? freqM[1].toUpperCase() : "未標明頻次",
            route: routeNorm,
            duration: durationText,
            durationDays,
            status: isStopped ? "stopped_or_past" : "active",
          });
        }
      }
    });

    return orders;
  }

  // --- Full Local Evidence-Based Audit (ZERO external network requests!) ---
  async function runRxReview() {
    const api = window.ADULT_FORMULARY_API;
    if (!api) return;
    const text = ($("rxFreeText").value || "").trim();
    if (!text) {
      $("rxReportWrap").innerHTML = '<div class="note-box warn">請先輸入病人用藥與檢驗資料，或上傳 TXT / Word / PDF 檔案。</div>';
      return;
    }

    const parsed = parsePatientAndLabs(text);
    lastParsedPt = parsed;

    // Pediatric age guard (<18 yr)
    if (parsed.age !== null && parsed.age < 18) {
      $("rxReportWrap").innerHTML = `<div class="rx-finding-card danger"><strong>⛔ 年齡警示（${parsed.age} 歲 &lt; 18 歲）：</strong>本工具為「成人臨床藥典與處方判讀」，不適用於未滿 18 歲兒科病人！請改用兒科專用臨床決策系統。</div>`;
      return;
    }

    // Check required demographics explicitly (NEVER silently fill 70 kg to make personalized renal recommendations!)
    const missingRequired = [];
    if (parsed.age === null) missingRequired.push("年齡 (yr)");
    if (parsed.sex === null) missingRequired.push("性別 (男/女)");
    if (parsed.weight === null) missingRequired.push("體重 (kg)");
    if (parsed.height === null) missingRequired.push("身高 (cm)");
    if (parsed.scr === null) missingRequired.push("SCr (mg/dL)");
    const canComputeRenal = parsed.age !== null && parsed.sex !== null && parsed.weight !== null && parsed.scr !== null && parsed.scr > 0;
    const canComputeEgfr = parsed.age !== null && parsed.sex !== null && parsed.scr !== null && parsed.scr > 0;

    let crcl = null, egfr = null, ibw = null, adjbw = null, bmi = null, cgWeightLbl = "";
    if (canComputeEgfr) {
      const isF = parsed.sex === "F";
      const kappa = isF ? 0.7 : 0.9;
      const alpha = isF ? -0.241 : -0.302;
      const ratio = parsed.scr / kappa;
      egfr = 142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.2) * Math.pow(0.9938, parsed.age) * (isF ? 1.012 : 1.0);
    }
    if (canComputeRenal) {
      const isF = parsed.sex === "F";
      const h = parsed.height || 170;
      ibw = Math.max(35, (isF ? 45.5 : 50) + 2.3 * Math.max(0, h / 2.54 - 60));
      adjbw = ibw + 0.4 * (parsed.weight - ibw);
      let cgW = parsed.weight;
      cgWeightLbl = "ABW";
      if (parsed.height !== null) {
        bmi = parsed.weight / ((h / 100) * (h / 100));
        if (parsed.weight > ibw * 1.2) { cgW = adjbw; cgWeightLbl = "AdjBW"; }
        else if (parsed.weight >= ibw) { cgW = ibw; cgWeightLbl = "IBW"; }
      }
      crcl = ((140 - parsed.age) * cgW) / (72 * parsed.scr) * (isF ? 0.85 : 1.0);
    }

    // Check mismatch between top Patient Bar and parsed input
    const barPt = api.calcAdultMetrics();
    const barDiffs = [];
    if (parsed.age !== null && parsed.age !== barPt.age) barDiffs.push(`年齡（輸入 ${parsed.age} vs 頁首 ${barPt.age}）`);
    if (parsed.weight !== null && parsed.weight !== barPt.w) barDiffs.push(`體重（輸入 ${parsed.weight} kg vs 頁首 ${barPt.w} kg）`);
    if (parsed.scr !== null && Math.abs(parsed.scr - barPt.scr) > 0.05) barDiffs.push(`SCr（輸入 ${fmt(parsed.scr, 2)} vs 頁首 ${barPt.scr}）`);

    const activeDiseases = new Set(selectedDiseases);
    if (parsed.cirrhosisState === "confirmed") activeDiseases.add("cirrhosis");
    if (parsed.cirrhosisState === "denied") activeDiseases.delete("cirrhosis");
    if (/(?:心衰竭|HFrEF|CHF)/i.test(text) && !/(?:無|否認|no)\s*(?:心衰竭|HFrEF|CHF)/i.test(text)) activeDiseases.add("hf");
    if (/(?:氣喘|asthma|COPD)/i.test(text) && !/(?:無|否認|no)\s*(?:氣喘|asthma|COPD)/i.test(text)) activeDiseases.add("asthma");
    if (/(?:重症肌無力|myasthenia)/i.test(text) && !/(?:無|否認|no)\s*(?:重症肌無力|myasthenia)/i.test(text)) activeDiseases.add("mg");
    if (/(?:G6PD|蠶豆症)/i.test(text) && !/(?:無|否認|no)\s*(?:G6PD|蠶豆症)/i.test(text)) activeDiseases.add("g6pd");

    const effMetrics = {
      age: parsed.age,
      w: parsed.weight,
      h: parsed.height,
      scr: parsed.scr,
      isF: parsed.sex === "F",
      ibw, adjbw, bmi,
      crcl,
      egfr, // Strictly CKD-EPI eGFR (NEVER copied from CrCl!)
      liver: parsed.liverClass || "normal", // NEVER auto-inferred as B from cirrhosis!
      dialysis: parsed.dialysisState === "confirmed" ? parsed.dialysisType : "none",
      preg: parsed.pregState === "confirmed",
    };

    const orders = parseOrderedDrugs(text, api.getIndex());
    const activeOrders = orders.filter((o) => o.status === "active");
    const outBox = $("rxResultArea");
    if (outBox) {
      outBox.innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--text-muted);">⏳ 正在載入成人藥典分片並執行離線實證判讀...</div>';
    }
    const details = await Promise.all(orders.map((o) => api.getDrugDetail(o.drug.id, o.drug.shard || o.drug.atc1)));
    const topics = api.getTopics();

    // Detect duplicate ingredient orders (e.g. 2 Metformin orders -> flag timing confirmation, DO NOT merge!)
    const idCount = {};
    activeOrders.forEach((o) => { idCount[o.drug.id] = (idCount[o.drug.id] || 0) + 1; });

    // Structured report model (identical source for UI + SOAP clipboard!)
    const reportModel = {
      demographics: [],
      missingRequired,
      allergyAlerts: [],
      diseaseAlerts: [],
      labFindings: [],
      dupOrders: [],
      dupAtc: [],
      ddiAlerts: [],
      drugAudits: [],
    };

    reportModel.demographics.push(
      `年齡：${parsed.age !== null ? parsed.age + " 歲" : "未提供"}`,
      `性別：${parsed.sex === "F" ? "女" : parsed.sex === "M" ? "男" : "未提供"}`,
      `體重：${parsed.weight !== null ? parsed.weight + " kg" : "未提供"}`,
      `身高：${parsed.height !== null ? parsed.height + " cm" : "未提供"}`,
      `SCr：${parsed.scr !== null ? fmt(parsed.scr, 2) + " " + parsed.scrUnit : "未提供"}`,
      `CrCl：${crcl !== null ? fmt(crcl, 1) + " mL/min (" + cgWeightLbl + ")" : "缺體重/年齡/SCr，無法計算"}`,
      `eGFR (CKD-EPI 2021)：${egfr !== null ? fmt(egfr, 1) + " mL/min/1.73 m²" : "缺參數"}`,
      `肝硬化：${parsed.cirrhosisState === "confirmed" ? (parsed.liverClass ? "有 (Child-Pugh " + parsed.liverClass + ")" : "有（Child-Pugh 分級未明，需人工確認）") : parsed.cirrhosisState === "denied" ? "已明確否認" : "未提及"}`,
      `透析：${parsed.dialysisState === "confirmed" ? parsed.dialysisType : parsed.dialysisState === "denied" ? "已明確否認" : "未提及"}`,
      `孕哺：${parsed.pregState === "confirmed" ? "是" : parsed.pregState === "denied" ? "已明確否認" : "未提及"}`
    );

    // 1. Allergy & Disease checks (on active orders only)
    if (!parsed.allergyDenied) {
      for (const aKey of selectedAllergies) {
        const rule = ALLERGY_RULES[aKey];
        if (!rule) continue;
        for (const o of activeOrders) {
          if (rule.direct.test(o.drug.name)) reportModel.allergyAlerts.push({ sev: "danger", drug: o.drug.name, label: rule.label, msg: rule.directMsg });
          else if (rule.cross && rule.cross.test(o.drug.name)) reportModel.allergyAlerts.push({ sev: "warn", drug: o.drug.name, label: `${rule.label}（交叉過敏評估）`, msg: rule.crossMsg });
        }
      }
    }
    for (const dr of DISEASE_RULES) {
      if (!activeDiseases.has(dr.key)) continue;
      for (const o of activeOrders) {
        if (dr.rx.test(o.drug.name)) reportModel.diseaseAlerts.push({ sev: "danger", drug: o.drug.name, disease: dr.label, msg: dr.msg });
      }
    }

    // 2. Lab Findings (cross-linked to both UpToDate Lab Interpretation Monographs & DynaMed Disease Topics!)
    const labs = typeof api.getLabs === "function" ? api.getLabs() : [];
    const findTopic = (kw) => topics.find((t) => t.title.toLowerCase().includes(kw.toLowerCase()));
    const findLab = (kw) => labs.find((l) => l.title.toLowerCase().includes(kw.toLowerCase()));
    if (effMetrics.dialysis !== "none" || (crcl !== null && crcl < 30)) {
      reportModel.labFindings.push({
        sev: "danger",
        title: `重度腎功能不全 / 透析 (${crcl !== null ? "CrCl " + fmt(crcl, 1) + " mL/min" : ""}${effMetrics.dialysis !== "none" ? " · " + effMetrics.dialysis : ""})`,
        detail: "所有經腎排除藥物皆須核對減量、延長間隔或禁用條件。",
        topic: findTopic("acute kidney injury") || findTopic("chronic kidney disease"),
        lab: findLab("creatinine"),
        calcId: "calc-fena",
        calcLabel: "🧪 開啟 FENa / AKI 計算機",
      });
    } else if (crcl !== null && crcl < 60) {
      reportModel.labFindings.push({ sev: "warn", title: `中度腎功能不全 (CrCl ${fmt(crcl, 1)} mL/min)`, detail: "多數經腎排除抗菌藥與抗凝劑須依 CrCl 調整。", topic: findTopic("chronic kidney disease"), lab: findLab("creatinine") });
    }
    if (parsed.alt !== null && parsed.alp !== null && (parsed.alt > 40 || parsed.alp > 120)) {
      const rVal = (parsed.alt / 40) / (parsed.alp / 120);
      const rType = rVal >= 5 ? "肝細胞型 (Hepatocellular)" : rVal <= 2 ? "膽汁鬱積型 (Cholestatic)" : "混合型 (Mixed)";
      reportModel.labFindings.push({ sev: "danger", title: `肝指數異常 — R-Ratio = ${fmt(rVal, 2)}（${rType}）`, detail: `依 ALT ${parsed.alt} (ULN 40) 與 ALP ${parsed.alp} (ULN 120) 估算；建議核對肝毒性藥物。`, topic: findTopic("drug-induced liver") || findTopic("liver injury"), lab: findLab("abnormal liver panel") || findLab("alkaline phosphatase") || findLab("aminotransferase"), calcId: "calc-rratio", calcLabel: "🫀 開啟 R-Ratio 計算機" });
    }
    if (parsed.k !== null && parsed.k >= 5.5) reportModel.labFindings.push({ sev: "danger", title: `高血鉀危急值 (K⁺ = ${parsed.k} mEq/L)`, detail: "檢視保鉀利尿劑、ACEi/ARB、NSAID、TMP-SMX 並評估心電圖與降鉀處置。", topic: findTopic("hyperkalemia"), lab: findLab("high potassium") || findLab("potassium") });
    if (parsed.na !== null && parsed.na < 135) reportModel.labFindings.push({ sev: "warn", title: `低血鈉 (Na⁺ = ${parsed.na} mEq/L)`, detail: "評估體液狀態與可能引起低血鈉之藥物。", topic: findTopic("hyponatremia"), lab: findLab("low sodium") || findLab("sodium") });
    if (parsed.ca !== null && parsed.alb !== null) {
      const corrCa = parsed.ca + 0.8 * (4.0 - parsed.alb);
      reportModel.labFindings.push({ sev: corrCa < 8.5 || corrCa > 10.5 ? "warn" : "ok", title: `校正血鈣 = ${fmt(corrCa, 2)} mg/dL（總 Ca ${parsed.ca} / Albumin ${parsed.alb} g/dL）`, detail: corrCa < 8.5 ? "校正後偏低。" : corrCa > 10.5 ? "校正後偏高。" : "白蛋白校正後落於正常範圍（8.5–10.5 mg/dL）。", lab: corrCa < 8.5 ? findLab("low calcium") : corrCa > 10.5 ? findLab("high calcium") : null });
    }
    if (parsed.plt !== null && parsed.plt < 150000) reportModel.labFindings.push({ sev: parsed.plt < 100000 ? "danger" : "warn", title: `血小板低下 (Plt = ${parsed.plt.toLocaleString()} /μL)`, detail: "警覺出血風險與藥物誘發血小板低下。", topic: findTopic("thrombocytopenia"), lab: findLab("low platelet") || findLab("platelet"), calcId: "calc-4ts", calcLabel: "🩸 開啟 4Ts HIT 評分" });
    if (parsed.hb !== null && parsed.hb < 10) reportModel.labFindings.push({ sev: "warn", title: `貧血 (Hb = ${parsed.hb} g/dL)`, detail: "併用抗凝劑或 NSAID 須密切追蹤出血徵象。", topic: findTopic("anemia in adults") || findTopic("anemia"), lab: findLab("low hemoglobin") || findLab("iron profile") });
    if (parsed.vancTrough !== null && parsed.vancTrough > 20) reportModel.labFindings.push({ sev: "danger", title: `Vancomycin Trough 過高 (${parsed.vancTrough} mcg/mL)`, detail: "腎毒性風險增加，建議評估暫停下劑並以 AUC/MIC 400–600 重新導引。", calcId: "calc-vanc", calcLabel: "💉 開啟 Vancomycin 計算機" });

    // 3. Duplicate ingredient orders (same drug multiple lines) & Duplicate ATC4
    Object.entries(idCount).forEach(([did, cnt]) => {
      if (cnt >= 2) {
        const matched = activeOrders.filter((o) => o.drug.id === did);
        reportModel.dupOrders.push({
          name: matched[0].drug.name,
          lines: matched.map((x) => `${x.dose} ${x.route} ${x.freq}${x.duration ? " (" + x.duration + ")" : ""}`),
        });
      }
    });
    const atc4Map = {};
    activeOrders.forEach((o) => (o.drug.atc4 || []).forEach((c4) => { (atc4Map[c4] = atc4Map[c4] || new Set()).add(o.drug.name); }));
    Object.entries(atc4Map).forEach(([c4, set]) => { if (set.size >= 2) reportModel.dupAtc.push({ c4, names: [...set] }); });

    // 4. Cross-Drug Interactions (active orders only, deduplicated)
    const namesLower = activeOrders.map((o) => o.drug.name.toLowerCase());
    const hasDrug = (rx) => namesLower.some((n) => rx.test(n));
    if (hasDrug(/vancomycin/) && hasDrug(/piperacillin/)) reportModel.ddiAlerts.push({ sev: "Major", pair: "Vancomycin + Piperacillin-tazobactam", msg: "併用顯著增加急性腎損傷 (AKI) 風險，建議評估以 Cefepime 或 Meropenem 替代。" });
    if (hasDrug(/vancomycin/) && hasDrug(/acyclovir/)) reportModel.ddiAlerts.push({ sev: "Major", pair: "Vancomycin + Acyclovir", msg: "雙重腎毒性疊加警訊（Acyclovir 易造成腎小管結晶），請嚴格調整兩者腎臟劑量並充足補水。" });
    if (hasDrug(/apixaban|rivaroxaban|dabigatran|edoxaban|warfarin/) && hasDrug(/ibuprofen|naproxen|ketorolac|diclofenac|celecoxib/)) reportModel.ddiAlerts.push({ sev: "Major", pair: "抗凝劑 + NSAID", msg: "併用顯著增加腸胃道與大出血風險，應避免併用。" });
    if (hasDrug(/meropenem|ertapenem|imipenem/) && hasDrug(/valpro/)) reportModel.ddiAlerts.push({ sev: "Major", pair: "Carbapenem + Valproate", msg: "Carbapenem 會使 Valproate 血中濃度驟降並誘發癲癇，切勿併用。" });

    // 5. Per-Order Audit (strictly grounded in local JSON shards + explicit missing-data guard)
    orders.forEach((o, i) => {
      const det = details[i];
      if (!det) return;
      const adjRows = det.adj_table || [];
      const matchedAdj = (canComputeRenal || canComputeEgfr || effMetrics.liver !== "normal" || effMetrics.dialysis !== "none" || effMetrics.preg)
        ? adjRows.map((r) => ({ row: r, match: api.matchAdjRowToPatient(r, effMetrics) })).filter((x) => x.match.matched || x.match.needsManual)
        : [];

      const orderAlerts = [];
      const lowName = o.drug.name.toLowerCase();
      if (o.status === "active" && crcl !== null) {
        if (lowName.includes("acyclovir") && crcl <= 25 && /(?:Q4H|Q5H|Q6H)/i.test(o.freq)) {
          orderAlerts.push(`CrCl ${fmt(crcl, 1)} mL/min 下醫囑頻次 ${o.freq} 明顯過高，請依專論腎臟調藥表延長給藥間隔以防神經毒性與結晶腎病變。`);
        }
        if (lowName.includes("vancomycin") && crcl < 30 && /(?:QD|Q24H|Q12H|Q8H)/i.test(o.freq)) {
          orderAlerts.push(`CrCl ${fmt(crcl, 1)} mL/min 下固定 ${o.freq} 給藥具蓄積風險，建議依體重負荷劑量後改採血中濃度 (Trough / AUC) 導引。`);
        }
        if (lowName.includes("metformin") && ((egfr !== null && egfr < 30) || crcl < 30)) {
          orderAlerts.push(`重度腎功能不全 (<30) 禁用 Metformin（乳酸中毒風險）。`);
        }
      }
      reportModel.drugAudits.push({ order: o, detail: det, matchedAdj, orderAlerts });
    });

    // --- Render UI from reportModel ---
    let html = `
      <div class="card" style="margin-bottom:14px;border:2px solid var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 style="margin:0;color:var(--primary-dark);">📊 處方與檢驗結構化判讀報告（純本機解析・未外傳資料）</h3>
          <button type="button" id="btnCopySoap" class="btn-outline">📋 複製結構化照會摘要 (SOAP)</button>
        </div>
        <div class="meta-strip" style="margin-bottom:10px;">
          ${reportModel.demographics.map((x) => `<span class="badge badge-info">${esc(x)}</span>`).join(" ")}
          <span class="badge badge-ok">辨識 ${orders.length} 筆醫囑（有效 ${activeOrders.length} 筆）</span>
        </div>
    `;

    if (barDiffs.length) {
      html += `<div class="rx-finding-card warn"><strong>⚠️ 輸入文字與頁首病人參數列不一致：</strong>${esc(barDiffs.join("、"))}。本報告僅採用左側輸入文字之數值；若欲連動全站藥典，請按「同步至上方參數列」。</div>`;
    }

    if (missingRequired.length) {
      html += `
        <div class="rx-finding-card warn" style="border-width:1.5px;">
          <strong>⚠️ 缺漏必要參數（未自動套用假設值）：</strong>缺少 <b>${esc(missingRequired.join("、"))}</b>。
          ${!canComputeRenal ? "已暫停個人化 CrCl 劑量結論，僅列出已確認欄位之靜態安全核對；請補齊後重新判讀。" : ""}
        </div>
      `;
    }

    if (reportModel.dupOrders.length || reportModel.dupAtc.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--warn);">🔁 重複成分／同類醫囑提醒（未自動合併，請確認時序）</h4>`;
      reportModel.dupOrders.forEach((d) => {
        html += `<div class="rx-finding-card warn"><strong>⚠️ 同成分多筆醫囑（待確認時序／階梯減量）：${esc(d.name)}</strong><ul class="bullet-list">${d.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`;
      });
      reportModel.dupAtc.forEach((d) => {
        html += `<div class="rx-finding-card danger"><strong>⛔ 同類重複用藥 (ATC ${esc(d.c4)})：</strong>${esc(d.names.join(" ＋ "))}</div>`;
      });
    }

    if (reportModel.allergyAlerts.length || reportModel.diseaseAlerts.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--danger);">🚨 過敏史與疾病禁忌審查</h4>`;
      reportModel.allergyAlerts.forEach((a) => {
        html += `<div class="rx-finding-card ${a.sev}"><strong>🚨 ${esc(a.drug)} — ${esc(a.label)}</strong><div style="font-size:13px;margin-top:3px;">${esc(a.msg)}</div></div>`;
      });
      reportModel.diseaseAlerts.forEach((d) => {
        html += `<div class="rx-finding-card danger"><strong>⛔ ${esc(d.drug)} — ${esc(d.disease)}</strong><div style="font-size:13px;margin-top:3px;">${esc(d.msg)}</div></div>`;
      });
    }

    if (reportModel.labFindings.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--text);">🔬 檢驗數值判讀與對應指引／計算機</h4>`;
      reportModel.labFindings.forEach((lf) => {
        html += `
          <div class="rx-finding-card ${lf.sev}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${lf.sev === "danger" ? "🚨" : lf.sev === "warn" ? "⚠️" : "✅"} ${esc(lf.title)}</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${lf.calcId ? `<button type="button" class="badge badge-violet" style="cursor:pointer;" data-open-calc="${lf.calcId}">${esc(lf.calcLabel)}</button>` : ""}
                ${lf.lab ? `<button type="button" class="badge badge-info" style="cursor:pointer;" data-rx-lab="${esc(lf.lab.id)}" data-rx-lpanel="${esc(lf.lab.panel)}">🔬 檢驗個論：${esc(lf.lab.title.slice(0, 38))}${lf.lab.title.length > 38 ? "…" : ""}</button>` : ""}
                ${lf.topic ? `<button type="button" class="badge badge-atc" data-rx-topic="${esc(lf.topic.id)}">📚 疾病專論：${esc(lf.topic.title)}</button>` : ""}
              </div>
            </div>
            <div style="font-size:13px;margin-top:4px;">${esc(lf.detail)}</div>
          </div>
        `;
      });
    }

    if (reportModel.ddiAlerts.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--danger);">🔄 重大藥物交互作用警訊</h4>`;
      reportModel.ddiAlerts.forEach((ci) => {
        html += `<div class="rx-finding-card danger"><strong>🚨 [${esc(ci.sev)}] ${esc(ci.pair)}</strong><div style="font-size:13px;margin-top:3px;">${esc(ci.msg)}</div></div>`;
      });
    }

    html += `<h4 style="margin:14px 0 8px;color:var(--primary-dark);">💊 逐筆醫囑核對（保留原行與辨識狀態）</h4>`;
    if (!orders.length) {
      html += '<div class="note-box warn">未辨識出有效英文成分醫囑（純檢驗／否認敘述已自動排除）。</div>';
    } else {
      reportModel.drugAudits.forEach(({ order: o, detail: det, matchedAdj, orderAlerts }) => {
        const exactMatches = matchedAdj.filter((x) => x.match.matched);
        const manualItems = matchedAdj.filter((x) => !x.match.matched && x.match.needsManual);
        const isDanger = orderAlerts.length > 0 || exactMatches.some((x) => /contraindicat|avoid use|do not use/i.test(x.row.action));
        html += `
          <div class="rx-finding-card ${o.status !== "active" ? "" : isDanger ? "danger" : exactMatches.length ? "warn" : "ok"}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <div>
                <strong style="font-size:14.5px;color:var(--primary-dark);">${o.orderNo}. ${esc(o.drug.name)}</strong>
                ${o.status !== "active" ? '<span class="badge badge-cat" style="margin-left:5px;">已停用／過去用藥（不計入現行交互作用）</span>' : ""}
                <span class="dose-chip" style="margin-left:5px;">${esc(o.dose)}</span>
                ${o.route ? `<span class="route-chip" style="margin-left:4px;">${esc(o.route)}</span>` : ""}
                <span class="dose-chip" style="margin-left:4px;">${esc(o.freq)}</span>
                ${o.duration ? `<span class="badge badge-cat" style="margin-left:4px;">${esc(o.duration)}</span>` : ""}
              </div>
              <button type="button" class="badge badge-atc" data-rx-drug="${o.drug.id}" data-rx-shard="${o.drug.shard || o.drug.atc1}">📖 開啟成人專論 →</button>
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:5px;">來源第 ${o.lineNo} 行：<code>${esc(o.rawSegment)}</code></div>
            ${orderAlerts.length ? `<div class="note-box danger" style="margin-top:0;margin-bottom:6px;"><strong>🚨 劑量／頻次異常：</strong>${orderAlerts.map(esc).join("<br/>")}</div>` : ""}
            ${
              exactMatches.length
                ? `<ul class="bullet-list">${exactMatches.map((x) => `<li><span class="badge badge-ok" style="margin-right:5px;">${esc(x.match.reasons.join(" / "))}</span><b>${esc(api.getLocalizedRaw(x.row.cond, "zh", x.row.cond_zh))}：</b>${api.highlightClinicalText(api.getLocalizedRaw(x.row.action, "zh", x.row.action_zh))}</li>`).join("")}</ul>`
                : manualItems.length
                ? `<div class="note-box warn" style="margin-top:4px;"><b>⚠️ 需人工確認肝腎／透析條件（共 ${manualItems.length} 筆）：</b>請點擊右上角「開啟成人專論」核對完整調整表。</div>`
                : `<div style="font-size:12.5px;color:var(--text-muted);">未命中特定腎／肝數值條件；請開啟成人專論核對適應症對應劑量（本系統不以未命中代表已完成劑量判定）。</div>`
            }
          </div>
        `;
      });
    }
    html += `</div>`;
    $("rxReportWrap").innerHTML = html;

    // Build SOAP text from the EXACT same reportModel
    const soapLines = [
      "【成人臨床藥學處方與檢驗判讀摘要（純本機解析）】",
      reportModel.demographics.join("｜"),
      ...(missingRequired.length ? [`[缺漏參數] ${missingRequired.join("、")}（相關個人化結論已暫停）`] : []),
      ...reportModel.allergyAlerts.map((a) => `[過敏] ${a.drug} (${a.label}): ${a.msg}`),
      ...reportModel.diseaseAlerts.map((d) => `[共病禁忌] ${d.drug} (${d.disease}): ${d.msg}`),
      ...reportModel.labFindings.map((l) => `[檢驗] ${l.title}: ${l.detail}`),
      ...reportModel.ddiAlerts.map((c) => `[交互作用/${c.sev}] ${c.pair}: ${c.msg}`),
      ...reportModel.drugAudits.map(({ order: o, orderAlerts }) => `[醫囑#${o.orderNo}] ${o.drug.name} ${o.dose} ${o.route} ${o.freq} ${o.duration} (${o.status})${orderAlerts.length ? " -> " + orderAlerts.join(" ") : ""}`),
    ];

    $("btnCopySoap")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(soapLines.join("\n"));
        $("btnCopySoap").textContent = "✅ 已複製結構化照會摘要！";
        setTimeout(() => ($("btnCopySoap").textContent = "📋 複製結構化照會摘要 (SOAP)"), 1800);
      } catch (_) {
        $("btnCopySoap").textContent = "❌ 複製失敗（瀏覽器權限受限）";
      }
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
    $("rxReportWrap").querySelectorAll("[data-rx-lab]").forEach((b) => {
      b.addEventListener("click", () => {
        if (typeof api.openLabModal === "function") api.openLabModal(b.dataset.rxLab, b.dataset.rxLpanel);
      });
    });
    $("rxReportWrap").querySelectorAll("[data-open-calc]").forEach((b) => {
      b.addEventListener("click", () => window.MDCALC_SUITE?.openPopup(b.dataset.openCalc));
    });
  }

  function initRxReviewer() {
    const drop = $("rxDropzone");
    const inp = $("rxFileInput");
    const ta = $("rxFreeText");
    if (!drop || !inp || !ta) return;

    // Clear stale sample banner & outdated report on ANY user edit!
    ta.addEventListener("input", () => {
      $("rxFileStatus").textContent = "內容已修改，請點擊「立即依據實證藥典判讀」重新分析";
      if ($("rxReportWrap").innerHTML) {
        $("rxReportWrap").innerHTML = '<div class="note-box info">輸入內容已變更，先前的判讀結果已清除；請點擊「立即依據實證藥典判讀」產生最新報告。</div>';
      }
    });

    const handleFile = async (file) => {
      if (!file) return;
      $("rxFileStatus").textContent = `⏳ 正在本機解析檔案：${file.name}...`;
      try {
        const { text, meta } = await extractFileText(file);
        ta.value = text.trim();
        // NEVER auto-run before manual confirmation!
        $("rxFileStatus").textContent = `✅ 已本機解析 ${file.name}（${meta}）。請檢視左側文字並確認無誤後，點擊「立即依據實證藥典判讀」。`;
        $("rxReportWrap").innerHTML = "";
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
      });
    });
    $("rxDiseaseBar")?.querySelectorAll("[data-disease]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.disease;
        if (selectedDiseases.has(k)) { selectedDiseases.delete(k); btn.classList.remove("active"); }
        else { selectedDiseases.add(k); btn.classList.add("active"); }
      });
    });

    $("btnRxSample1").addEventListener("click", () => { ta.value = SAMPLE_1; $("rxFileStatus").textContent = "已載入範例 1（請確認後點擊判讀）"; $("rxReportWrap").innerHTML = ""; });
    $("btnRxSample2").addEventListener("click", () => { ta.value = SAMPLE_2; $("rxFileStatus").textContent = "已載入範例 2（請確認後點擊判讀）"; $("rxReportWrap").innerHTML = ""; });
    $("btnRxClear").addEventListener("click", () => { ta.value = ""; $("rxReportWrap").innerHTML = ""; $("rxFileStatus").textContent = "尚未上傳檔案"; lastParsedPt = null; });
    $("btnRunRxReview").addEventListener("click", runRxReview);
    $("btnSyncRxToBar").addEventListener("click", () => {
      const parsed = lastParsedPt || parsePatientAndLabs(ta.value || "");
      window.ADULT_FORMULARY_API?.syncPatient({
        age: parsed.age,
        sex: parsed.sex,
        weight: parsed.weight,
        height: parsed.height,
        scr: parsed.scr,
        liver: parsed.liverClass || (parsed.cirrhosisState === "denied" ? "normal" : undefined),
        dialysis: parsed.dialysisState === "confirmed" ? parsed.dialysisType : parsed.dialysisState === "denied" ? "none" : undefined,
        preg: parsed.pregState === "confirmed" ? true : parsed.pregState === "denied" ? false : undefined,
      });
      $("btnSyncRxToBar").textContent = "✅ 已將已解析欄位同步至上方參數列！";
      setTimeout(() => ($("btnSyncRxToBar").textContent = "🔄 將解析之病人參數同步至上方參數列"), 1800);
    });
  }

  // Export parser helpers for automated regression testing
  window.RX_REVIEWER_API = { parsePatientAndLabs, parseOrderedDrugs };

  document.addEventListener("DOMContentLoaded", initRxReviewer);
  if (document.readyState !== "loading") initRxReviewer();
})();
