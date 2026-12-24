(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  let activeCat = "all";
  let calcQuery = "";

  // Helper to jump straight to a drug in the Adult Formulary
  function drugBtn(name) {
    return `<button class="badge badge-atc" style="cursor:pointer;" data-calc-jumpdrug="${name}">📖 查藥典：${name}</button>`;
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
          <label style="font-size:12px;font-weight:700;">ALT (U/L) <input id="rrAlt" class="param-input" type="number" value="280" /></label>
          <label style="font-size:12px;font-weight:700;">ALT 上限 ULN <input id="rrAltUln" class="param-input" type="number" value="40" /></label>
          <label style="font-size:12px;font-weight:700;">ALP (U/L) <input id="rrAlp" class="param-input" type="number" value="115" /></label>
          <label style="font-size:12px;font-weight:700;">ALP 上限 ULN <input id="rrAlpUln" class="param-input" type="number" value="120" /></label>
        </div>
        <div id="rrOut" class="note-box info"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">
          ${drugBtn("Acetaminophen")} ${drugBtn("Amoxicillin")} ${drugBtn("Atorvastatin")} ${drugBtn("Isoniazid")}
        </div>
      `,
      bind() {
        const calc = () => {
          const alt = Number($("rrAlt").value) || 0;
          const altU = Math.max(1, Number($("rrAltUln").value) || 40);
          const alp = Math.max(0.1, Number($("rrAlp").value) || 1);
          const alpU = Math.max(1, Number($("rrAlpUln").value) || 120);
          const r = (alt / altU) / (alp / alpU);
          let cls = "info", type = "", note = "";
          if (r >= 5) {
            cls = "danger";
            type = "肝細胞型損傷 (Hepatocellular DILI, R ≥ 5)";
            note = "常見致病藥：Acetaminophen、Isoniazid、Statins、Valproate、NSAID；符合 Hy's Law（ALT >3×ULN 且 T-Bil >2×ULN、無膽道阻塞）時急性肝衰竭死亡率高達 10–50%！";
          } else if (r <= 2) {
            cls = "warn";
            type = "膽汁鬱積型損傷 (Cholestatic DILI, R ≤ 2)";
            note = "常見致病藥：Amoxicillin-clavulanate、Azathioprine、Anabolic steroids、Chlorpromazine、Macrolides；需先排除膽道阻塞。";
          } else {
            cls = "warn";
            type = "混合型損傷 (Mixed DILI, 2 < R < 5)";
            note = "常見致病藥：Phenytoin、Sulfonamides、Carbamazepine、Amoxicillin-clavulanate；建議搭配 Naranjo ADR 量表評估因果關係。";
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
      title: "🫀 MELD 3.0 終末期肝病評分（UNOS 最新版）",
      kw: "meld 3.0 cirrhosis liver transplant mortality 肝硬化 肝移植",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <label style="font-size:12px;font-weight:700;">性別 <select id="m3Sex" class="param-select"><option value="M">男</option><option value="F">女 (+1.33)</option></select></label>
          <label style="font-size:12px;font-weight:700;">T-Bil <input id="m3Bil" class="param-input" type="number" step="0.1" value="2.5" /></label>
          <label style="font-size:12px;font-weight:700;">INR <input id="m3Inr" class="param-input" type="number" step="0.1" value="1.6" /></label>
          <label style="font-size:12px;font-weight:700;">SCr <input id="m3Scr" class="param-input" type="number" step="0.1" value="1.4" /></label>
          <label style="font-size:12px;font-weight:700;">Na⁺ <input id="m3Na" class="param-input" type="number" value="133" /></label>
          <label style="font-size:12px;font-weight:700;">Alb <input id="m3Alb" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;"><input id="m3Dial" type="checkbox" /> 1週內透析≥2次</label>
        </div>
        <div id="m3Out" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const sex = $("m3Sex").value === "F" ? 1.33 : 0;
          const bil = Math.max(1.0, Number($("m3Bil").value) || 1.0);
          const inr = Math.max(1.0, Number($("m3Inr").value) || 1.0);
          const scr = $("m3Dial").checked ? 3.0 : Math.min(3.0, Math.max(1.0, Number($("m3Scr").value) || 1.0));
          const na = Math.min(137, Math.max(125, Number($("m3Na").value) || 137));
          const alb = Math.min(3.5, Math.max(1.5, Number($("m3Alb").value) || 3.5));
          const raw = sex + 4.56 * Math.log(bil) + 0.82 * (137 - na) - 0.24 * (137 - na) * Math.log(bil) + 9.09 * Math.log(inr) + 11.14 * Math.log(scr) + 1.85 * (3.5 - alb) - 1.83 * (3.5 - alb) * Math.log(scr) + 6;
          const score = Math.min(40, Math.max(6, Math.round(raw)));
          const cls = score >= 25 ? "danger" : score >= 15 ? "warn" : "ok";
          $("m3Out").className = `note-box ${cls}`;
          $("m3Out").innerHTML = `<b>MELD 3.0 = <span class="dose-chip">${score} 分</span></b>（原值 ${fmt(raw, 1)}；上下限 6–40 分）<br/>${score >= 25 ? "極高 90 天死亡風險，建議優先評估肝臟移植與嚴格避開肝腎毒性藥。" : score >= 15 ? "中高度風險，建議肝臟專科評估移植資格並避開 NSAID / 肝毒性藥物。" : "相對較低短期死亡率，持續門診追蹤與預防併發症。"}`;
        };
        ["m3Sex", "m3Bil", "m3Inr", "m3Scr", "m3Na", "m3Alb", "m3Dial"].forEach((id) => $(id).addEventListener("input", calc));
        ["m3Sex", "m3Dial"].forEach((id) => $(id).addEventListener("change", calc));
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
          <label style="font-size:12px;font-weight:700;">T-Bil <select id="cpBil" class="param-select"><option value="1">&lt;2 (+1)</option><option value="2">2–3 (+2)</option><option value="3">&gt;3 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">Albumin <select id="cpAlb" class="param-select"><option value="1">&gt;3.5 (+1)</option><option value="2">2.8–3.5 (+2)</option><option value="3">&lt;2.8 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">INR <select id="cpInr" class="param-select"><option value="1">&lt;1.7 (+1)</option><option value="2">1.7–2.2 (+2)</option><option value="3">&gt;2.2 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">腹水 <select id="cpAsc" class="param-select"><option value="1">無 (+1)</option><option value="2">輕中度 (+2)</option><option value="3">重度 (+3)</option></select></label>
          <label style="font-size:12px;font-weight:700;">腦病變 <select id="cpHe" class="param-select"><option value="1">無 (+1)</option><option value="2">1–2級 (+2)</option><option value="3">3–4級 (+3)</option></select></label>
        </div>
        <div id="cpOut" class="note-box ok"></div>
        <button id="btnSyncCp" class="btn-outline" style="margin-top:8px;">🔄 同步 Child-Pugh 分級至上方參數列</button>
      `,
      bind() {
        let curGrade = "A";
        const calc = () => {
          const pts = ["cpBil", "cpAlb", "cpInr", "cpAsc", "cpHe"].reduce((s, id) => s + Number($(id).value), 0);
          curGrade = pts <= 6 ? "A" : pts <= 9 ? "B" : "C";
          const cls = curGrade === "C" ? "danger" : curGrade === "B" ? "warn" : "ok";
          $("cpOut").className = `note-box ${cls}`;
          $("cpOut").innerHTML = `<b>Child-Pugh = <span class="dose-chip">${pts} 分 (Class ${curGrade})</span></b><br/>${curGrade === "C" ? "失代償重度肝硬化：多數經肝代謝藥物須減量 50% 以上或禁用（如 Rivaroxaban、NSAID）。" : curGrade === "B" ? "中度肝損：顯著影響高萃取率與 CYP 代謝藥物，開啟藥典請核對肝臟調藥表。" : "代償期肝硬化：多數藥物可維持標準劑量但須密切追蹤肝功能。"}`;
        };
        ["cpBil", "cpAlb", "cpInr", "cpAsc", "cpHe"].forEach((id) => $(id).addEventListener("change", calc));
        $("btnSyncCp").addEventListener("click", () => {
          window.ADULT_FORMULARY_API?.syncPatient({ liver: curGrade });
          $("btnSyncCp").textContent = `✅ 已同步 Child-Pugh ${curGrade} 至上方參數列！`;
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
          <label style="font-size:12px;font-weight:700;">年齡 <input id="f4Age" class="param-input" type="number" value="58" /></label>
          <label style="font-size:12px;font-weight:700;">AST <input id="f4Ast" class="param-input" type="number" value="65" /></label>
          <label style="font-size:12px;font-weight:700;">ALT <input id="f4Alt" class="param-input" type="number" value="50" /></label>
          <label style="font-size:12px;font-weight:700;">Plt (×10⁹/L) <input id="f4Plt" class="param-input" type="number" value="145" /></label>
        </div>
        <div id="f4Out" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const age = Number($("f4Age").value) || 50;
          const ast = Number($("f4Ast").value) || 30;
          const alt = Math.max(1, Number($("f4Alt").value) || 30);
          const plt = Math.max(1, Number($("f4Plt").value) || 200);
          const v = (age * ast) / (plt * Math.sqrt(alt));
          const lowCut = age >= 65 ? 2.0 : 1.3;
          const cls = v > 2.67 ? "danger" : v >= lowCut ? "warn" : "ok";
          $("f4Out").className = `note-box ${cls}`;
          $("f4Out").innerHTML = `<b>FIB-4 = <span class="dose-chip">${fmt(v, 2)}</span></b> → ${v > 2.67 ? "高度懷疑進展期纖維化 (F3–F4)，建議安排肝纖維化掃描 (FibroScan) 與專科評估。" : v >= lowCut ? "中度不確定區間，建議進一步影像評估。" : `低風險（< ${lowCut}，陰性預測值高，進展期纖維化機率低）。`}`;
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
          <label style="font-size:12px;font-weight:700;">血 Na <input id="fnSna" class="param-input" type="number" value="138" /></label>
          <label style="font-size:12px;font-weight:700;">尿 Na <input id="fnUna" class="param-input" type="number" value="18" /></label>
          <label style="font-size:12px;font-weight:700;">血 Cr <input id="fnScr" class="param-input" type="number" step="0.1" value="2.4" /></label>
          <label style="font-size:12px;font-weight:700;">尿 Cr <input id="fnUcr" class="param-input" type="number" value="120" /></label>
          <label style="font-size:12px;font-weight:700;">血 BUN <input id="fnSbun" class="param-input" type="number" value="48" /></label>
          <label style="font-size:12px;font-weight:700;">尿 BUN <input id="fnUbun" class="param-input" type="number" value="650" /></label>
        </div>
        <div id="fnOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const sNa = Math.max(1, Number($("fnSna").value) || 138);
          const uNa = Number($("fnUna").value) || 0;
          const sCr = Math.max(0.1, Number($("fnScr").value) || 1);
          const uCr = Math.max(1, Number($("fnUcr").value) || 100);
          const sBun = Math.max(1, Number($("fnSbun").value) || 20);
          const uBun = Number($("fnUbun").value) || 0;
          const fena = (uNa * sCr) / (sNa * uCr) * 100;
          const feurea = (uBun * sCr) / (sBun * uCr) * 100;
          $("fnOut").innerHTML = `
            <b>FENa = <span class="dose-chip">${fmt(fena, 2)}%</span></b>（${fena < 1 ? "傾向腎前性 Prerenal" : fena > 2 ? "傾向腎實質／ATN" : "灰區 1–2%"}）<br/>
            <b>FEUrea = <span class="dose-chip">${fmt(feurea, 1)}%</span></b>（${feurea <= 35 ? "≤35% 傾向腎前性（使用利尿劑時比 FENa 更準確！）" : feurea > 50 ? ">50% 傾向 ATN" : "灰區 35–50%"}）
          `;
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
          <label style="font-size:12px;font-weight:700;">Na⁺ <input id="agNa" class="param-input" type="number" value="138" /></label>
          <label style="font-size:12px;font-weight:700;">Cl⁻ <input id="agCl" class="param-input" type="number" value="100" /></label>
          <label style="font-size:12px;font-weight:700;">HCO₃⁻ <input id="agHco3" class="param-input" type="number" value="14" /></label>
          <label style="font-size:12px;font-weight:700;">Albumin <input id="agAlb" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;">PaCO₂ <input id="agPco2" class="param-input" type="number" value="29" /></label>
        </div>
        <div id="agOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const na = Number($("agNa").value) || 138;
          const cl = Number($("agCl").value) || 100;
          const hco3 = Number($("agHco3").value) || 24;
          const alb = Number($("agAlb").value) || 4.0;
          const pco2 = Number($("agPco2").value) || 40;
          const ag = na - cl - hco3;
          const cag = ag + 2.5 * (4.0 - alb);
          const wLow = 1.5 * hco3 + 8 - 2;
          const wHigh = 1.5 * hco3 + 8 + 2;
          const dd = (cag - 12) / Math.max(0.5, 24 - hco3);
          const respTxt = pco2 < wLow ? "合併原發性呼吸性鹼中毒" : pco2 > wHigh ? "合併原發性呼吸性酸中毒" : "呼吸代償適當";
          const ddTxt = cag > 12 ? (dd < 1 ? "合併非陰離子間隙酸中毒 (NAGMA)" : dd > 2 ? "合併代謝性鹼中毒" : "單純高陰離子間隙酸中毒 (HAGMA)") : "非 HAGMA";
          $("agOut").innerHTML = `
            <b>未校正 AG = <span class="dose-chip">${fmt(ag, 1)}</span> ｜ 白蛋白校正 cAG = <span class="dose-chip">${fmt(cag, 1)}</span></b><br/>
            <b>Winter's 預期 PaCO₂ = <span class="dose-chip">${fmt(wLow, 1)}–${fmt(wHigh, 1)} mmHg</span></b>（實測 ${pco2} → ${respTxt}）<br/>
            <b>Delta-Delta (ΔcAG / ΔHCO₃⁻) = <span class="dose-chip">${fmt(dd, 2)}</span></b> → ${ddTxt}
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
          <label style="font-size:12px;font-weight:700;">Na⁺ <input id="osNa" class="param-input" type="number" value="140" /></label>
          <label style="font-size:12px;font-weight:700;">Glucose <input id="osGlu" class="param-input" type="number" value="110" /></label>
          <label style="font-size:12px;font-weight:700;">BUN <input id="osBun" class="param-input" type="number" value="18" /></label>
          <label style="font-size:12px;font-weight:700;">實測 Osm <input id="osMeas" class="param-input" type="number" value="315" /></label>
        </div>
        <div id="osOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const calcOsm = 2 * (Number($("osNa").value) || 140) + (Number($("osGlu").value) || 100) / 18 + (Number($("osBun").value) || 14) / 2.8;
          const gap = (Number($("osMeas").value) || calcOsm) - calcOsm;
          const cls = gap > 20 ? "danger" : gap > 10 ? "warn" : "ok";
          $("osOut").className = `note-box ${cls}`;
          $("osOut").innerHTML = `<b>計算滲透壓 = <span class="dose-chip">${fmt(calcOsm, 1)} mOsm/kg</span> ｜ Osmolar Gap = <span class="dose-chip">${fmt(gap, 1)}</span></b><br/>${gap > 20 ? "明顯升高（>20）：高度懷疑甲醇／乙二醇中毒或 Mannitol 蓄積（Mannitol 治療時 >20 應暫停給藥以防腎毒性）！" : gap > 10 ? "輕度升高（>10）：留意乙醇、Mannitol 或早期醇類中毒。" : "正常範圍（≤10）。"}`;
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
          <label style="font-size:12px;font-weight:700;">實測 Na⁺ <input id="naVal" class="param-input" type="number" value="132" /></label>
          <label style="font-size:12px;font-weight:700;">血糖 (mg/dL) <input id="naGlu" class="param-input" type="number" value="480" /></label>
          <label style="font-size:12px;font-weight:700;">體重 (kg) <input id="naWt" class="param-input" type="number" value="70" /></label>
          <label style="font-size:12px;font-weight:700;">TBW係數 <select id="naTbw" class="param-select"><option value="0.6">成年男 (0.6)</option><option value="0.5">成年女/高齡男 (0.5)</option><option value="0.45">高齡女 (0.45)</option></select></label>
        </div>
        <div id="naOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const na = Number($("naVal").value) || 140;
          const glu = Number($("naGlu").value) || 100;
          const wt = Number($("naWt").value) || 70;
          const tbw = Number($("naTbw").value) || 0.6;
          const cKatz = na + 0.016 * Math.max(0, glu - 100);
          const cHill = na + 0.024 * Math.max(0, glu - 100);
          const fwd = cKatz > 140 ? tbw * wt * (cKatz / 140 - 1) : 0;
          $("naOut").innerHTML = `<b>Katz 校正血鈉 (+1.6/100) = <span class="dose-chip">${fmt(cKatz, 1)} mEq/L</span> ｜ Hillier (+2.4/100，血糖>400較準) = <span class="dose-chip">${fmt(cHill, 1)} mEq/L</span></b><br/><b>高血鈉自由水缺乏量 (FWD，目標 140) = <span class="dose-chip">${fmt(fwd, 2)} L</span></b>`;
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
          <label style="font-size:12px;font-weight:700;">Albumin <input id="cpAlb2" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12px;font-weight:700;">總 Ca <input id="cpCa2" class="param-input" type="number" step="0.1" value="8.0" /></label>
          <label style="font-size:12px;font-weight:700;">Phenytoin <input id="cpPht2" class="param-input" type="number" step="0.5" value="10" /></label>
          <label style="font-size:12px;font-weight:700;"><input id="cpEsrd" type="checkbox" /> CrCl &lt;10 / 透析</label>
        </div>
        <div id="cpOut2" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const alb = Math.max(0.5, Number($("cpAlb2").value) || 2.8);
          const ca = Number($("cpCa2").value) || 8.0;
          const pht = Number($("cpPht2").value) || 10;
          const factor = $("cpEsrd").checked ? 0.1 : 0.2;
          const cCa = ca + 0.8 * (4.0 - alb);
          const cPht = pht / (factor * alb + 0.1);
          $("cpOut2").innerHTML = `<b>校正血鈣 = <span class="dose-chip">${fmt(cCa, 2)} mg/dL</span></b>（正常 8.5–10.5）<br/><b>校正 Phenytoin = <span class="dose-chip">${fmt(cPht, 1)} mcg/mL</span></b>（治療窗 10–20 mcg/mL；係數 ${factor}）`;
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
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 心衰竭 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" checked /> 高血壓 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="2" /> 年齡 ≥75 (+2)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 糖尿病 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="2" /> 中風/TIA史 (+2)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" /> 血管疾病 (+1)</label>
          <label><input type="checkbox" class="ch-cb" data-pt="1" checked /> 年齡 65–74 (+1)</label>
          <label><input type="checkbox" id="chFem" /> 女性 (+1, VASc)</label>
        </div>
        <div id="chOut" class="note-box warn"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">${drugBtn("Apixaban")} ${drugBtn("Rivaroxaban")} ${drugBtn("Dabigatran")} ${drugBtn("Edoxaban")}</div>
      `,
      bind() {
        const calc = () => {
          let va = 0;
          document.querySelectorAll(".ch-cb").forEach((cb) => { if (cb.checked) va += Number(cb.dataset.pt); });
          const vasc = va + ($("chFem").checked ? 1 : 0);
          const rec = va >= 2 ? "強烈建議啟動口服抗凝劑 (DOAC 優於 Warfarin)" : va === 1 ? "應考慮啟動口服抗凝劑（評估出血風險）" : "低風險，通常無須常規抗凝";
          $("chOut").className = `note-box ${va >= 2 ? "danger" : va === 1 ? "warn" : "ok"}`;
          $("chOut").innerHTML = `<b>ESC 2024 CHA₂DS₂-VA = <span class="dose-chip">${va} 分</span> ｜ CHA₂DS₂-VASc = <span class="dose-chip">${vasc} 分</span></b><br/>${rec}`;
        };
        document.querySelectorAll(".ch-cb, #chFem").forEach((el) => el.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-hasbled",
      cat: "cv",
      title: "❤️ HAS-BLED 抗凝出血風險評分",
      kw: "has-bled bleeding anticoagulation 出血風險",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="hb-cb" /> 未控高血壓 SBP>160 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 腎功能異常 Cr≥2.3/透析 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 肝硬化/肝異常 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 中風史 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> 出血史/貧血 (+1)</label>
          <label><input type="checkbox" class="hb-cb" /> INR 不穩 (+1)</label>
          <label><input type="checkbox" class="hb-cb" checked /> 高齡 >65 (+1)</label>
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
          $("hbOut").innerHTML = `<b>HAS-BLED = <span class="dose-chip">${s} 分</span></b> → ${s >= 3 ? "高出血風險（≥3 分）：<b>不可單獨以此停用抗凝劑</b>，應積極矯正可逆因子（停 NSAID、控血壓、加 PPI）並加強追蹤！" : "低中度出血風險（<3 分），定期追蹤腎功能與 Hb。"}`;
        };
        document.querySelectorAll(".hb-cb").forEach((cb) => cb.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-wells",
      cat: "cv",
      title: "❤️ Wells Score（PE 肺栓塞臨床機率評估）",
      kw: "wells score pe pulmonary embolism dvt vte 肺栓塞",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="wp-cb" data-pt="3" /> DVT 臨床徵象 (+3)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="3" /> PE 為最可能診斷 (+3)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1.5" /> 心跳 >100 bpm (+1.5)</label>
          <label><input type="checkbox" class="wp-cb" data-pt="1.5" /> 4週內手術/制動≥3天 (+1.5)</label>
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
          $("wpOut").innerHTML = `<b>Wells PE = <span class="dose-chip">${fmt(s, 1)} 分</span></b> → ${s > 4 ? "PE Likely (>4 分)：建議直接安排 CTPA 血管攝影並評估經驗性抗凝。" : "PE Unlikely (≤4 分)：建議先測高敏感 D-dimer 排除。"}`;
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
          <label style="font-size:12px;font-weight:700;">血小板下降 <select id="t4Plt" class="param-select"><option value="0">&lt;30%或&lt;10k (0)</option><option value="1">30–50% (1)</option><option value="2">&gt;50%且≥20k (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">發病時序 <select id="t4Time" class="param-select"><option value="0">&lt;4天無暴露 (0)</option><option value="1">&gt;10天或不清 (1)</option><option value="2">5–10天或≤1天(30天內曾用) (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">血栓併發 <select id="t4Thr" class="param-select"><option value="0">無 (0)</option><option value="1">疑似/復發 (1)</option><option value="2">確定新血栓/壞死 (2)</option></select></label>
          <label style="font-size:12px;font-weight:700;">其他原因 <select id="t4Oth" class="param-select"><option value="0">明確其他原因 (0)</option><option value="1">可能有 (1)</option><option value="2">無其他原因 (2)</option></select></label>
        </div>
        <div id="t4Out" class="note-box ok"></div>
        <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">${drugBtn("Argatroban")} ${drugBtn("Bivalirudin")} ${drugBtn("Fondaparinux")}</div>
      `,
      bind() {
        const calc = () => {
          const s = ["t4Plt", "t4Time", "t4Thr", "t4Oth"].reduce((a, id) => a + Number($(id).value), 0);
          $("t4Out").className = `note-box ${s >= 6 ? "danger" : s >= 4 ? "warn" : "ok"}`;
          $("t4Out").innerHTML = `<b>4Ts = <span class="dose-chip">${s} 分</span></b> → ${s >= 6 ? "高度可能 (6–8 分)：<b>立即停用所有 Heparin/LMWH</b>，檢驗 PF4 抗體並啟動非肝素抗凝劑（Argatroban / Bivalirudin / Fondaparinux）！" : s >= 4 ? "中度可能 (4–5 分)：停用肝素、送檢 PF4 並改用非肝素抗凝。" : "低度可能 (0–3 分)：NPV >99%，通常可排除 HIT。"}`;
        };
        ["t4Plt", "t4Time", "t4Thr", "t4Oth"].forEach((id) => $(id).addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-qtc",
      cat: "cv",
      title: "❤️ QTc 校正計算機（Bazett / Fridericia / Framingham 三公式）",
      kw: "qtc bazett fridericia framingham tdp torsades 心電圖",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">QT (ms) <input id="qtMs" class="param-input" type="number" value="420" /></label>
          <label style="font-size:12px;font-weight:700;">心跳 HR (bpm) <input id="qtHr" class="param-input" type="number" value="88" /></label>
        </div>
        <div id="qtOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const qt = Number($("qtMs").value) || 400;
          const hr = Math.max(25, Number($("qtHr").value) || 60);
          const rr = 60 / hr;
          const baz = qt / Math.sqrt(rr);
          const fri = qt / Math.cbrt(rr);
          const fra = qt + 154 * (1 - rr);
          const cls = fri >= 500 ? "danger" : fri >= 470 ? "warn" : "ok";
          $("qtOut").className = `note-box ${cls}`;
          $("qtOut").innerHTML = `
            <b>Fridericia (較準，推薦) = <span class="dose-chip">${fmt(fri, 0)} ms</span></b> ｜ <b>Bazett = <span class="dose-chip">${fmt(baz, 0)} ms</span></b> ｜ <b>Framingham = <span class="dose-chip">${fmt(fra, 0)} ms</span></b><br/>
            ${fri >= 500 ? "🚨 QTc ≥500 ms：高度 TdP 風險！立即檢視並停用 QTc 延長藥，補鉀 K⁺ ≥4.0、補鎂 Mg²⁺ ≥2.0。" : "正常／臨界值（男 <450 ms、女 <460 ms；心跳過快或過慢時優先採 Fridericia）。"}
          `;
        };
        ["qtMs", "qtHr"].forEach((id) => $(id).addEventListener("input", calc));
        calc();
      },
    },

    // ==================== 4. ID, CRITICAL CARE & BURN (4) ====================
    {
      id: "calc-vanc",
      cat: "id",
      title: "💉 Vancomycin 負荷與維持劑量估算（連動上方體重與 CrCl）",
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
      title: "🦠 CURB-65 社區肺炎 & qSOFA 敗血症快速分層",
      kw: "curb-65 cap pneumonia qsofa sepsis 肺炎 敗血症",
      html: `
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;">
          <label><input type="checkbox" class="cb65" /> 意識混亂 Confusion (+1)</label>
          <label><input type="checkbox" class="cb65" /> BUN &gt;19 mg/dL (+1)</label>
          <label><input type="checkbox" class="cb65" /> 呼吸 RR ≥30 (+1)</label>
          <label><input type="checkbox" class="cb65" /> SBP &lt;90 或 DBP ≤60 (+1)</label>
          <label><input type="checkbox" class="cb65" checked /> 年齡 ≥65 (+1)</label>
        </div>
        <div id="cb65Out" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          let s = 0;
          document.querySelectorAll(".cb65").forEach((c) => { if (c.checked) s++; });
          $("cb65Out").className = `note-box ${s >= 3 ? "danger" : s === 2 ? "warn" : "ok"}`;
          $("cb65Out").innerHTML = `<b>CURB-65 = <span class="dose-chip">${s} 分</span></b> → ${s >= 3 ? "重度 CAP（3–5 分）：建議住院並評估 ICU 收治，啟動 β-lactam + Macrolide 或呼吸系 FQ。" : s === 2 ? "中度 CAP（2 分）：建議短期住院或嚴密門診追蹤。" : "輕度 CAP（0–1 分）：可考慮門診口服治療。"}`;
        };
        document.querySelectorAll(".cb65").forEach((c) => c.addEventListener("change", calc));
        calc();
      },
    },
    {
      id: "calc-parkland",
      cat: "id",
      title: "🔥 Parkland 燒燙傷輸液復甦計算機（4 mL/kg/%TBSA）",
      kw: "parkland burn fluid lr 燒燙傷 輸液",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;font-weight:700;">體重 (kg) <input id="pkWt" class="param-input" type="number" value="70" /></label>
          <label style="font-size:12px;font-weight:700;">燒傷面積 %TBSA <input id="pkTbsa" class="param-input" type="number" value="30" /></label>
        </div>
        <div id="pkOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const wt = Number($("pkWt").value) || 70;
          const tbsa = Math.min(100, Math.max(0, Number($("pkTbsa").value) || 20));
          const tot = 4 * wt * tbsa;
          const first8 = tot / 2;
          const next16 = tot / 2;
          $("pkOut").innerHTML = `<b>24 小時 LR 總量 = <span class="dose-chip">${fmt(tot, 0)} mL</span></b><br/>前 8 小時（自燒傷起算）：<span class="dose-chip">${fmt(first8, 0)} mL</span>（<span class="dose-chip">${fmt(first8 / 8, 0)} mL/hr</span>）<br/>後 16 小時：<span class="dose-chip">${fmt(next16, 0)} mL</span>（<span class="dose-chip">${fmt(next16 / 16, 0)} mL/hr</span>）；目標尿量 0.5–1 mL/kg/hr。`;
        };
        ["pkWt", "pkTbsa"].forEach((id) => $(id).addEventListener("input", calc));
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
          let tot = 0;
          document.querySelectorAll(".nar-sel").forEach((sel) => {
            if (sel.value === "y") tot += Number(sel.dataset.y);
            else if (sel.value === "n") tot += Number(sel.dataset.n);
          });
          const lbl = tot >= 9 ? "極可能／確定相關 (Definite, ≥9)" : tot >= 5 ? "很可能相關 (Probable, 5–8)" : tot >= 1 ? "可能相關 (Possible, 1–4)" : "存疑／不太相關 (Doubtful, ≤0)";
          $("narOut").className = `note-box ${tot >= 9 ? "danger" : tot >= 5 ? "warn" : "info"}`;
          $("narOut").innerHTML = `<b>Naranjo 總分 = <span class="dose-chip">${tot} 分</span> → ${lbl}</b>`;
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
            <option value="20">Hydrocortisone (等效20)</option>
            <option value="5" selected>Prednisone / Prednisolone (等效5)</option>
            <option value="4">Methylprednisolone (等效4)</option>
            <option value="0.75">Dexamethasone (等效0.75)</option>
          </select>
          <input id="stDose" class="param-input" type="number" value="40" /> <span style="font-size:12.5px;font-weight:700;">mg</span>
        </div>
        <div id="stOut" class="note-box info"></div>
      `,
      bind() {
        const calc = () => {
          const base = Number($("stFrom").value) || 5;
          const mg = Number($("stDose").value) || 0;
          const ratio = mg / base;
          $("stOut").innerHTML = `
            <b>等效換算結果：</b><br/>
            • Hydrocortisone：<span class="dose-chip">${fmt(ratio * 20, 1)} mg</span>（強礦物皮質素）<br/>
            • Prednisone / Prednisolone：<span class="dose-chip">${fmt(ratio * 5, 1)} mg</span><br/>
            • Methylprednisolone：<span class="dose-chip">${fmt(ratio * 4, 1)} mg</span><br/>
            • Dexamethasone：<span class="dose-chip">${fmt(ratio * 0.75, 2)} mg</span>（無鹽皮質素、長效 36–72h）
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
      title: "💊 Opioid 嗎啡等效劑量 (MME) ＋ 靜脈幫浦輸注換算 (mcg/kg/min ↔ mL/hr)",
      kw: "opioid mme morphine fentanyl hydromorphone infusion pump drip rate 嗎啡 幫浦",
      html: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center;">
          <strong style="font-size:12px;">Opioid MME：</strong>
          <select id="opDrug" class="param-select">
            <option value="1">Morphine PO (×1)</option>
            <option value="3">Morphine IV (×3)</option>
            <option value="1.5">Oxycodone PO (×1.5)</option>
            <option value="4">Hydromorphone PO (×4)</option>
            <option value="20">Hydromorphone IV (×20)</option>
            <option value="2.4">Fentanyl 貼片 mcg/hr (×2.4)</option>
            <option value="0.1">Tramadol PO (×0.1)</option>
          </select>
          <input id="opVal" class="param-input" type="number" value="30" /> <span style="font-size:12px;">mg/day (貼片為mcg/hr)</span>
        </div>
        <div id="opOut" class="note-box info" style="margin-bottom:10px;"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center;">
          <strong style="font-size:12px;">幫浦換算：</strong>
          <label style="font-size:12px;">體重 <input id="infWt" class="param-input" type="number" value="70" /></label>
          <label style="font-size:12px;">濃度(mg/mL) <input id="infConc" class="param-input" type="number" step="0.01" value="0.08" /></label>
          <label style="font-size:12px;">速率(mcg/kg/min) <input id="infDose" class="param-input" type="number" step="0.01" value="0.1" /></label>
        </div>
        <div id="infOut" class="note-box ok"></div>
      `,
      bind() {
        const calc = () => {
          const mme = (Number($("opVal").value) || 0) * (Number($("opDrug").value) || 1);
          $("opOut").className = `note-box ${mme >= 90 ? "danger" : mme >= 50 ? "warn" : "info"}`;
          $("opOut").innerHTML = `<b>每日口服嗎啡等效劑量 = <span class="dose-chip">${fmt(mme, 1)} MME/day</span></b>（跨藥轉換建議先減量 25–50% 防不完全交叉耐受；≥50 MME 留意呼吸抑制與 Naloxone 備藥）。`;

          const wt = Number($("infWt").value) || 70;
          const conc = Math.max(0.001, Number($("infConc").value) || 0.08);
          const mcgKgMin = Number($("infDose").value) || 0.1;
          const mlHr = (mcgKgMin * wt * 60) / (conc * 1000);
          $("infOut").innerHTML = `<b>靜脈幫浦流速 = <span class="dose-chip">${fmt(mlHr, 2)} mL/hr</span></b>（例：Norepinephrine 4 mg/50 mL = 0.08 mg/mL）`;
        };
        ["opDrug", "opVal", "infWt", "infConc", "infDose"].forEach((id) => $(id).addEventListener("input", calc));
        $("opDrug").addEventListener("change", calc);
        calc();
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
            <tr><td class="row-lbl">BMI / BSA (Mosteller)</td><td><b>BMI ${fmt(m.bmi, 1)}</b> ｜ <b>BSA ${fmt(m.bsa, 2)} m²</b></td></tr>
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
    const loadLo = Math.round((m.w * 20) / 250) * 250;
    const loadHi = Math.min(3000, Math.round((m.w * 25) / 250) * 250);
    const maint = Math.min(2000, Math.round((m.w * 15) / 250) * 250);
    const freq = m.dialysis !== "none" ? "依透析後血中濃度補藥" : m.crcl >= 60 ? "Q8–12H" : m.crcl >= 30 ? "Q24H" : "單劑負荷後依 24h 血中濃度導引";
    box.innerHTML = `
      <div class="note-box info" style="margin-top:0;">
        <b>目前體重 ${m.w} kg / CrCl ${fmt(m.crcl, 0)} mL/min：</b><br/>
        • 負荷劑量 (20–25 mg/kg ABW)：<span class="dose-chip">${loadLo}–${loadHi} mg IV × 1</span>（單次上限 3,000 mg）<br/>
        • 維持劑量 (15 mg/kg ABW)：<span class="dose-chip">${maint} mg IV ${freq}</span>（目標 AUC/MIC 400–600）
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
    const interval = m.crcl >= 60 ? "Q24H" : m.crcl >= 40 ? "Q36H" : m.crcl >= 20 ? "Q48H" : "不建議延長間隔法，改傳統劑量＋TDM";
    box.innerHTML = `
      <div class="note-box info" style="margin-top:0;">
        <b>計量體重：${fmt(useWt, 1)} kg (${lbl}) / CrCl ${fmt(m.crcl, 0)} mL/min：</b><br/>
        • Gentamicin / Tobramycin (5–7 mg/kg)：<span class="dose-chip">${fmt(useWt * 5, 0)}–${fmt(useWt * 7, 0)} mg IV ${interval}</span><br/>
        • Amikacin (15–20 mg/kg)：<span class="dose-chip">${fmt(useWt * 15, 0)}–${fmt(useWt * 20, 0)} mg IV ${interval}</span>
      </div>
    `;
  }

  function renderMdCalcGrid() {
    const grid = $("adultCalcGrid");
    if (!grid) return;
    const q = calcQuery.trim().toLowerCase();
    const list = CALCULATORS.filter((c) => {
      if (activeCat !== "all" && c.cat !== activeCat) return false;
      if (q && !(c.title + " " + c.kw).toLowerCase().includes(q)) return false;
      return true;
    });
    if ($("mdcalcCountLabel")) $("mdcalcCountLabel").textContent = `顯示 ${list.length} / ${CALCULATORS.length} 項臨床計算機`;

    grid.innerHTML = list
      .map(
        (c) => `
      <div class="card" id="${c.id}">
        <h3 style="margin:0 0 10px;font-size:14.5px;color:var(--primary-dark);">${c.title}</h3>
        ${c.html}
      </div>
    `
      )
      .join("");

    list.forEach((c) => c.bind && c.bind());

    grid.querySelectorAll("[data-calc-jumpdrug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const api = window.ADULT_FORMULARY_API;
        if (!api) return;
        const name = btn.dataset.calcJumpdrug.toLowerCase();
        const hit = api.getIndex().find((d) => d.name.toLowerCase() === name) || api.getIndex().find((d) => d.name.toLowerCase().includes(name));
        if (hit) api.openDrugModal(hit.id, hit.shard || hit.atc1);
      });
    });
  }

  // In-Place Floating Calculator Popup (moves live DOM card in & restores on close -> zero tab jump, preserves all state!)
  let popupActiveCard = null;
  let popupPlaceholder = null;

  function closeCalcPopup() {
    const modal = $("calcPopupModal");
    if (modal) modal.classList.remove("open");
    if (popupActiveCard && popupPlaceholder && popupPlaceholder.parentNode) {
      popupPlaceholder.parentNode.replaceChild(popupActiveCard, popupPlaceholder);
    }
    popupActiveCard = null;
    popupPlaceholder = null;
  }

  function openCalcPopup(calcId) {
    // Ensure all calculators are rendered so the card exists
    if (!document.getElementById(calcId)) {
      activeCat = "all";
      calcQuery = "";
      if ($("mdcalcSearch")) $("mdcalcSearch").value = "";
      renderMdCalcGrid();
    }
    const card = document.getElementById(calcId);
    const modal = $("calcPopupModal");
    const body = $("calcPopupBody");
    if (!card || !modal || !body) return;

    closeCalcPopup();
    const def = CALCULATORS.find((c) => c.id === calcId);
    if ($("calcPopupTitle")) $("calcPopupTitle").textContent = def ? def.title : "臨床計算機";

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
        renderMdCalcGrid();
      });
    });
    $("mdcalcSearch")?.addEventListener("input", (e) => {
      calcQuery = e.target.value;
      renderMdCalcGrid();
    });
    $("btnCalcPopupClose")?.addEventListener("click", closeCalcPopup);
    $("calcPopupModal")?.addEventListener("click", (e) => {
      if (e.target === $("calcPopupModal")) closeCalcPopup();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("calcPopupModal")?.classList.contains("open")) closeCalcPopup();
    });
    renderMdCalcGrid();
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
