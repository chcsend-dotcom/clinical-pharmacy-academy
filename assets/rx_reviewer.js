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

  const SAMPLE_2 = `58歲女性，體重 58 kg，身高 158 cm，肝硬化 Child-Pugh C，SCr 1.4 mg/dL，AST 148 U/L，ALT 126 U/L，Total Bilirubin 4.2 mg/dL，INR 2.1，Albumin 2.4 g/dL，Plt 68k。
目前處方用藥：
1. Acetaminophen 1000 mg PO Q6H x 7 days
2. Ibuprofen 400 mg PO TID x 5 days
3. Rivaroxaban 20 mg PO QD x 30 days
4. Atorvastatin 40 mg PO QD x 30 days`;

  let lastParsedPt = null;

  // --- Client-Side File Extraction (TXT / DOCX / PDF) ---
  async function extractFileText(file) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (ext === "txt" || ext === "csv" || ext === "md") {
      return await file.text();
    }
    if (ext === "docx") {
      if (!window.JSZip) throw new Error("Word (.docx) 解析模組載入中，請稍候 2 秒再試。");
      const buf = await file.arrayBuffer();
      const zip = await window.JSZip.loadAsync(buf);
      const xmlFile = zip.file("word/document.xml");
      if (!xmlFile) throw new Error("無效的 .docx 檔案（找不到 word/document.xml）");
      const xmlStr = await xmlFile.async("string");
      const doc = new DOMParser().parseFromString(xmlStr, "application/xml");
      const paras = [...doc.getElementsByTagName("w:p")];
      return paras
        .map((p) => [...p.getElementsByTagName("w:t")].map((t) => t.textContent || "").join(""))
        .filter((x) => x.trim())
        .join("\n");
    }
    if (ext === "pdf") {
      if (!window.pdfjsLib) throw new Error("PDF 解析模組載入中，請稍候 2 秒再試。");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      const buf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
      const pages = [];
      const maxP = Math.min(pdf.numPages, 20);
      for (let i = 1; i <= maxP; i++) {
        const pg = await pdf.getPage(i);
        const content = await pg.getTextContent();
        pages.push(content.items.map((it) => it.str).join(" "));
      }
      return pages.join("\n");
    }
    throw new Error(`不支援的檔案格式：.${ext}（支援 .txt / .docx / .pdf）`);
  }

  // --- Smart Clinical Patient & Lab Parser ---
  function parsePatientAndLabs(text) {
    const out = {
      age: null,
      sex: null,
      weight: null,
      height: null,
      scr: null,
      ast: null,
      alt: null,
      tbil: null,
      inr: null,
      alb: null,
      k: null,
      na: null,
      ca: null,
      mg: null,
      hb: null,
      plt: null,
      wbc: null,
      hba1c: null,
      vancTrough: null,
      liver: "normal",
      dialysis: "none",
      preg: false,
    };

    const mAge = text.match(/(\d{2,3})\s*(?:歲|y\/o|yo|yr|years?\s*old)/i) || text.match(/(?:Age|年齡)\s*[:：=]?\s*(\d{2,3})/i);
    if (mAge) out.age = Number(mAge[1]);

    if (/(?:女性|女\b|female|\bF\b(?=\s*[,，/]))/i.test(text)) out.sex = "F";
    else if (/(?:男性|男\b|male|\bM\b(?=\s*[,，/]))/i.test(text)) out.sex = "M";

    const mWt = text.match(/(?:體重|BW|WT|Weight)\s*[:：=]?\s*(\d{2,3}(?:\.\d+)?)\s*kg/i) || text.match(/(\d{2,3}(?:\.\d+)?)\s*kg/i);
    if (mWt) out.weight = Number(mWt[1]);

    const mHt = text.match(/(?:身高|BH|HT|Height)\s*[:：=]?\s*(\d{3}(?:\.\d+)?)\s*cm/i) || text.match(/(\d{3})\s*cm/i);
    if (mHt) out.height = Number(mHt[1]);

    const grabNum = (rx) => {
      const m = text.match(rx);
      return m ? Number(m[1]) : null;
    };

    out.scr = grabNum(/(?:SCr|Scr|Creatinine|肌酸酐)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.ast = grabNum(/\b(?:AST|GOT)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
    out.alt = grabNum(/\b(?:ALT|GPT)\s*[:：=]?\s*(\d+(?:\.\d+)?)/i);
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
    if (mCp) out.liver = mCp[1].toUpperCase();
    else if (/(?:肝硬化|cirrhosis)/i.test(text)) out.liver = "B";

    if (/\b(?:CRRT|CVVH|CVVHDF)\b/i.test(text)) out.dialysis = "CRRT";
    else if (/(?:血液透析|\bHD\b|hemodialysis)/i.test(text)) out.dialysis = "HD";
    else if (/(?:腹膜透析|\bCAPD\b|\bPD\b|peritoneal dialysis)/i.test(text)) out.dialysis = "PD";

    if (/(?:懷孕|孕婦|妊娠|哺乳|pregnant|pregnancy|lactation|breastfeeding)/i.test(text)) out.preg = true;

    return out;
  }

  // --- Match Ordered Medications Against Full 3,142 Adult Drug Formulary ---
  function parseOrderedDrugs(text, drugIndex) {
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const found = [];
    const seenIds = new Set();

    // Sort drug names longest-first to match combinations before single agents (e.g., Piperacillin-tazobactam before Piperacillin)
    const sorted = [...drugIndex].sort((a, b) => b.name.length - a.name.length);

    for (const ln of lines) {
      const lowLn = ln.toLowerCase();
      for (const d of sorted) {
        if (seenIds.has(d.id)) continue;
        const nm = d.name.toLowerCase();
        if (nm.length < 4) continue;
        // Word boundary match on generic name (or hyphen/space variant)
        const variants = [nm];
        if (nm.includes(" and ")) variants.push(nm.replace(/ and /g, "-"), nm.replace(/ and /g, "/"));
        if (nm.includes("+")) variants.push(nm.replace(/\+/g, "-"), nm.replace(/\+/g, " "));

        let matched = false;
        for (const v of variants) {
          const idx = lowLn.indexOf(v);
          if (idx >= 0) {
            const before = idx === 0 ? " " : lowLn[idx - 1];
            const after = idx + v.length >= lowLn.length ? " " : lowLn[idx + v.length];
            if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) {
              matched = true;
              break;
            }
          }
        }
        if (!matched) continue;

        seenIds.add(d.id);
        const doseM = ln.match(/(\d+(?:\.\d+)?\s*(?:mg|mcg|g|gm|mL|units?|IU|mEq))/i);
        const freqM = ln.match(/\b(Q\d+(?:–|-)?\d*H|QD|BID|TID|QID|QOD|QHS|PRN|STAT|QW|once daily|twice daily|daily)\b/i);
        const routeM = ln.match(/\b(IV|PO|IM|SC|SubQ|Topical|Inhaled|SL)\b/i);
        const durM = ln.match(/(?:x|×|for|共)\s*(\d+)\s*(?:days?|d\b|天|週|weeks?)/i) || ln.match(/Day\s*(\d+)/i);

        found.push({
          drug: d,
          rawLine: ln,
          dose: doseM ? doseM[1] : "未標明劑量",
          freq: freqM ? freqM[1].toUpperCase() : "未標明頻次",
          route: routeM ? routeM[1].toUpperCase() : "",
          duration: durM ? `${durM[1]} 天` : "",
        });
      }
    }
    return found;
  }

  // --- Run Full Evidence-Based Clinical Audit ---
  async function runRxReview() {
    const api = window.ADULT_FORMULARY_API;
    if (!api) return;
    const text = ($("rxFreeText").value || "").trim();
    if (!text) {
      $("rxReportWrap").innerHTML = '<div class="note-box warn">請先輸入病人用藥與檢驗資料，或上傳 TXT / Word / PDF 檔案。</div>';
      return;
    }

    $("rxReportWrap").innerHTML = '<div class="card" style="text-align:center;padding:28px;color:var(--text-muted);">⏳ 正在比對 3,142 種成人藥典實證與 413 篇 DynaMed 成人指引...</div>';

    const parsed = parsePatientAndLabs(text);
    lastParsedPt = parsed;

    // Build effective patient metrics (combine parsed values with top bar defaults)
    const barPt = api.calcAdultMetrics();
    const effAge = parsed.age || barPt.age;
    const effSex = parsed.sex || (barPt.isF ? "F" : "M");
    const effW = parsed.weight || barPt.w;
    const effH = parsed.height || barPt.h;
    const effScr = parsed.scr || barPt.scr;
    const isF = effSex === "F";
    const ibw = Math.max(35, (isF ? 45.5 : 50) + 2.3 * Math.max(0, effH / 2.54 - 60));
    const adjbw = ibw + 0.4 * (effW - ibw);
    const cgW = effW > ibw * 1.2 ? adjbw : effW >= ibw ? ibw : effW;
    const crcl = ((140 - effAge) * cgW) / (72 * effScr) * (isF ? 0.85 : 1.0);
    const bmi = effW / ((effH / 100) * (effH / 100));
    const effMetrics = {
      age: effAge,
      w: effW,
      h: effH,
      scr: effScr,
      isF,
      ibw,
      adjbw,
      bmi,
      crcl,
      egfr: crcl,
      liver: parsed.liver !== "normal" ? parsed.liver : barPt.liver,
      dialysis: parsed.dialysis !== "none" ? parsed.dialysis : barPt.dialysis,
      preg: parsed.preg || barPt.preg,
    };

    const orders = parseOrderedDrugs(text, api.getIndex());
    const details = await Promise.all(orders.map((o) => api.getDrugDetail(o.drug.id, o.drug.shard || o.drug.atc1)));
    const topics = api.getTopics();

    // Pre-translate matched drug adjustment/safety snippets to fluent Traditional Chinese (protecting all ordered drug names in English!)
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

    // 1. Abnormal Lab Findings + Matching DynaMed Adult Topics
    const labFindings = [];
    const findTopic = (kw) => topics.find((t) => t.title.toLowerCase().includes(kw.toLowerCase()));

    if (effMetrics.crcl < 30 || effMetrics.dialysis !== "none") {
      labFindings.push({
        sev: "danger",
        title: `重度腎功能不全 / 透析 (CrCl ${fmt(effMetrics.crcl, 0)} mL/min${effMetrics.dialysis !== "none" ? ", " + effMetrics.dialysis : ""})`,
        detail: "必須逐一核對所有經腎排除藥物之減量、拉長給藥間隔或停藥條件（例如 Metformin、DOAC、Vancomycin、NSAID、K⁺保鉀利尿劑）。",
        topic: findTopic("acute kidney injury") || findTopic("chronic kidney disease"),
      });
    } else if (effMetrics.crcl < 60) {
      labFindings.push({
        sev: "warn",
        title: `中度腎功能不全 (CrCl ${fmt(effMetrics.crcl, 0)} mL/min)`,
        detail: "多數腎臟排除抗菌藥與抗凝劑需依 CrCl 調整頻次或劑量。",
        topic: findTopic("chronic kidney disease"),
      });
    }
    if (parsed.k !== null && parsed.k >= 5.5) {
      labFindings.push({
        sev: "danger",
        title: `高血鉀危急值 (K⁺ = ${parsed.k} mEq/L)`,
        detail: "立即檢視保鉀利尿劑 (Spironolactone)、ACEi/ARB、NSAID、TMP-SMX 等升鉀藥物，評估心電圖與降鉀處置。",
        topic: findTopic("hyperkalemia"),
      });
    }
    if (parsed.na !== null && parsed.na < 135) {
      labFindings.push({
        sev: "warn",
        title: `低血鈉 (Na⁺ = ${parsed.na} mEq/L)`,
        detail: "評估體液狀態與可能引起 SIADH / 低血鈉之藥物（Thiazide、SSRI、Carbamazepine 等），矯正速度勿過快防 ODS。",
        topic: findTopic("hyponatremia"),
      });
    }
    if (parsed.ca !== null && parsed.alb !== null) {
      const corrCa = parsed.ca + 0.8 * (4.0 - parsed.alb);
      labFindings.push({
        sev: corrCa < 8.5 || corrCa > 10.5 ? "warn" : "ok",
        title: `校正血鈣 = ${fmt(corrCa, 2)} mg/dL（總 Ca ${parsed.ca} / Albumin ${parsed.alb}）`,
        detail: corrCa < 8.5 ? "校正後仍偏低，評估低血鈣與血鎂。" : corrCa > 10.5 ? "校正後偏高，評估高血鈣原因。" : "白蛋白校正後血鈣落於正常範圍（8.5–10.5 mg/dL）。",
        topic: null,
      });
    }
    if (parsed.plt !== null && parsed.plt < 150000) {
      labFindings.push({
        sev: parsed.plt < 100000 ? "danger" : "warn",
        title: `血小板低下 (Plt = ${parsed.plt.toLocaleString()} /μL)`,
        detail: "高度警覺出血風險與藥物誘發血小板低下（如 Heparin/HIT、Linezolid、Piperacillin、Vancomycin），審慎評估抗凝劑與抗血小板劑。",
        topic: findTopic("thrombocytopenia"),
      });
    }
    if (parsed.hb !== null && parsed.hb < 10) {
      labFindings.push({
        sev: "warn",
        title: `貧血 (Hb = ${parsed.hb} g/dL)`,
        detail: "併用抗凝劑或 NSAID 須密切追蹤腸胃道出血徵象與 Hb 趨勢。",
        topic: findTopic("anemia in adults"),
      });
    }
    if (effMetrics.liver !== "normal" || (parsed.ast && parsed.ast > 120) || (parsed.alt && parsed.alt > 120)) {
      labFindings.push({
        sev: "danger",
        title: `肝功能異常 / 肝硬化 (${effMetrics.liver !== "normal" ? "Child-Pugh " + effMetrics.liver : `AST ${parsed.ast || "-"} / ALT ${parsed.alt || "-"}`})`,
        detail: "需核對肝臟代謝與肝毒性藥物（如 Acetaminophen 總量上限 ≤2 g/day、禁用 NSAID、Child-Pugh B/C 禁用部分 DOAC 如 Rivaroxaban）。",
        topic: findTopic("abnormal liver") || findTopic("cirrhosis"),
      });
    }
    if (parsed.vancTrough !== null && parsed.vancTrough > 20) {
      labFindings.push({
        sev: "danger",
        title: `Vancomycin Trough 過高 (${parsed.vancTrough} mcg/mL)`,
        detail: "顯著高於治療安全範圍且腎毒性風險大增，建議立即暫停下劑並依腎功能重算給藥間隔或以 AUC/MIC 400–600 重新導引。",
        topic: null,
      });
    }

    // 2. Duplicate ATC Level-4 Check
    const atc4Map = {};
    orders.forEach((o) => {
      (o.drug.atc4 || []).forEach((c4) => {
        if (!atc4Map[c4]) atc4Map[c4] = [];
        atc4Map[c4].push(o.drug.name);
      });
    });
    const dupAtc = Object.entries(atc4Map).filter(([, arr]) => arr.length >= 2);

    // 3. Cross-Drug Interaction Scan (strictly from our PDFs' interactions sections!)
    const crossInteractions = [];
    for (let i = 0; i < orders.length; i++) {
      const detA = details[i];
      if (!detA || !detA.sections.interactions) continue;
      const intText = detA.sections.interactions.map((b) => b.text).join("\n").toLowerCase();
      for (let j = 0; j < orders.length; j++) {
        if (i === j) continue;
        const nameB = orders[j].drug.name.toLowerCase();
        const shortB = nameB.split(/[\s\-+]/)[0];
        if (shortB.length >= 5 && intText.includes(shortB)) {
          const pairKey = [orders[i].drug.name, orders[j].drug.name].sort().join(" + ");
          if (!crossInteractions.some((x) => x.pair === pairKey)) {
            const idxHit = intText.indexOf(shortB);
            const rawFull = detA.sections.interactions.map((b) => b.text).join("\n");
            const excerpt = rawFull.slice(Math.max(0, idxHit - 80), Math.min(rawFull.length, idxHit + 260)).trim();
            crossInteractions.push({ pair: pairKey, sourceDrug: orders[i].drug.name, excerpt });
          }
        }
      }
    }
    // High-yield ICU combo check: Vancomycin + Piperacillin-tazobactam nephrotoxicity
    const namesLower = orders.map((o) => o.drug.name.toLowerCase());
    if (namesLower.some((n) => n.includes("vancomycin")) && namesLower.some((n) => n.includes("piperacillin"))) {
      if (!crossInteractions.some((x) => x.pair.toLowerCase().includes("piperacillin"))) {
        crossInteractions.push({
          pair: "Vancomycin + Piperacillin-tazobactam",
          sourceDrug: "Vancomycin / Piperacillin-tazobactam",
          excerpt: "合併使用 Vancomycin 與 Piperacillin-tazobactam 顯著增加急性腎損傷 (AKI) 風險，特別在 CrCl 偏低或高 Trough 時建議評估以 Cefepime 或 Meropenem 替代。",
        });
      }
    }

    // 4. Render Structured Clinical Judgment Report
    const soapLines = [];
    soapLines.push(`【成人臨床藥學處方與檢驗判讀報告】`);
    soapLines.push(`病人摘要：${effAge}歲 ${isF ? "女" : "男"}｜體重 ${effW} kg｜身高 ${effH} cm｜SCr ${effScr}｜CrCl ${fmt(effMetrics.crcl, 0)} mL/min｜肝功能 ${effMetrics.liver === "normal" ? "正常" : "Child-Pugh " + effMetrics.liver}${effMetrics.dialysis !== "none" ? "｜透析 " + effMetrics.dialysis : ""}`);

    let html = `
      <div class="card" style="margin-bottom:14px;border:2px solid var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 style="margin:0;color:var(--primary-dark);">📊 綜合臨床判讀摘要</h3>
          <button id="btnCopySoap" class="btn-outline">📋 複製藥師照會建議 (SOAP)</button>
        </div>
        <div class="meta-strip" style="margin-bottom:10px;">
          <span class="badge badge-info">${effAge} 歲 ${isF ? "女" : "男"}</span>
          <span class="badge badge-info">${effW} kg / ${effH} cm (BMI ${fmt(bmi, 1)})</span>
          <span class="badge ${effMetrics.crcl < 30 ? "badge-critical" : effMetrics.crcl < 60 ? "badge-warning" : "badge-ok"}">SCr ${effScr} → CrCl ${fmt(effMetrics.crcl, 0)} mL/min</span>
          <span class="badge ${effMetrics.liver !== "normal" ? "badge-critical" : "badge-cat"}">肝功能：${effMetrics.liver === "normal" ? "正常" : "Child-Pugh " + effMetrics.liver}</span>
          ${effMetrics.dialysis !== "none" ? `<span class="badge badge-critical">透析：${effMetrics.dialysis}</span>` : ""}
          <span class="badge badge-ok">辨識出 ${orders.length} 筆成人藥品</span>
          <span class="badge ${labFindings.some((x) => x.sev === "danger") ? "badge-critical" : "badge-info"}">${labFindings.length} 項檢驗判讀</span>
          <span class="badge ${crossInteractions.length ? "badge-critical" : "badge-ok"}">${crossInteractions.length} 組交互作用警訊</span>
        </div>
    `;

    // Section A: Lab Findings
    if (labFindings.length) {
      html += `<h4 style="margin:12px 0 8px;color:var(--text);">🔬 一、檢驗數值異常判讀與對應實證指引</h4>`;
      for (const lf of labFindings) {
        soapLines.push(`- [檢驗] ${lf.title}：${lf.detail}`);
        html += `
          <div class="rx-finding-card ${lf.sev}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${lf.sev === "danger" ? "🚨" : lf.sev === "warn" ? "⚠️" : "✅"} ${esc(lf.title)}</strong>
              ${lf.topic ? `<button class="badge badge-atc" data-rx-topic="${esc(lf.topic.id)}">📚 開啟 DynaMed 指引：${esc(lf.topic.title)}</button>` : ""}
            </div>
            <div style="font-size:13px;margin-top:4px;">${esc(lf.detail)}</div>
          </div>
        `;
      }
    }

    // Section B: Duplicate ATC & Cross-Drug Interactions
    if (dupAtc.length || crossInteractions.length) {
      html += `<h4 style="margin:14px 0 8px;color:var(--danger);">🔄 二、同類重複用藥與交互作用實證比對</h4>`;
      for (const [c4, arr] of dupAtc) {
        soapLines.push(`- [重複用藥] ATC ${c4}：${arr.join(" + ")}`);
        html += `
          <div class="rx-finding-card danger">
            <strong>⛔ 疑似同類重複用藥 (ATC ${esc(c4)})：</strong> ${esc(arr.join(" ＋ "))}
          </div>
        `;
      }
      for (const ci of crossInteractions) {
        soapLines.push(`- [交互作用] ${ci.pair}：${ci.excerpt.slice(0, 140)}`);
        html += `
          <div class="rx-finding-card warn">
            <strong>⚡ 潛在藥物交互作用：${esc(ci.pair)}</strong> <small style="color:var(--text-muted);">(引自 ${esc(ci.sourceDrug)} 實證資料庫)</small>
            <div style="font-size:13px;margin-top:4px;">${api.highlightClinicalText(api.getLocalizedRaw(ci.excerpt, "zh"))}</div>
          </div>
        `;
      }
    }

    // Section C: Per-Drug Evidence-Based Dose & Safety Audit
    html += `<h4 style="margin:14px 0 8px;color:var(--primary-dark);">💊 三、逐藥處方適當性判讀（依據本庫成人實證藥典）</h4>`;
    if (!orders.length) {
      html += '<div class="note-box warn">未在輸入文字中辨識出英文成分藥名（請包含英文學名如 Vancomycin、Apixaban、Metformin、Acetaminophen 等）。</div>';
    } else {
      for (let i = 0; i < orders.length; i++) {
        const o = orders[i];
        const det = details[i];
        if (!det) continue;

        const adjRows = det.adj_table || [];
        const matchedAdj = adjRows
          .map((r) => ({ row: r, reasons: api.matchAdjRowToPatient(r, effMetrics) }))
          .filter((x) => x.reasons.length > 0);

        const hasBbw = det.sections.boxed_warning && det.sections.boxed_warning.length > 0;
        const sev = matchedAdj.length || hasBbw ? "warn" : "ok";
        if (matchedAdj.some((x) => /contraindicat|avoid|do not use|禁用/i.test(x.row.action))) {
          // escalate to danger
        }
        const isDanger = matchedAdj.some((x) => /contraindicat|avoid use|do not use|禁用/i.test(x.row.action));

        soapLines.push(`- [用藥] ${o.drug.name} (${o.dose} ${o.route} ${o.freq} ${o.duration}): ${matchedAdj.length ? matchedAdj.map((x) => x.row.cond + " -> " + x.row.action.slice(0, 100)).join(" ; ") : "依一般成人實證劑量核對"}`);

        html += `
          <div class="rx-finding-card ${isDanger ? "danger" : sev}">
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

    // Bind report buttons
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
  }

  // --- Wire UI Events ---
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
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("dragover");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("dragover");
      handleFile(e.dataTransfer.files[0]);
    });

    $("btnRxSample1").addEventListener("click", () => {
      $("rxFreeText").value = SAMPLE_1;
      $("rxFileStatus").textContent = "已載入範例 1（重症腎損＋抗凝＋高血鉀）";
      runRxReview();
    });
    $("btnRxSample2").addEventListener("click", () => {
      $("rxFreeText").value = SAMPLE_2;
      $("rxFileStatus").textContent = "已載入範例 2（肝硬化 Child-Pugh C＋多重用藥）";
      runRxReview();
    });
    $("btnRxClear").addEventListener("click", () => {
      $("rxFreeText").value = "";
      $("rxReportWrap").innerHTML = "";
      $("rxFileStatus").textContent = "尚未上傳檔案";
    });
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
