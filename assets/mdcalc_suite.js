(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  // Strict numeric parser: NEVER falls back to sample value on empty or NaN!
  function readNum(id) {
    const el = $(id);
    if (!el) return null;
    const raw = String(el.value ?? "").trim();
    if (raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  let activeCat = "all";
  let calcQuery = "";
  let initialized = false;

  function drugBtn(name) {
    return `<button type="button" class="badge badge-atc" style="cursor:pointer;" data-calc-jumpdrug="${name}">📖 查藥典：${name}</button>`;
  }

  const CALCULATORS = [
    // ==================== 1. HEPATOLOGY & DILI (4) ====================
    {
      id: "calc-rratio",
      cat: "liver",
      title: "🫀 R-Ratio (R-Factor) 藥物性肝損傷 (DILI) 分型計算機",
      kw: "r ratio r-factor dili liver hepatotoxicity alt alp 肝毒性 藥物性肝損傷",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <label style="font-size:12px;font-weight:700;">ALT (U/L) <input id="rrAlt" class="param-input" type="number" min="0" value="280" /></label>
          <label style="font-size:12px;font-weight:700;">ALT ULN (U/L) <input id="rrAltUln" class="param-input" type="number" min="1" value="40" /></label>
          <label style="font-size:12px;font-weight:700;">ALP (U/L) <input id="rrAlp" class="param-input" type="number" min="0" value="115" /></label>
          <label style="font-size:12px;font-weight:700;">ALP ULN (U/L) <input id="rrAlpUln" class="param-input" type="number" min="1" value="120" /></label>
        </div>
        <div id="rrOut" class="note-box info"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">
          ${drugBtn("Acetaminophen")} ${drugBtn("Amoxicillin")} ${drugBtn("Atorvastatin")} ${drugBtn("Isoniazid")}
        </div>
      `,
      bind() {
        const calc = () => {
          const alt = readNum("rrAlt");
          const altU = readNum("rrAltUln");
          const alp = readNum("rrAlp");
          const alpU = readNum("rrAlpUln");
          if (alt === null || altU === null || alp === null || alpU === null || alt <= 0 || altU <= 0 || alp <= 0 || alpU <= 0) {
            $("rrOut").className = "note-box warn";
            $("rrOut").innerHTML = "請輸入大於 0 的 ALT、ALT ULN、ALP 與 ALP ULN（U/L）後才可計算 R-Ratio。";
            return;
          }
          const r = (alt / altU) / (alp / alpU);
          if (alt <= altU && alp <= alpU) {
            $("rrOut").className = "note-box ok";
            $("rrOut").innerHTML = `<b>R-Ratio = <span class="dose-chip">${fmt(r, 2)}</span> → ALT 與 ALP 皆未高於正常上限（不符合 DILI 分型前提）</b><br/><small>R-Ratio 僅適用於已符合肝生化異常（如 ALT ≥2–5×ULN 或 ALP ≥2×ULN）之疑似藥物性肝損傷分型，正常數值不應直接判為肝損傷。</small>`;
            return;
          }
          let cls = "info", type = "", note = "";
          if (r >= 5) {
            cls = "danger";
            type = "肝細胞型損傷 (Hepatocellular DILI, R ≥ 5)";
            note = "常見致病藥：Acetaminophen、Isoniazid、Statins、Valproate、NSAID；符合 Hy's Law（ALT >3×ULN 且 T-Bil >2×ULN、無膽道阻塞）時急性肝衰竭風險高。";
          } else if (r <= 2) {
            cls = "warn";
            type = "膽汁鬱積型損傷 (Cholestatic DILI, R ≤ 2)";
            note = "常見致病藥：Amoxicillin-clavulanate、Azathioprine、Macrolides；需先排除膽道阻塞。";
          } else {
            cls = "warn";
            type = "混合型損傷 (Mixed DILI, 2 < R < 5)";
            note = "常見致病藥：Phenytoin、Sulfonamides、Carbamazepine、Amoxicillin-clavulanate；建議搭配 Naranjo ADR 量表評估。";
          }
          $("rrOut").className = `note-box ${cls}`;
          $("rrOut").innerHTML = `<b>R-Ratio = <span class="dose-chip">${fmt(r, 2)}</span> → ${type}</b><br/><small>公式：(ALT/ULN) ÷ (ALP/ULN) = ${fmt(alt / altU, 2)} ÷ ${fmt(alp / alpU, 2)}</small><br/>${note}`;
        };
        ["rrAlt", "rrAltUln", "rrAlp", "rrAlpUln"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },
    {
      id: "calc-meld3",
      cat: "liver",
      title: "🫀 MELD 3.0 終末期肝病評分（UNOS 2023）",
      kw: "meld 3.0 cirrhosis liver transplant mortality 肝硬化 肝移植",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <label style="font-size:12px;font-weight:700;">性別 <select id="m3Sex" class="param-select"><option value="M">男</option><option value="F">女 (+1.33)</option></select></label>
          <label style="font-size:12px;font-weight:700;">T-Bil (mg/dL) <input id="m3Bil" class="param-input" type="number" step="0.1" min="0.1" value="2.5" /></label>
          <label style="font-size:12px;font-weight:700;">INR <input id="m3Inr" class="param-input" type="number" step="0.1" min="0.5" value="1.6" /></label>
          <label style="font-size:12px;font-weight:700;">SCr (mg/dL) <input id="m3Scr" class="param-input" type="number" step="0.1" min="0.1" value="1.4" /></label>
          <label style="font-size:12px;font-weight:700;">Na⁺ (mEq/L) <input id="m3Na" class="param-input" type="number" min="100" max="180" value="133" /></label>
          <label style="font-size:12px;font-weight:700;">Albumin (g/dL) <input id="m3Alb" class="param-input" type="number" step="0.1" min="0.5" max="6" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;"><input id="m3Dial" type="checkbox" /> 過去 1 週透析 ≥2 次或 24h CVVHD（SCr 以 3.0 計）</label>
        </div>
        <div id="m3Out" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const bilR = readNum("m3Bil");
          const inrR = readNum("m3Inr");
          const scrR = readNum("m3Scr");
          const naR = readNum("m3Na");
          const albR = readNum("m3Alb");
          const dial = $("m3Dial").checked;
          if (bilR === null || inrR === null || (!dial && scrR === null) || naR === null || albR === null || bilR <= 0 || inrR <= 0 || (!dial && scrR <= 0) || naR <= 0 || albR <= 0) {
            $("m3Out").className = "note-box warn";
            $("m3Out").innerHTML = "請填寫所有大於 0 的檢驗值（T-Bil、INR、SCr、Na⁺、Albumin）以計算 MELD 3.0。";
            return;
          }
          const sex = $("m3Sex").value === "F" ? 1.33 : 0;
          const bil = Math.max(1.0, bilR);
          const inr = Math.max(1.0, inrR);
          const scr = dial ? 3.0 : Math.min(3.0, Math.max(1.0, scrR));
          const na = Math.min(137, Math.max(125, naR));
          const alb = Math.min(3.5, Math.max(1.5, albR));
          const raw = sex + 4.56 * Math.log(bil) + 0.82 * (137 - na) - 0.24 * (137 - na) * Math.log(bil) + 9.09 * Math.log(inr) + 11.14 * Math.log(scr) + 1.85 * (3.5 - alb) - 1.83 * (3.5 - alb) * Math.log(scr) + 6;
          const score = Math.min(40, Math.max(6, Math.round(raw)));
          const cls = score >= 25 ? "danger" : score >= 15 ? "warn" : "ok";
          $("m3Out").className = `note-box ${cls}`;
          $("m3Out").innerHTML = `<b>MELD 3.0 = <span class="dose-chip">${score} 分</span></b>（未四捨五入值 ${fmt(raw, 2)}；UNOS 上下限 6–40 分；SCr 封頂 3.0 mg/dL、Na 箝位 125–137、Alb 箝位 1.5–3.5）`;
        };
        ["m3Sex", "m3Bil", "m3Inr", "m3Scr", "m3Na", "m3Alb", "m3Dial"].forEach((id) => {
          $(id).addEventListener("input", calc);
          $(id).addEventListener("change", calc);
        });
        calc();
      },
    },
    {
      id: "calc-cp",
      cat: "liver",
      title: "🫀 Child-Pugh 肝硬化分級（一鍵連動藥典肝調藥）",
      kw: "child pugh cirrhosis hepatic dosing 肝硬化 分級",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">T-Bil (mg/dL) <select id="cpBil" class="param-select"><option value="1">&lt;2 (+1)</option><option value="2">2–3 (+2)</option><option value="3">&gt;3 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">Albumin (g/dL) <select id="cpAlb" class="param-select"><option value="1">&gt;3.5 (+1)</option><option value="2">2.8–3.5 (+2)</option><option value="3">&lt;2.8 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">INR <select id="cpInr" class="param-select"><option value="1">&lt;1.7 (+1)</option><option value="2">1.7–2.2 (+2)</option><option value="3">&gt;2.2 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">腹水 <select id="cpAsc" class="param-select"><option value="1">無 (+1)</option><option value="2">輕中度 (+2)</option><option value="3">重度 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">腦病變 <select id="cpHe" class="param-select"><option value="1">無 (+1)</option><option value="2">1–2級 (+2)</option><option value="3">3–4級 (+3)</option></select></label>
        </div>
        <div id="cpOut" class="note-box ok"></div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <button type="button" id="btnSyncCp" class="btn-outline">🔄 同步 Child-Pugh 至上方參數列</button>
          <button type="button" id="btnResetCp" class="btn-outline">↩ 恢復肝功能為正常</button>
        </div>
      `,
      bind() {
        let curGrade = "A";
        const calc = () => {
          const pts = ["cpBil", "cpAlb", "cpInr", "cpAsc", "cpHe"].reduce((s, id) => s + Number($(id).value), 0);
          curGrade = pts <= 6 ? "A" : pts <= 9 ? "B" : "C";
          const cls = curGrade === "C" ? "danger" : curGrade === "B" ? "warn" : "ok";
          $("cpOut").className = `note-box ${cls}`;
          $("cpOut").innerHTML = `<b>Child-Pugh = <span class="dose-chip">${pts} 分 (Class ${curGrade})</span></b>（5–6 分 A 級、7–9 分 B 級、10–15 分 C 級）`;
        };
        ["cpBil", "cpAlb", "cpInr", "cpAsc", "cpHe"].forEach((id) => $(id).addEventListener("change", calc));
        $("btnSyncCp").addEventListener("click", () => {
          window.ADULT_FORMULARY_API?.syncPatient({ liver: curGrade });
          $("btnSyncCp").textContent = `✅ 已同步 Child-Pugh ${curGrade}`;
        });
        $("btnResetCp").addEventListener("click", () => {
          window.ADULT_FORMULARY_API?.syncPatient({ liver: "normal" });
          $("btnSyncCp").textContent = "🔄 同步 Child-Pugh 至上方參數列";
        });
        calc();
      },
    },
    {
      id: "calc-fib4",
      cat: "liver",
      title: "🫀 FIB-4 肝纖維化非侵入性指數",
      kw: "fib-4 fibrosis masld nafld liver 肝纖維化",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">年齡 (yr) <input id="f4Age" class="param-input" type="number" min="18" value="58" /></label>
          <label style="font-size:12px;font-weight:700;">AST (U/L) <input id="f4Ast" class="param-input" type="number" min="1" value="65" /></label>
          <label style="font-size:12px;font-weight:700;">ALT (U/L) <input id="f4Alt" class="param-input" type="number" min="1" value="50" /></label>
          <label style="font-size:12px;font-weight:700;">Plt (×10⁹/L) <input id="f4Plt" class="param-input" type="number" min="1" value="145" /></label>
        </div>
        <div id="f4Out" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const age = readNum("f4Age");
          const ast = readNum("f4Ast");
          const alt = readNum("f4Alt");
          const plt = readNum("f4Plt");
          if (age === null || ast === null || alt === null || plt === null || age <= 0 || ast <= 0 || alt <= 0 || plt <= 0) {
            $("f4Out").className = "note-box warn";
            $("f4Out").innerHTML = "請輸入大於 0 的年齡、AST、ALT 與血小板數值（×10⁹/L）。";
            return;
          }
          const v = (age * ast) / (plt * Math.sqrt(alt));
          const lowCut = age >= 65 ? 2.0 : 1.3;
          const cls = v > 2.67 ? "danger" : v >= lowCut ? "warn" : "ok";
          $("f4Out").className = `note-box ${cls}`;
          $("f4Out").innerHTML = `<b>FIB-4 = <span class="dose-chip">${fmt(v, 2)}</span></b> → ${v > 2.67 ? "高風險（>2.67），懷疑進展期纖維化 (F3–F4)。" : v >= lowCut ? `中度不確定區間（${lowCut}–2.67），建議影像評估。` : `低風險（<${lowCut}）。`}<br/><small>適用限制：未滿 35 歲或急性肝炎期準確度受限；≥65 歲低風險門檻採 2.0。</small>`;
        };
        ["f4Age", "f4Ast", "f4Alt", "f4Plt"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },

    // ==================== 2. RENAL, ELECTROLYTES & ABG (6) ====================
    {
      id: "calc-renal-summary",
      cat: "renal",
      title: "🧪 Cockcroft-Gault CrCl & CKD-EPI 2021 eGFR（即時連動上方參數列）",
      kw: "crcl egfr cockcroft gault ckd-epi ibw adjbw bmi bsa 腎功能",
      html: `<div id="renalLiveBox"></div>`,
      bind() { updateRenalLiveBox(); },
    },
    {
      id: "calc-fena",
      cat: "renal",
      title: "🧪 FENa & FEUrea（AKI 腎前性 vs 腎小管壞死 ATN 鑑別）",
      kw: "fena feurea aki prerenal atn 急性腎損傷",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">血 Na (mEq/L) <input id="fnSna" class="param-input" type="number" value="138" /></label>
          <label style="font-size:12px;font-weight:700;">尿 Na (mEq/L) <input id="fnUna" class="param-input" type="number" value="18" /></label>
          <label style="font-size:12px;font-weight:700;">血 Cr (mg/dL) <input id="fnScr" class="param-input" type="number" step="0.1" value="2.4" /></label>
          <label style="font-size:12px;font-weight:700;">尿 Cr (mg/dL) <input id="fnUcr" class="param-input" type="number" value="120" /></label>
          <label style="font-size:12px;font-weight:700;">血 BUN (mg/dL) <input id="fnSbun" class="param-input" type="number" value="48" /></label>
          <label style="font-size:12px;font-weight:700;">尿 BUN (mg/dL) <input id="fnUbun" class="param-input" type="number" value="650" /></label>
        </div>
        <div id="fnOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const sNa = readNum("fnSna"), uNa = readNum("fnUna"), sCr = readNum("fnScr"), uCr = readNum("fnUcr");
          const sBun = readNum("fnSbun"), uBun = readNum("fnUbun");
          const lines = [];
          if (sNa !== null && uNa !== null && sCr !== null && uCr !== null && sNa > 0 && uCr > 0 && sCr >= 0 && uNa >= 0) {
            const fena = (uNa * sCr) / (sNa * uCr) * 100;
            lines.push(`<b>FENa = <span class="dose-chip">${fmt(fena, 2)}%</span></b>（${fena < 1 ? "<1% 傾向腎前性" : fena > 2 ? ">2% 傾向 ATN" : "1–2% 灰區"}）`);
          } else {
            lines.push("<b>FENa：</b>請輸入有效且分母大於 0 的血/尿 Na 與 Cr。");
          }
          if (sBun !== null && uBun !== null && sCr !== null && uCr !== null && sBun > 0 && uCr > 0 && sCr >= 0 && uBun >= 0) {
            const feurea = (uBun * sCr) / (sBun * uCr) * 100;
            lines.push(`<b>FEUrea = <span class="dose-chip">${fmt(feurea, 1)}%</span></b>（${feurea <= 35 ? "≤35% 傾向腎前性（使用利尿劑時常作輔助參考，仍須結合臨床與病史）" : feurea > 50 ? ">50% 傾向 ATN" : "35–50% 灰區"}）`);
          } else {
            lines.push("<b>FEUrea：</b>請輸入有效且分母大於 0 的血/尿 BUN 與 Cr。");
          }
          $("fnOut").innerHTML = lines.join("<br/>");
        };
        ["fnSna", "fnUna", "fnScr", "fnUcr", "fnSbun", "fnUbun"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },
    {
      id: "calc-abg",
      cat: "renal",
      title: "🧪 ABG 酸鹼五步計算機（cAG ＋ Winter's ＋ Delta-Delta）",
      kw: "abg anion gap winters formula delta-delta acidosis alkalosis 酸鹼",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">Na⁺ (mEq/L) <input id="agNa" class="param-input" type="number" value="138" /></label>
          <label style="font-size:12px;font-weight:700;">Cl⁻ (mEq/L) <input id="agCl" class="param-input" type="number" value="100" /></label>
          <label style="font-size:12px;font-weight:700;">HCO₃⁻ (mEq/L) <input id="agHco3" class="param-input" type="number" value="14" /></label>
          <label style="font-size:12px;font-weight:700;">Albumin (g/dL) <input id="agAlb" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;">PaCO₂ (mmHg) <input id="agPco2" class="param-input" type="number" value="29" /></label>
        </div>
        <div id="agOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const na = readNum("agNa"), cl = readNum("agCl"), hco3 = readNum("agHco3"), alb = readNum("agAlb"), pco2 = readNum("agPco2");
          if (na === null || cl === null || hco3 === null || alb === null || pco2 === null) {
            $("agOut").className = "note-box warn";
            $("agOut").innerHTML = "請填寫完整的 Na⁺、Cl⁻、HCO₃⁻、Albumin 與 PaCO₂。";
            return;
          }
          const ag = na - cl - hco3;
          const cag = ag + 2.5 * (4.0 - alb);
          const wLow = 1.5 * hco3 + 8 - 2;
          const wHigh = 1.5 * hco3 + 8 + 2;
          const respTxt = hco3 >= 24 ? "HCO₃⁻ ≥ 24（Winter's 僅適用於代謝性酸中毒）" : pco2 < wLow ? "合併原發性呼吸性鹼中毒" : pco2 > wHigh ? "合併原發性呼吸性酸中毒" : "呼吸代償適當";
          let ddLine = "";
          if (cag <= 12) {
            ddLine = "<b>Delta-Delta：</b>cAG ≤ 12（非 HAGMA，不適用 Delta-Delta）";
          } else if (hco3 >= 24) {
            ddLine = "<b>Delta-Delta：</b>HCO₃⁻ ≥ 24（分母 24 − HCO₃⁻ ≤ 0，代表合併顯著代謝性鹼中毒，不應除以假設常數）";
          } else {
            const dd = (cag - 12) / (24 - hco3);
            const ddTxt = dd < 1 ? "合併非陰離子間隙酸中毒 (NAGMA)" : dd > 2 ? "合併代謝性鹼中毒" : "單純高陰離子間隙酸中毒 (HAGMA)";
            ddLine = `<b>Delta-Delta (ΔcAG / ΔHCO₃⁻) = <span class="dose-chip">${fmt(dd, 2)}</span></b> → ${ddTxt}`;
          }
          $("agOut").className = "note-box info";
          $("agOut").innerHTML = `
            <b>未校正 AG = <span class="dose-chip">${fmt(ag, 1)}</span> ｜ 白蛋白校正 cAG = <span class="dose-chip">${fmt(cag, 1)}</span></b><br/>
            <b>Winter's 預期 PaCO₂ = <span class="dose-chip">${fmt(wLow, 1)}–${fmt(wHigh, 1)} mmHg</span></b>（實測 ${pco2} → ${respTxt}）<br/>
            ${ddLine}
          `;
        };
        ["agNa", "agCl", "agHco3", "agAlb", "agPco2"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },
    {
      id: "calc-osm",
      cat: "renal",
      title: "🧪 血清滲透壓與 Osmolar Gap（毒性醇類／Mannitol 監測）",
      kw: "osmolar gap osmolality methanol ethylene glycol mannitol 滲透壓",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">Na⁺ (mEq/L) <input id="osNa" class="param-input" type="number" value="140" /></label>
          <label style="font-size:12px;font-weight:700;">Glucose (mg/dL) <input id="osGlu" class="param-input" type="number" value="110" /></label>
          <label style="font-size:12px;font-weight:700;">BUN (mg/dL) <input id="osBun" class="param-input" type="number" value="18" /></label>
          <label style="font-size:12px;font-weight:700;">實測 Osm (mOsm/kg) <input id="osMeas" class="param-input" type="number" value="315" /></label>
        </div>
        <div id="osOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const na = readNum("osNa"), glu = readNum("osGlu"), bun = readNum("osBun"), meas = readNum("osMeas");
          if (na === null || glu === null || bun === null || na <= 0 || glu < 0 || bun < 0) {
            $("osOut").className = "note-box warn";
            $("osOut").innerHTML = "請輸入有效的 Na⁺、Glucose 與 BUN。";
            return;
          }
          const calcOsm = 2 * na + glu / 18 + bun / 2.8;
          if (meas === null || meas <= 0) {
            $("osOut").className = "note-box info";
            $("osOut").innerHTML = `<b>計算滲透壓 = <span class="dose-chip">${fmt(calcOsm, 1)} mOsm/kg</span></b><br/>請輸入「實測滲透壓 (mOsm/kg)」以計算 Osmolar Gap。`;
            return;
          }
          const gap = meas - calcOsm;
          const cls = gap > 20 ? "danger" : gap > 10 ? "warn" : "ok";
          $("osOut").className = `note-box ${cls}`;
          $("osOut").innerHTML = `<b>計算滲透壓 = <span class="dose-chip">${fmt(calcOsm, 1)} mOsm/kg</span> ｜ Osmolar Gap = <span class="dose-chip">${fmt(gap, 1)}</span></b><br/>${gap > 20 ? "明顯升高（>20）：留意毒性醇類中毒或 Mannitol 蓄積（>20 建議暫停 Mannitol）。" : gap > 10 ? "輕度升高（>10）：留意乙醇、Mannitol 或早期醇類中毒。" : "正常範圍（≤10）。"}`;
        };
        ["osNa", "osGlu", "osBun", "osMeas"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },
    {
      id: "calc-na",
      cat: "renal",
      title: "🧪 高血糖校正血鈉 (Katz/Hillier) ＋ 自由水缺乏量 (FWD)",
      kw: "corrected sodium hyperglycemia free water deficit dka hhs 血鈉",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">實測 Na⁺ (mEq/L) <input id="naVal" class="param-input" type="number" value="132" /></label>
          <label style="font-size:12px;font-weight:700;">血糖 (mg/dL) <input id="naGlu" class="param-input" type="number" value="480" /></label>
          <label style="font-size:12px;font-weight:700;">體重 (kg) <input id="naWt" class="param-input" type="number" value="70" /></label>
          <label style="font-size:12px;font-weight:700;">TBW 係數 <select id="naTbw" class="param-select"><option value="0.6">成年男 (0.6)</option><option value="0.5">成年女/高齡男 (0.5)</option><option value="0.45">高齡女 (0.45)</option></select></label>
        </div>
        <div id="naOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const na = readNum("naVal"), glu = readNum("naGlu"), wt = readNum("naWt"), tbw = readNum("naTbw");
          if (na === null || glu === null || wt === null || tbw === null || na <= 0 || glu < 0 || wt <= 0) {
            $("naOut").className = "note-box warn";
            $("naOut").innerHTML = "請輸入有效的實測 Na⁺ (mEq/L)、血糖 (mg/dL) 與體重 (kg)。";
            return;
          }
          const cKatz = na + 0.016 * Math.max(0, glu - 100);
          const cHill = na + 0.024 * Math.max(0, glu - 100);
          const tbwL = tbw * wt;
          const fwdKatz = cKatz > 140 ? tbwL * (cKatz / 140 - 1) : 0;
          const fwdHill = cHill > 140 ? tbwL * (cHill / 140 - 1) : 0;
          $("naOut").className = "note-box info";
          $("naOut").innerHTML = `<b>Katz 校正血鈉 (+1.6/100) = <span class="dose-chip">${fmt(cKatz, 1)} mEq/L</span> ｜ Hillier (+2.4/100，血糖 &gt;400 常用) = <span class="dose-chip">${fmt(cHill, 1)} mEq/L</span></b><br/><b>自由水缺乏量 FWD（TBW = ${fmt(tbwL, 1)} L，目標 Na⁺ 140 mEq/L）：</b>以 Katz (${fmt(cKatz, 1)}) 計 = <span class="dose-chip">${fmt(fwdKatz, 2)} L</span>；以 Hillier (${fmt(cHill, 1)}) 計 = <span class="dose-chip">${fmt(fwdHill, 2)} L</span>`;
        };
        ["naVal", "naGlu", "naWt", "naTbw"].forEach((id) => $(id).addEventListener("input", calc));
        $("naTbw").addEventListener("change", calc);
        calc();
      },
    },
    {
      id: "calc-ca-pht",
      cat: "renal",
      title: "🧪 校正血鈣 (Corrected Ca) ＋ Winter-Tozer 校正 Phenytoin",
      kw: "corrected calcium phenytoin winter tozer albumin 血鈣",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">Albumin (g/dL) <input id="cpAlb2" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;">總 Ca (mg/dL) <input id="cpCa2" class="param-input" type="number" step="0.1" value="8.0" /></label>
          <label style="font-size:12px;font-weight:700;">Phenytoin (mcg/mL) <input id="cpPht2" class="param-input" type="number" step="0.5" value="" placeholder="選填" /></label>
          <label style="font-size:12px;font-weight:700;"><input id="cpEsrd" type="checkbox" /> CrCl &lt;10 / 透析 (係數 0.1)</label>
        </div>
        <div id="cpOut2" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const alb = readNum("cpAlb2"), ca = readNum("cpCa2"), pht = readNum("cpPht2");
          if (alb === null || alb <= 0) {
            $("cpOut2").className = "note-box warn";
            $("cpOut2").innerHTML = "請輸入大於 0 的 Albumin (g/dL)。";
            return;
          }
          const lines = [];
          if (ca !== null && ca > 0) {
            const cCa = ca + 0.8 * (4.0 - alb);
            lines.push(`<b>校正血鈣 = <span class="dose-chip">${fmt(cCa, 2)} mg/dL</span></b>（正常 8.5–10.5 mg/dL）`);
          } else {
            lines.push("<b>校正血鈣：</b>請輸入總血鈣 (mg/dL)。");
          }
          if (pht !== null && pht >= 0) {
            const factor = $("cpEsrd").checked ? 0.1 : 0.2;
            const cPht = pht / (factor * alb + 0.1);
            lines.push(`<b>Winter-Tozer 校正 Phenytoin = <span class="dose-chip">${fmt(cPht, 1)} mcg/mL</span></b>（治療窗 10–20 mcg/mL；係數 ${factor}）`);
          } else {
            lines.push("<b>校正 Phenytoin：</b>未輸入實測 Phenytoin 濃度（留空不預設數值）。");
          }
          $("cpOut2").className = "note-box info";
          $("cpOut2").innerHTML = lines.join("<br/>");
        };
        ["cpAlb2", "cpCa2", "cpPht2", "cpEsrd"].forEach((id) => $(id).addEventListener("input", calc));
        $("cpEsrd").addEventListener("change", calc);
        calc();
      },
    },

    // ==================== 3. CARDIOLOGY & ANTICOAGULATION (5) ====================
    {
      id: "calc-chads",
      cat: "cv",
      title: "❤️ CHA₂DS₂-VASc & ESC 2024 CHA₂DS₂-VA（AF 中風風險與抗凝）",
      kw: "cha2ds2-vasc cha2ds2-va af atrial fibrillation doac stroke 心房顫動",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;align-items:center;">
          <label style="font-weight:700;">年齡層（單選）：
            <select id="chAgeBand" class="param-select">
              <option value="0">&lt;65 歲 (0)</option>
              <option value="1" selected>65–74 歲 (+1)</option>
              <option value="2">≥75 歲 (+2)</option>
            </select>
          </label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 心衰竭 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" checked /> 高血壓 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 糖尿病 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="2" /> 中風/TIA史 (+2)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 血管疾病 (+1)</label>
          <label><input type="checkbox" id="chFem" /> 女性 (+1, 僅計入 VASc)</label>
        </div>
        <div id="chOut" class="note-box warn"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">${drugBtn("Apixaban")} ${drugBtn("Rivaroxaban")} ${drugBtn("Dabigatran")} ${drugBtn("Edoxaban")}</div>
      `,
      bind() {
        const calc = () => {
          let va = Number($("chAgeBand").value) || 0;
          document.querySelectorAll(".ch-cb").forEach((cb) => { if (cb.checked) va += Number(cb.dataset.pt); });
          const vasc = va + ($("chFem").checked ? 1 : 0);
          const rec = va >= 2 ? "建議啟動口服抗凝劑（ESC 2024 CHA₂DS₂-VA ≥2）" : va === 1 ? "可考慮啟動口服抗凝劑（需綜合評估出血風險）" : "低風險（CHA₂DS₂-VA = 0），通常無須常規抗凝";
          $("chOut").className = `note-box ${va >= 2 ? "danger" : va === 1 ? "warn" : "ok"}`;
          $("chOut").innerHTML = `<b>ESC 2024 CHA₂DS₂-VA = <span class="dose-chip">${va} 分</span> ｜ CHA₂DS₂-VASc = <span class="dose-chip">${vasc} 分</span></b><br/>${rec}`;
        };
        $("chAgeBand").addEventListener("change", calc);
        document.querySelectorAll(".ch-cb, #chFem").forEach((el) => el.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-hasbled",
      cat: "cv",
      title: "❤️ HAS-BLED 抗凝出血風險評分（獨立範例計算）",
      kw: "has-bled bleeding anticoagulation 出血風險",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="hb-cb" /> 未控高血壓 SBP &gt;160 mmHg (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 腎功能異常 SCr ≥2.3 mg/dL 或透析 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 肝硬化/肝異常 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 中風史 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 出血史/貧血 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> INR 不穩 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 高齡 &gt;65 歲 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 併用抗血小板/NSAID (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 酗酒 ≥8杯/週 (+1)</label>
        </div>
        <div id="hbOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          let s = 0;
          document.querySelectorAll(".hb-cb").forEach((cb) => { if (cb.checked) s++; });
          $("hbOut").className = `note-box ${s >= 3 ? "danger" : "ok"}`;
          $("hbOut").innerHTML = `<b>HAS-BLED = <span class="dose-chip">${s} 分</span></b>（滿分 9 分）→ ${s >= 3 ? "高出血風險（≥3 分）：<b>不可單獨以此停用抗凝劑</b>，應矯正可逆因子（停 NSAID、控血壓、加 PPI）並加強追蹤。" : "低中度出血風險（<3 分）。"}`;
        };
        document.querySelectorAll(".hb-cb").forEach((cb) => cb.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-wells",
      cat: "cv",
      title: "❤️ Wells Score（PE 肺栓塞雙分層版）",
      kw: "wells score pe pulmonary embolism vte 肺栓塞",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="wp-cb" data-pt="3" /> DVT 臨床徵象 (+3)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="3" /> PE 為最可能診斷 (+3)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1.5" /> 心跳 &gt;100 bpm (+1.5)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1.5" /> 4週內手術/制動 ≥3天 (+1.5)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1.5" /> 曾有 DVT/PE 史 (+1.5)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1" /> 咳血 (+1)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1" /> 活動性惡性腫瘤 (+1)</label>
        </div>
        <div id="wpOut" class="note-box ok"></div>
      `,
      bind() {
        const calc = () => {
          let s = 0;
          document.querySelectorAll(".wp-cb").forEach((cb) => { if (cb.checked) s += Number(cb.dataset.pt); });
          $("wpOut").className = `note-box ${s > 4 ? "danger" : "ok"}`;
          $("wpOut").innerHTML = `<b>Wells PE = <span class="dose-chip">${fmt(s, 1)} 分</span></b> → ${s > 4 ? "PE Likely (&gt;4 分)：建議安排 CTPA 並評估經驗性抗凝。" : "PE Unlikely (≤4 分)：建議先測高敏感 D-dimer 排除。"}`;
        };
        document.querySelectorAll(".wp-cb").forEach((cb) => cb.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-4ts",
      cat: "cv",
      title: "🩸 4Ts Score（HIT 肝素誘發血小板低下機率）",
      kw: "4ts hit heparin thrombocytopenia argatroban bivalirudin 肝素",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">血小板下降 <select id="t4Plt" class="param-select"><option value="">— 請選擇 —</option><option value="0">&lt;30% 或最低 &lt;10×10⁹/L (0)</option><option value="1">30–50% 或（&gt;50% 且最低 10–19×10⁹/L） (1)</option><option value="2">&gt;50% 且最低 ≥20×10⁹/L (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">發病時序 <select id="t4Time" class="param-select"><option value="">— 請選擇 —</option><option value="0">≤4 天且近期無暴露 (0)</option><option value="1">&gt;10 天、時序不清、或 ≤1 天（30–100 天內曾暴露） (1)</option><option value="2">5–10 天或 ≤1 天（30 天內曾暴露） (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">血栓併發 <select id="t4Thr" class="param-select"><option value="">— 請選擇 —</option><option value="0">無 (0)</option><option value="1">進展/復發血栓、非壞死皮膚病灶或疑似血栓 (1)</option><option value="2">確定新血栓、皮膚壞死或急性全身反應 (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">其他原因 <select id="t4Oth" class="param-select"><option value="">— 請選擇 —</option><option value="0">明確其他原因 (0)</option><option value="1">可能有其他原因 (1)</option><option value="2">無其他明確原因 (2)</option></select></label>
        </div>
        <div id="t4Out" class="note-box info"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">${drugBtn("Argatroban")} ${drugBtn("Bivalirudin")} ${drugBtn("Fondaparinux")}</div>
      `,
      bind() {
        const calc = () => {
          const vals = ["t4Plt", "t4Time", "t4Thr", "t4Oth"].map((id) => $(id).value);
          if (vals.some((v) => v === "")) {
            $("t4Out").className = "note-box info";
            $("t4Out").innerHTML = "<b>尚未完整評估</b>：請依 ASH 4Ts 準則完成全部 4 題選填（未填項目不預設為 0 分）。";
            return;
          }
          const s = vals.reduce((a, v) => a + Number(v), 0);
          $("t4Out").className = `note-box ${s >= 6 ? "danger" : s >= 4 ? "warn" : "ok"}`;
          $("t4Out").innerHTML = `<b>4Ts = <span class="dose-chip">${s} 分</span></b>（0–3 低、4–5 中、6–8 高）→ ${s >= 6 ? "高度可能：立即停用所有 Heparin/LMWH，檢驗 PF4 並改用非肝素抗凝劑。" : s >= 4 ? "中度可能：停用肝素、送檢 PF4 並評估非肝素抗凝。" : "低度可能：陰性預測值高，通常可排除 HIT。"}`;
        };
        ["t4Plt", "t4Time", "t4Thr", "t4Oth"].forEach((id) => $(id).addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-qtc",
      cat: "cv",
      title: "❤️ QTc 校正計算機（Bazett / Fridericia / Framingham）",
      kw: "qtc bazett fridericia framingham tdp torsades 心電圖",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">QT (ms) <input id="qtMs" class="param-input" type="number" min="100" max="900" value="420" /></label>
          <label style="font-size:12px;font-weight:700;">心跳 HR (bpm) <input id="qtHr" class="param-input" type="number" min="20" max="250" value="88" /></label>
        </div>
        <div id="qtOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const qt = readNum("qtMs"), hr = readNum("qtHr");
          if (qt === null || hr === null || qt <= 0 || hr <= 0) {
            $("qtOut").className = "note-box warn";
            $("qtOut").innerHTML = "請輸入大於 0 的 QT (ms) 與心跳 HR (bpm)。";
            return;
          }
          const rr = 60 / hr;
          const baz = qt / Math.sqrt(rr);
          const fri = qt / Math.cbrt(rr);
          const fra = qt + 154 * (1 - rr);
          let cls = "ok", interp = "正常範圍（一般參考：男 <450 ms、女 <460 ms；心跳偏快／偏慢時優先採 Fridericia）。";
          if (fri >= 500) {
            cls = "danger";
            interp = "🚨 QTc ≥500 ms：高度 Torsades de Pointes (TdP) 風險！檢視並停用 QTc 延長藥，維持 K⁺ ≥4.0 mEq/L、Mg²⁺ ≥2.0 mg/dL。";
          } else if (fri >= 460) {
            cls = "warn";
            interp = "⚠️ QTc 延長（460–499 ms）：留意 QTc 延長藥物疊加，追蹤心電圖並維持 K⁺ ≥4.0 mEq/L、Mg²⁺ ≥2.0 mg/dL。";
          }
          $("qtOut").className = `note-box ${cls}`;
          $("qtOut").innerHTML = `<b>Fridericia = <span class="dose-chip">${fmt(fri, 0)} ms</span></b> ｜ <b>Bazett = <span class="dose-chip">${fmt(baz, 0)} ms</span></b> ｜ <b>Framingham = <span class="dose-chip">${fmt(fra, 0)} ms</span></b><br/>${interp}`;
        };
        ["qtMs", "qtHr"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },

    // ==================== 4. ID, CRITICAL CARE & BURN (4) ====================
    {
      id: "calc-vanc",
      cat: "id",
      title: "💉 Vancomycin 負荷與維持劑量估算（連動上方體重、CrCl 與透析）",
      kw: "vancomycin auc mic loading trough 抗菌藥",
      html: `<div id="vancLiveBox"></div><div style="margin-top:8px;">${drugBtn("Vancomycin")}</div>`,
      bind() { updateVancLiveBox(); },
    },
    {
      id: "calc-ag",
      cat: "id",
      title: "💉 Aminoglycoside 延長間隔法（Hartford 5–7 mg/kg）",
      kw: "aminoglycoside gentamicin tobramycin amikacin hartford",
      html: `<div id="agLiveBox"></div><div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">${drugBtn("Gentamicin")} ${drugBtn("Amikacin")}</div>`,
      bind() { updateAgLiveBox(); },
    },
    {
      id: "calc-curb",
      cat: "id",
      title: "🦠 CURB-65 社區型肺炎嚴重度評分",
      kw: "curb-65 cap pneumonia 肺炎",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="cb65" /> 意識混亂 Confusion (+1)</label>
          <label><input type="checkbox" class="cb65" /> BUN &gt;19 mg/dL (+1)</label>
          <label><input type="checkbox" class="cb65" /> 呼吸 RR ≥30 次/分 (+1)</label>
          <label><input type="checkbox" class="cb65" /> SBP &lt;90 或 DBP ≤60 mmHg (+1)</label>
          <label><input type="checkbox" class="cb65" /> 年齡 ≥65 歲 (+1)</label>
        </div>
        <div id="cb65Out" class="note-box ok"></div>
      `,
      bind() {
        const calc = () => {
          let s = 0;
          document.querySelectorAll(".cb65").forEach((c) => { if (c.checked) s++; });
          $("cb65Out").className = `note-box ${s >= 3 ? "danger" : s === 2 ? "warn" : "ok"}`;
          $("cb65Out").innerHTML = `<b>CURB-65 = <span class="dose-chip">${s} 分</span></b> → ${s >= 3 ? "重度 CAP（3–5 分）：建議住院並評估 ICU 收治。" : s === 2 ? "中度 CAP（2 分）：建議短期住院或嚴密追蹤。" : "輕度 CAP（0–1 分）：可評估門診治療。"}`;
        };
        document.querySelectorAll(".cb65").forEach((c) => c.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-parkland",
      cat: "id",
      title: "🔥 Parkland / ABA 燒燙傷輸液復甦估算（教學與起始參考）",
      kw: "parkland aba burn fluid lr 燒燙傷 輸液",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">公式 <select id="pkMult" class="param-select"><option value="2">ABA 成人熱燒傷 (2 mL/kg/%)</option><option value="4" selected>經典 Parkland (4 mL/kg/%)</option></select></label>
          <label style="font-size:12px;font-weight:700;">體重 (kg) <input id="pkWt" class="param-input" type="number" min="1" value="70" /></label>
          <label style="font-size:12px;font-weight:700;">%TBSA (0–100) <input id="pkTbsa" class="param-input" type="number" min="0" max="100" value="30" /></label>
          <label style="font-size:12px;font-weight:700;">傷後已過 (hr) <input id="pkHrs" class="param-input" type="number" min="0" max="24" step="0.5" value="0" /></label>
          <label style="font-size:12px;font-weight:700;">已給液量 (mL) <input id="pkGiven" class="param-input" type="number" min="0" value="0" /></label>
        </div>
        <div id="pkOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const mult = readNum("pkMult"), wt = readNum("pkWt"), tbsa = readNum("pkTbsa"), hrs = readNum("pkHrs"), given = readNum("pkGiven");
          if (mult === null || wt === null || tbsa === null || hrs === null || given === null || wt <= 0 || tbsa < 0 || tbsa > 100 || hrs < 0 || hrs > 24 || given < 0) {
            $("pkOut").className = "note-box warn";
            $("pkOut").innerHTML = "請輸入有效的體重 (>0)、%TBSA (0–100)、傷後已過時數 (0–24h) 與已給液量 (≥0)。";
            return;
          }
          const tot = mult * wt * tbsa;
          const half = tot / 2;
          if (tbsa === 0) {
            $("pkOut").className = "note-box ok";
            $("pkOut").innerHTML = `<b>24 小時 LR 總量 = <span class="dose-chip">0 mL</span></b>（TBSA = 0%，無需燒傷復甦補液）。`;
            return;
          }
          let phaseTxt = "";
          if (hrs >= 8) {
            const rem16Hrs = Math.max(0, 24 - hrs);
            const excess = Math.max(0, given - half);
            const rem16 = Math.max(0, half - excess);
            phaseTxt = `前 8 小時階段已過（不補算追趕速率）；後 16 小時剩餘 ${rem16Hrs > 0 ? `<span class="dose-chip">${fmt(rem16, 0)} mL</span>（<span class="dose-chip">${fmt(rem16 / rem16Hrs, 0)} mL/hr</span>）` : "復甦期已結束"}`;
          } else {
            const remFirst8 = Math.max(0, half - given);
            const remHrs = 8 - hrs;
            const excess = Math.max(0, given - half);
            const rem16 = Math.max(0, half - excess);
            phaseTxt = `前 8 小時剩餘：<span class="dose-chip">${fmt(remFirst8, 0)} mL</span> / ${fmt(remHrs, 1)}h（<span class="dose-chip">${fmt(remFirst8 / remHrs, 0)} mL/hr</span>）<br/>後 16 小時：<span class="dose-chip">${fmt(rem16, 0)} mL</span>（<span class="dose-chip">${fmt(rem16 / 16, 0)} mL/hr</span>）`;
          }
          $("pkOut").className = "note-box info";
          $("pkOut").innerHTML = `<b>24 小時 LR 起始估算 = <span class="dose-chip">${fmt(tot, 0)} mL</span></b>（${mult === 2 ? "ABA 成人熱燒傷 ≥20% TBSA 起始 2 mL" : "經典 Parkland 4 mL"}）<br/>${phaseTxt}<br/><small>僅供起始估算，實際須每小時依尿量（成人 0.5 mL/kg/hr）動態調整，不可作為固定補液醫囑。</small>`;
        };
        ["pkMult", "pkWt", "pkTbsa", "pkHrs", "pkGiven"].forEach((id) => { $(id).addEventListener("input", calc); $(id).addEventListener("change", calc); });
        calc();
      },
    },

    // ==================== 5. CLINICAL PHARMACY, ADR & CONVERSIONS (3) ====================
    {
      id: "calc-naranjo",
      cat: "pharm",
      title: "💊 Naranjo ADR 藥物不良反應因果關係評估量表（10 題完整版）",
      kw: "naranjo adr adverse drug reaction causality 不良反應",
      html: `
        <div id="narQuestions" style="display:grid;grid-template-columns:1fr;gap:5px;font-size:12.5px;margin-bottom:10px;"></div>
        <div id="narOut" class="note-box info"></div>
      `,
      bind() {
        const qs = [
          ["1. 過去是否已有此不良反應之確切文獻報告？", 1, 0],
          ["2. 不良反應是否於給予可疑藥物之後才發生？", 2, -1],
          ["3. 停藥或給予拮抗劑後，不良反應是否改善？", 1, 0],
          ["4. 再次給藥後，不良反應是否再度出現？", 2, -1],
          ["5. 是否有其他原因可單獨引起此反應？", -1, 2],
          ["6. 給予安慰劑後是否也出現相同反應？", -1, 1],
          ["7. 血中或體液藥品濃度是否達已知中毒濃度？", 1, 0],
          ["8. 增減劑量時反應是否隨之加重或減輕？", 1, 0],
          ["9. 病人過去接觸相同或類似藥物時是否曾發生類似反應？", 1, 0],
          ["10. 此不良反應是否有客觀檢驗或臨床證據證實？", 1, 0],
        ];
        $("narQuestions").innerHTML = qs
          .map(
            (q, i) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 8px;border-radius:7px;background:var(--surface-alt);">
            <span>${q[0]}</span>
            <select class="param-select nar-sel" data-y="${q[1]}" data-n="${q[2]}" style="width:92px;">
              <option value="0">未知 (0)</option>
              <option value="y">是 (${q[1] > 0 ? "+" + q[1] : q[1]})</option>
              <option value="n">否 (${q[2] > 0 ? "+" + q[2] : q[2]})</option>
            </select>
          </div>
        `
          )
          .join("");
        const calc = () => {
          let tot = 0, answered = 0;
          document.querySelectorAll(".nar-sel").forEach((sel) => {
            if (sel.value === "y") { tot += Number(sel.dataset.y); answered++; }
            else if (sel.value === "n") { tot += Number(sel.dataset.n); answered++; }
          });
          if (answered === 0) {
            $("narOut").className = "note-box info";
            $("narOut").innerHTML = "<b>尚未評估</b>（10 題皆為未知；請依個案情況逐題選填「是」或「否」）。";
            return;
          }
          const lbl = tot >= 9 ? "確定相關 (Definite, ≥9)" : tot >= 5 ? "很可能相關 (Probable, 5–8)" : tot >= 1 ? "可能相關 (Possible, 1–4)" : "存疑 (Doubtful, ≤0)";
          $("narOut").className = `note-box ${tot >= 9 ? "danger" : tot >= 5 ? "warn" : "info"}`;
          $("narOut").innerHTML = `<b>Naranjo 總分 = <span class="dose-chip">${tot} 分</span> → ${lbl}</b>（已填 ${answered}/10 題）`;
        };
        document.querySelectorAll(".nar-sel").forEach((s) => s.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-steroid",
      cat: "pharm",
      title: "💊 類固醇抗發炎等效劑量動態換算器",
      kw: "steroid corticosteroid prednisone methylprednisolone dexamethasone hydrocortisone 類固醇",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <select id="stFrom" class="param-select">
            <option value="20">Hydrocortisone (等效 20 mg)</option>
            <option value="5" selected>Prednisone / Prednisolone (等效 5 mg)</option>
            <option value="4">Methylprednisolone (等效 4 mg)</option>
            <option value="0.75">Dexamethasone (等效 0.75 mg)</option>
          </select>
          <input id="stDose" class="param-input" type="number" min="0" value="40" /> <span style="font-size:12.5px;font-weight:700;">mg</span>
        </div>
        <div id="stOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const base = readNum("stFrom"), mg = readNum("stDose");
          if (base === null || mg === null || base <= 0 || mg < 0) {
            $("stOut").className = "note-box warn";
            $("stOut").innerHTML = "請輸入大於或等於 0 的劑量 (mg)。";
            return;
          }
          const ratio = mg / base;
          $("stOut").className = "note-box info";
          $("stOut").innerHTML = `
            <b>等效抗發炎劑量換算結果：</b><br/>
            • Hydrocortisone：<span class="dose-chip">${fmt(ratio * 20, 2)} mg</span><br/>
            • Prednisone / Prednisolone：<span class="dose-chip">${fmt(ratio * 5, 2)} mg</span><br/>
            • Methylprednisolone：<span class="dose-chip">${fmt(ratio * 4, 2)} mg</span><br/>
            • Dexamethasone：<span class="dose-chip">${fmt(ratio * 0.75, 2)} mg</span>
          `;
        };
        $("stFrom").addEventListener("change", calc);
        $("stDose").addEventListener("input", calc);
        calc();
      },
    },
    {
      id: "calc-opioid-inf",
      cat: "pharm",
      title: "💊 Opioid 嗎啡等效劑量 (MME) 與靜脈幫浦輸注換算",
      kw: "opioid mme morphine fentanyl hydromorphone infusion pump drip rate 嗎啡 幫浦",
      html: `
        <div style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px dashed var(--border);">
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px;align-items:center;">
            <strong style="font-size:12px;">Opioid MME：</strong>
            <select id="opDrug" class="param-select">
              <option value="1">Morphine PO (×1)</option>
              <option value="3">Morphine IV (×3)</option>
              <option value="1.5">Oxycodone PO (×1.5)</option>
              <option value="5">Hydromorphone PO (CDC 2022 ×5)</option>
              <option value="20">Hydromorphone IV (×20)</option>
              <option value="2.4">Fentanyl 貼片 mcg/hr (×2.4)</option>
              <option value="0.2">Tramadol PO (CDC 2022 ×0.2)</option>
            </select>
            <input id="opVal" class="param-input" type="number" min="0" value="30" /> <span style="font-size:12px;">mg/day (貼片為 mcg/hr)</span>
          </div>
          <div id="opOut" class="note-box info"></div>
        </div>
        <div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px;align-items:center;">
            <strong style="font-size:12px;">幫浦換算：</strong>
            <label style="font-size:12px;">體重 (kg) <input id="infWt" class="param-input" type="number" min="1" value="70" /></label>
            <label style="font-size:12px;">濃度 (mg/mL) <input id="infConc" class="param-input" type="number" step="0.01" min="0.001" value="0.08" /></label>
            <label style="font-size:12px;">速率 (mcg/kg/min) <input id="infDose" class="param-input" type="number" step="0.01" min="0" value="0.1" /></label>
          </div>
          <div id="infOut" class="note-box ok"></div>
        </div>
      `,
      bind() {
        const calcOp = () => {
          const v = readNum("opVal"), f = readNum("opDrug");
          if (v === null || f === null || v < 0) {
            $("opOut").className = "note-box warn";
            $("opOut").innerHTML = "請輸入大於或等於 0 的每日劑量。";
            return;
          }
          const mme = v * f;
          $("opOut").className = `note-box ${mme >= 90 ? "danger" : mme >= 50 ? "warn" : "info"}`;
          $("opOut").innerHTML = `<b>每日口服嗎啡等效劑量 (CDC 2022) = <span class="dose-chip">${fmt(mme, 1)} MME/day</span></b><br/><small>⚠️ MME 僅供慢性非癌痛過量風險監測參考，不可直接作為跨藥種換藥處方或套用於癌痛輪換。</small>`;
        };
        const calcInf = () => {
          const wt = readNum("infWt"), conc = readNum("infConc"), dose = readNum("infDose");
          if (wt === null || conc === null || dose === null || wt <= 0 || conc <= 0 || dose < 0) {
            $("infOut").className = "note-box warn";
            $("infOut").innerHTML = "請輸入有效數值（體重 > 0、濃度 > 0 mg/mL、速率 ≥ 0 mcg/kg/min）。";
            return;
          }
          const mlHr = (dose * wt * 60) / (conc * 1000);
          $("infOut").className = "note-box ok";
          $("infOut").innerHTML = `<b>靜脈幫浦流速 = <span class="dose-chip">${fmt(mlHr, 2)} mL/hr</span></b>（例：Norepinephrine 4 mg/50 mL = 0.08 mg/mL）`;
        };
        ["opDrug", "opVal"].forEach((id) => { $(id).addEventListener("input", calcOp); $(id).addEventListener("change", calcOp); });
        ["infWt", "infConc", "infDose"].forEach((id) => $(id).addEventListener("input", calcInf));
        calcOp();
        calcInf();
      },
    },
  ];

  function updateRenalLiveBox() {
    const box = $("renalLiveBox");
    const api = window.ADULT_FORMULARY_API;
    if (!box || !api) return;
    const m = api.calcAdultMetrics();
    box.innerHTML = `
      <div class="table-wrap">
        <table class="cmp-table">
          <tbody>
            <tr><td class="row-lbl">Cockcroft-Gault CrCl</td><td><b>${fmt(m.crcl, 1)} mL/min</b> <small>(採用 ${m.cgWeightLbl})</small></td></tr>
            <tr><td class="row-lbl">CKD-EPI 2021 eGFR</td><td><b>${fmt(m.egfr, 1)} mL/min/1.73 m²</b></td></tr>
            <tr><td class="row-lbl">IBW / AdjBW</td><td><b>${fmt(m.ibw, 1)} kg</b> / <b>${fmt(m.adjbw, 1)} kg</b></td></tr>
            <tr><td class="row-lbl">BMI / BSA (Mosteller)</td><td><b>BMI ${fmt(m.bmi, 1)} kg/m²</b> ｜ <b>BSA ${fmt(m.bsa, 2)} m²</b></td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  function updateVancLiveBox() {
    const box = $("vancLiveBox");
    const api = window.ADULT_FORMULARY_API;
    if (!box || !api) return;
    const m = api.calcAdultMetrics();
    const CAP_LOAD = 3000;
    const CAP_MAINT = 2000;
    const rawLo = Math.round((m.w * 20) / 250) * 250;
    const rawHi = Math.round((m.w * 25) / 250) * 250;
    const loadLo = Math.min(CAP_LOAD, Math.max(500, rawLo));
    const loadHi = Math.min(CAP_LOAD, Math.max(loadLo, rawHi));
    const maint = Math.min(CAP_MAINT, Math.max(500, Math.round((m.w * 15) / 250) * 250));
    const loadStr = loadLo === loadHi ? `${loadHi} mg（已達 3,000 mg 單次上限）` : `${loadLo}–${loadHi} mg`;

    let freq = "";
    if (m.dialysis === "HD") freq = "血液透析 (HD)：首劑負荷後於透析結束補藥並監測透析前濃度";
    else if (m.dialysis === "PD") freq = "腹膜透析 (PD)：依血中濃度與腹膜炎途徑（IP/IV）調整";
    else if (m.dialysis === "CRRT") freq = "CRRT：負荷 20–25 mg/kg，後續 7.5–10 mg/kg Q12H 並於 24h 內測濃度";
    else if (m.crcl >= 60) freq = "Q8–12H（目標 AUC/MIC 400–600）";
    else if (m.crcl >= 30) freq = "Q24H（目標 AUC/MIC 400–600）";
    else freq = "單劑負荷後依 24h 血中濃度導引，不可固定每日給藥";

    const obesityNote = m.w > 120 || m.bmi >= 40 ? `<br/><span style="color:var(--warn);font-weight:700;">⚠️ 極度肥胖體重 (${m.w} kg)：負荷劑量上限 3,000 mg、單次維持上限 2,000 mg，務必採貝氏 AUC 監測。</span>` : "";

    box.innerHTML = `
      <div class="note-box info" style="margin-top:0;">
        <b>目前體重 ${m.w} kg / CrCl ${fmt(m.crcl, 0)} mL/min${m.dialysis !== "none" ? " / " + m.dialysis : ""}：</b><br/>
        • 負荷劑量 (20–25 mg/kg ABW，上限 3,000 mg)：<span class="dose-chip">${loadStr} IV × 1</span><br/>
        • 維持估算 (15 mg/kg ABW，單次上限 2,000 mg)：<span class="dose-chip">${maint} mg IV</span> — ${freq}${obesityNote}
      </div>
    `;
  }

  function updateAgLiveBox() {
    const box = $("agLiveBox");
    const api = window.ADULT_FORMULARY_API;
    if (!box || !api) return;
    const m = api.calcAdultMetrics();
    const useWt = m.w > m.ibw * 1.2 ? m.adjbw : m.w;
    const lbl = m.w > m.ibw * 1.2 ? "AdjBW" : "ABW";

    if (m.dialysis !== "none") {
      box.innerHTML = `
        <div class="note-box warn" style="margin-top:0;">
          <b>透析模式 (${m.dialysis}) 不適用 Hartford 延長間隔法：</b><br/>
          • 建議改採透析專用負荷劑量（Gentamicin/Tobramycin 1.5–2 mg/kg；Amikacin 5–7.5 mg/kg），後續依透析後／透析前血中濃度 (TDM) 補藥。
        </div>
      `;
      return;
    }

    const interval = m.crcl >= 60 ? "Q24H" : m.crcl >= 40 ? "Q36H" : m.crcl >= 20 ? "Q48H" : "CrCl <20 不適用延長間隔法，改傳統劑量＋TDM";
    box.innerHTML = `
      <div class="note-box info" style="margin-top:0;">
        <b>計量體重：${fmt(useWt, 1)} kg (${lbl}) / CrCl ${fmt(m.crcl, 0)} mL/min：</b><br/>
        • Gentamicin / Tobramycin (5–7 mg/kg)：<span class="dose-chip">${fmt(useWt * 5, 0)}–${fmt(useWt * 7, 0)} mg IV</span> — ${interval}<br/>
        • Amikacin (15–20 mg/kg)：<span class="dose-chip">${fmt(useWt * 15, 0)}–${fmt(useWt * 20, 0)} mg IV</span> — ${interval}
      </div>
    `;
  }

  // Render all 22 cards ONCE, then filter by display:none so switching categories NEVER loses user input!
  function buildAllCalcCardsOnce() {
    const grid = $("adultCalcGrid");
    if (!grid || initialized) return;
    initialized = true;
    grid.innerHTML = CALCULATORS.map(
      (c) => `
      <div class="card" id="${c.id}" data-calc-cat="${c.cat}" data-calc-kw="${(c.title + " " + c.kw).toLowerCase()}">
        <h3 style="margin:0 0 10px;font-size:14.5px;color:var(--primary-dark);">${c.title}</h3>
        ${c.html}
      </div>
    `
    ).join("");
    CALCULATORS.forEach((c) => c.bind && c.bind());
    grid.querySelectorAll("[data-calc-jumpdrug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const api = window.ADULT_FORMULARY_API;
        if (!api) return;
        const name = btn.dataset.calcJumpdrug.toLowerCase();
        const hit = api.getIndex().find((d) => d.name.toLowerCase() === name) || api.getIndex().find((d) => d.name.toLowerCase().includes(name));
        if (hit) {
          closeCalcPopup();
          api.openDrugModal(hit.id, hit.shard || hit.atc1);
        }
      });
    });
  }

  function filterMdCalcGrid() {
    const grid = $("adultCalcGrid");
    if (!grid) return;
    if (!initialized) buildAllCalcCardsOnce();
    const q = calcQuery.trim().toLowerCase();
    let shown = 0;
    grid.querySelectorAll("[data-calc-cat]").forEach((card) => {
      const okCat = activeCat === "all" || card.dataset.calcCat === activeCat;
      const okQ = !q || card.dataset.calcKw.includes(q);
      const vis = okCat && okQ;
      card.style.display = vis ? "" : "none";
      if (vis) shown++;
    });
    if ($("mdcalcCountLabel")) $("mdcalcCountLabel").textContent = `顯示 ${shown} / ${CALCULATORS.length} 項臨床計算機`;
  }

  // In-Place Floating Calculator Popup
  let popupActiveCard = null;
  let popupPlaceholder = null;
  let popupPrevDisplay = "";

  function closeCalcPopup() {
    const modal = $("calcPopupModal");
    if (modal) modal.classList.remove("open");
    if (popupActiveCard && popupPlaceholder && popupPlaceholder.parentNode) {
      popupActiveCard.style.display = popupPrevDisplay;
      popupPlaceholder.parentNode.replaceChild(popupActiveCard, popupPlaceholder);
    }
    popupActiveCard = null;
    popupPlaceholder = null;
  }

  function openCalcPopup(calcId) {
    if (!initialized) buildAllCalcCardsOnce();
    const card = document.getElementById(calcId);
    const modal = $("calcPopupModal");
    const body = $("calcPopupBody");
    if (!card || !modal || !body) return;

    closeCalcPopup();
    const def = CALCULATORS.find((c) => c.id === calcId);
    if ($("calcPopupTitle")) $("calcPopupTitle").textContent = def ? def.title : "臨床計算機";

    popupPrevDisplay = card.style.display;
    card.style.display = "";
    popupPlaceholder = document.createElement("div");
    popupPlaceholder.style.display = "none";
    card.parentNode.insertBefore(popupPlaceholder, card);
    popupActiveCard = card;

    body.innerHTML = "";
    body.appendChild(card);
    modal.classList.add("open");
  }

  function initMdCalc() {
    $("mdcalcCatBar")?.querySelectorAll("[data-ccat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.ccat;
        $("mdcalcCatBar").querySelectorAll("[data-ccat]").forEach((b) => b.classList.toggle("active", b === btn));
        filterMdCalcGrid();
      });
    });
    $("mdcalcSearch")?.addEventListener("input", (e) => {
      calcQuery = e.target.value;
      filterMdCalcGrid();
    });
    $("btnCalcPopupClose")?.addEventListener("click", closeCalcPopup);
    $("calcPopupModal")?.addEventListener("click", (e) => {
      if (e.target === $("calcPopupModal")) closeCalcPopup();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("calcPopupModal")?.classList.contains("open")) closeCalcPopup();
    });
    buildAllCalcCardsOnce();
    filterMdCalcGrid();
  }

  window.MDCALC_SUITE = {
    openPopup: openCalcPopup,
    closePopup: closeCalcPopup,
    onPatientUpdate() {
      updateRenalLiveBox();
      updateVancLiveBox();
      updateAgLiveBox();
    },
  };

  document.addEventListener("DOMContentLoaded", initMdCalc);
  if (document.readyState !== "loading") initMdCalc();
})();
