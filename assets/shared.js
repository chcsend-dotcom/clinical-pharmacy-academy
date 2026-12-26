/* Clinical Pharmacy Academy v2 — Sandbox-Safe 6-Stage Engine + Multi-Case + 60-80Q Smart Quiz Bank */
(function () {
  function safeGet(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function safeSet(k, v) {
    try { window.localStorage.setItem(k, v); } catch (e) {}
  }

  const savedTheme = safeGet('cpa2_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

  window.toggleTheme = function () {
    const cur = document.documentElement.getAttribute('data-theme');
    let prefersDark = false;
    try { prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
    const isDark = cur === 'dark' || (!cur && prefersDark);
    const next = isDark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    safeSet('cpa2_theme', next);
  };

  // P1-09: Safe Markdown **bold** -> <strong> and uniform A–D option prefixing (preserving species like A. baumannii)
  function renderSafeBold(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  }

  function formatOptionWithLetter(opt, oi) {
    const raw = String(opt || '').trim();
    const letter = String.fromCharCode(65 + oi);
    // Strip only confirmed existing option letter prefix (A./B)/C、 etc.), NEVER strip binomial species like "A. baumannii" or "C. difficile"
    const cleaned = raw.replace(/^[A-Da-d][\.\)）、](?!\s*[a-z]{2,}\b)\s*/, '').trim();
    return `${letter}. ${renderSafeBold(cleaned)}`;
  }

  window.initAcademyModuleV2 = function (cfg) {
    const modId = cfg.id;
    // Record module view/click safely
    try {
      const cRaw = safeGet('cpa2_clicks');
      const clicks = cRaw ? JSON.parse(cRaw) : {};
      clicks[modId] = (clicks[modId] || 0) + 1;
      safeSet('cpa2_clicks', JSON.stringify(clicks));
    } catch (e) {}
    const storageKey = 'cpa2_mod_' + modId;
    let saved = { visitedStages: [1], completedStages: [], sopDone: false, sopChecks: [], quizAns: {}, caseAns: {} };
    try {
      const raw = safeGet(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        saved = Object.assign(saved, parsed);
        // Do NOT promote legacy browse-only `stages` array into `completedStages`!
        if (!Array.isArray(parsed.visitedStages) && Array.isArray(parsed.stages)) {
          saved.visitedStages = parsed.stages;
        }
        if (!Array.isArray(parsed.completedStages)) {
          saved.completedStages = [];
        }
      }
    } catch (e) {}

    const visitedStages = new Set(saved.visitedStages || [1]);
    const completedStages = new Set(saved.completedStages || []);
    function updateProgressBar() {
      const pct = Math.round((completedStages.size / 6) * 100);
      const bar = document.getElementById('progress-bar');
      const lbl = document.getElementById('progress-label');
      if (bar) bar.style.width = pct + '%';
      if (lbl) lbl.textContent = completedStages.size + ' / 6';
    }
    function persist() {
      saved.visitedStages = Array.from(visitedStages);
      saved.completedStages = Array.from(completedStages);
      saved.stages = saved.completedStages; // keep backward-compatible key synced strictly to completedStages
      safeSet(storageKey, JSON.stringify(saved));
      updateProgressBar();
      try {
        window.parent.postMessage({
          type: 'cpa2_progress',
          id: modId,
          stages: saved.completedStages,
          visitedStages: saved.visitedStages,
          sopDone: !!saved.sopDone,
          answered: Object.keys(saved.quizAns || {}).length
        }, '*');
      } catch (e) {}
    }

    // ==================== 6-STAGE NAVIGATION ====================
    // V2-D: goStage ONLY records visitedStages; NEVER auto-completes stages on mere browsing!
    window.goStage = function (n) {
      visitedStages.add(n);
      persist();
      for (let i = 1; i <= 6; i++) {
        const panel = document.getElementById('stage-' + i);
        if (panel) panel.classList.toggle('hidden', i !== n);
        const btn = document.getElementById('btn-s' + i);
        if (btn) {
          btn.classList.toggle('active', i === n);
          btn.classList.toggle('done', completedStages.has(i) && i !== n);
          if (i !== n) btn.classList.add('bg-[var(--content)]');
          else btn.classList.remove('bg-[var(--content)]');
        }
      }
      updateProgressBar();
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    };

    window.completeAndNext = function (n) {
      completedStages.add(n);
      visitedStages.add(n);
      persist();
      window.goStage(Math.min(6, n + 1));
    };

    // ==================== STAGE 4: SOP CHECKLIST (Per-item persisted + recomputed on EVERY change!) ====================
    const chks = document.querySelectorAll('.sop-chk');
    if (chks.length) {
      const updateSopState = (shouldPersist) => {
        const states = Array.from(chks).map(c => !!c.checked);
        const done = states.filter(Boolean).length;
        const allDone = done === chks.length && chks.length > 0;
        const el = document.getElementById('sop-status');
        if (el) {
          el.textContent = allDone
            ? `✅ 已完成全部 ${chks.length} 項臨床藥師查房安全檢核！`
            : `已檢核：${done} / ${chks.length} 項（勾選全部完成查房訓練）`;
          el.style.color = allDone ? 'var(--success)' : 'var(--muted-foreground)';
        }
        saved.sopChecks = states;
        saved.sopDone = allDone;
        if (allDone) completedStages.add(4);
        else completedStages.delete(4);
        if (shouldPersist) persist();
        else updateProgressBar();
      };
      // Restore saved per-checkbox states on load
      if (Array.isArray(saved.sopChecks) && saved.sopChecks.length === chks.length) {
        chks.forEach((chk, idx) => { chk.checked = !!saved.sopChecks[idx]; });
      }
      updateSopState(false);
      chks.forEach(chk => {
        chk.addEventListener('change', () => updateSopState(true));
      });
    }

    // ==================== STAGE 5: MULTI-PATIENT PROGRESSIVE CASES (5-6 CASES, 20-24 STEPS) ====================
    const cases = cfg.cases || [];
    let activeCaseIdx = 0;
    const caseAns = saved.caseAns || {};

    window.selectCase = function (ci) {
      activeCaseIdx = ci;
      renderCases();
    };

    window.pickCaseStep = function (ci, si, oi) {
      caseAns[`${ci}_${si}`] = oi;
      saved.caseAns = caseAns;
      persist();
      renderCases();
    };

    window.resetActiveCase = function () {
      const c = cases[activeCaseIdx];
      if (!c) return;
      c.steps.forEach((_, si) => { delete caseAns[`${activeCaseIdx}_${si}`]; });
      saved.caseAns = caseAns;
      persist();
      renderCases();
    };

    function renderCases() {
      const tabsEl = document.getElementById('case-tabs');
      const box = document.getElementById('case-container');
      if (!box || !cases.length) return;

      if (tabsEl) {
        tabsEl.innerHTML = cases.map((c, ci) => {
          const doneSteps = c.steps.filter((_, si) => caseAns[`${ci}_${si}`] !== undefined).length;
          const allDone = doneSteps === c.steps.length;
          return `<button type="button" onclick="selectCase(${ci})" class="case-tab-btn ${ci === activeCaseIdx ? 'active' : 'bg-[var(--content)]'} px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium cursor-pointer">${allDone ? '✔ ' : ''}${c.label} (${doneSteps}/${c.steps.length})</button>`;
        }).join('');
      }

      const c = cases[activeCaseIdx];
      let unlocked = 1;
      for (let si = 0; si < c.steps.length; si++) {
        if (caseAns[`${activeCaseIdx}_${si}`] !== undefined) unlocked = Math.min(c.steps.length, si + 2);
      }

      const totalSteps = cases.reduce((s, x) => s + x.steps.length, 0);
      const answeredSteps = Object.keys(caseAns).length;
      const statsEl = document.getElementById('case-stats');
      if (statsEl) statsEl.textContent = `病例總進度：${answeredSteps} / ${totalSteps} 關`;

      box.innerHTML = `
        <div class="p-3.5 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/30 text-xs sm:text-sm space-y-1">
          <div class="font-bold text-[var(--primary)]">🏥 ${renderSafeBold(c.label)}：${renderSafeBold(c.summary)}</div>
          <div class="text-[var(--muted-foreground)]">共 ${c.steps.length} 關漸進演練，作答後立即解鎖下一關並顯示主治藥師詳解。</div>
        </div>
        ${c.steps.slice(0, unlocked).map((st, si) => {
          const picked = caseAns[`${activeCaseIdx}_${si}`];
          const isCorrect = picked === st.ans;
          return `
            <div class="p-4 rounded-xl bg-[var(--content)] border border-[var(--border)] space-y-3">
              <div class="font-bold text-sm text-[var(--primary)]">${renderSafeBold(st.title)}</div>
              <p class="text-xs sm:text-sm text-[var(--foreground)] leading-relaxed">${renderSafeBold(st.vignette)}</p>
              <div class="space-y-2 text-xs">
                ${st.opts.map((o, oi) => {
                  let cls = 'bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)]';
                  if (picked !== undefined) {
                    if (oi === st.ans) cls = 'bg-[var(--success)]/15 border-[var(--success)] font-bold';
                    else if (oi === picked) cls = 'bg-[var(--error)]/15 border-[var(--error)]';
                  }
                  return `<button type="button" onclick="pickCaseStep(${activeCaseIdx},${si},${oi})" class="w-full text-left p-2.5 rounded-lg border ${cls} cursor-pointer">${formatOptionWithLetter(o, oi)}</button>`;
                }).join('')}
              </div>
              ${picked !== undefined ? `<div onclick="openCaseStepExplainer(${activeCaseIdx},${si})" class="cpa-explainable p-3 rounded-lg bg-[var(--card)] border border-[var(--border)] text-xs leading-relaxed"><div>${isCorrect ? '✅ <strong>判斷正確！</strong> ' : '❌ <strong>差一點！主治藥師解析：</strong> '}${renderSafeBold(st.feedback)}</div><div class="cpa-explain-chip">🔍 點擊放大・超白話逐項詳解（滑鼠移出自動還原）</div></div>` : ''}
            </div>
          `;
        }).join('')}
      `;
    }
    renderCases();

    // ==================== STAGE 6: SMART 60-80Q QUIZ BANK (FILTER + PAGINATION + RANDOM 10 + WRONG BOOK) ====================
    const quizzes = cfg.quizzes || [];
    const quizAns = saved.quizAns || {};
    let qMode = 'all'; // 'all' | 'l1' | 'l2' | 'wrong' | 'random10'
    let qPage = 1;
    const perPage = 10;
    let randomIndices = [];

    window.setQuizMode = function (mode) {
      qMode = mode;
      qPage = 1;
      if (mode === 'random10') {
        const pool = quizzes.map((_, i) => i);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        randomIndices = pool.slice(0, Math.min(10, pool.length));
      }
      renderQuizzes();
    };

    window.setQuizPage = function (p) {
      qPage = p;
      renderQuizzes();
      const box = document.getElementById('quiz-controls');
      if (box) try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    };

    window.pickQuiz = function (realIdx, oi) {
      quizAns[realIdx] = oi;
      saved.quizAns = quizAns;
      persist();
      renderQuizzes();
    };

    window.resetQuizzes = function () {
      Object.keys(quizAns).forEach(k => delete quizAns[k]);
      saved.quizAns = {};
      persist();
      renderQuizzes();
    };

    function renderQuizzes() {
      const box = document.getElementById('quiz-container');
      const ctrl = document.getElementById('quiz-controls');
      const pager = document.getElementById('quiz-pager');
      if (!box || !quizzes.length) return;

      let answered = 0, correct = 0, wrongCount = 0;
      quizzes.forEach((q, i) => {
        if (quizAns[i] !== undefined) {
          answered++;
          if (quizAns[i] === q.ans) correct++;
          else wrongCount++;
        }
      });

      const accPct = answered > 0 ? Math.round((correct / answered) * 100) : 0;
      const scoreEl = document.getElementById('quiz-score');
      if (scoreEl) scoreEl.textContent = `已作答 ${answered}/${quizzes.length}｜答對 ${correct} (${accPct}%)｜錯題 ${wrongCount}`;

      if (ctrl) {
        ctrl.innerHTML = `
          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            <button type="button" onclick="setQuizMode('all')" class="qfilter-btn ${qMode === 'all' ? 'active' : 'bg-[var(--content)]'} px-2.5 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer">全部 (${quizzes.length}題)</button>
            <button type="button" onclick="setQuizMode('l1')" class="qfilter-btn ${qMode === 'l1' ? 'active' : 'bg-[var(--content)]'} px-2.5 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer">Level 1 基礎</button>
            <button type="button" onclick="setQuizMode('l2')" class="qfilter-btn ${qMode === 'l2' ? 'active' : 'bg-[var(--content)]'} px-2.5 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer">Level 2 專科</button>
            <button type="button" onclick="setQuizMode('wrong')" class="qfilter-btn ${qMode === 'wrong' ? 'active' : 'bg-[var(--content)]'} px-2.5 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer">🔴 錯題本 (${wrongCount})</button>
            <button type="button" onclick="setQuizMode('random10')" class="qfilter-btn ${qMode === 'random10' ? 'active' : 'bg-[var(--content)]'} px-2.5 py-1.5 rounded-lg border border-[var(--border)] cursor-pointer">🎲 隨機抽 10 題</button>
            <button type="button" onclick="resetQuizzes()" class="ml-auto px-2.5 py-1.5 rounded-lg bg-[var(--content)] border border-[var(--border)] cursor-pointer hover:border-[var(--error)]">重置紀錄</button>
          </div>
        `;
      }

      let indices = quizzes.map((_, i) => i);
      if (qMode === 'l1') indices = indices.filter(i => quizzes[i].lvl && quizzes[i].lvl.includes('Level 1'));
      else if (qMode === 'l2') indices = indices.filter(i => quizzes[i].lvl && quizzes[i].lvl.includes('Level 2'));
      else if (qMode === 'wrong') indices = indices.filter(i => quizAns[i] !== undefined && quizAns[i] !== quizzes[i].ans);
      else if (qMode === 'random10') indices = randomIndices;

      const totalPages = Math.max(1, Math.ceil(indices.length / perPage));
      if (qPage > totalPages) qPage = totalPages;
      const slice = indices.slice((qPage - 1) * perPage, qPage * perPage);

      if (!slice.length) {
        box.innerHTML = `<div class="p-6 text-center rounded-xl bg-[var(--content)] border border-[var(--border)] text-xs text-[var(--muted-foreground)]">${qMode === 'wrong' ? '🎉 太棒了！目前沒有錯題！' : '無符合篩選條件的題目。'}</div>`;
        if (pager) pager.innerHTML = '';
        return;
      }

      box.innerHTML = slice.map(i => {
        const q = quizzes[i];
        const picked = quizAns[i];
        const isL1 = q.lvl && q.lvl.includes('Level 1');
        return `
          <div class="p-4 rounded-xl bg-[var(--content)] border border-[var(--border)] space-y-2.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2 py-0.5 rounded font-mono font-bold ${isL1 ? 'bg-[var(--primary)]/15 text-[var(--primary)]' : 'bg-[var(--error)]/15 text-[var(--error)]'}">${q.lvl}</span>
              <span class="font-mono text-[var(--muted-foreground)]">#${i + 1}</span>
            </div>
            <div class="font-bold text-sm text-[var(--foreground)]">${renderSafeBold(q.q)}</div>
            <div class="space-y-1.5">
              ${q.opts.map((o, oi) => {
                let cls = 'bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)]';
                if (picked !== undefined) {
                  if (oi === q.ans) cls = 'bg-[var(--success)]/15 border-[var(--success)] font-bold';
                  else if (oi === picked) cls = 'bg-[var(--error)]/15 border-[var(--error)]';
                }
                return `<button type="button" onclick="pickQuiz(${i},${oi})" class="w-full text-left p-2.5 rounded-lg border ${cls} cursor-pointer">${formatOptionWithLetter(o, oi)}</button>`;
              }).join('')}
            </div>
            ${picked !== undefined ? `<div onclick="openQuizExplainer(${i})" class="cpa-explainable p-2.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] leading-relaxed"><div><strong class="${picked === q.ans ? 'text-[var(--success)]' : 'text-[var(--error)]'}">${picked === q.ans ? '✔ 答對了！' : '✖ 再想一下：'}</strong> ${renderSafeBold(q.exp)}</div><div class="cpa-explain-chip">🔍 點擊放大・超白話逐選項詳解（滑鼠移出自動還原）</div></div>` : ''}
          </div>
        `;
      }).join('');

      if (pager) {
        if (totalPages <= 1) { pager.innerHTML = ''; return; }
        let btns = '';
        if (qPage > 1) btns += `<button type="button" onclick="setQuizPage(${qPage - 1})" class="px-2.5 py-1 rounded border text-xs cursor-pointer bg-[var(--content)] border-[var(--border)] hover:border-[var(--primary)]">← 上一頁</button>`;
        for (let p = 1; p <= totalPages; p++) {
          btns += `<button type="button" onclick="setQuizPage(${p})" class="px-2.5 py-1 rounded border text-xs font-mono cursor-pointer ${p === qPage ? 'bg-[var(--primary)] text-white border-[var(--primary)] font-bold' : 'bg-[var(--content)] border-[var(--border)]'}">${p}</button>`;
        }
        if (qPage < totalPages) btns += `<button type="button" onclick="setQuizPage(${qPage + 1})" class="px-2.5 py-1 rounded border text-xs cursor-pointer bg-[var(--content)] border-[var(--border)] hover:border-[var(--primary)]">下一頁 →</button>`;
        pager.innerHTML = `<div class="flex flex-wrap items-center justify-center gap-1.5 pt-2"><span class="text-xs text-[var(--muted-foreground)] mr-1">頁數 (${qPage}/${totalPages})：</span>${btns}</div>`;
      }
    }
    renderQuizzes();

    // ==================== CLICK-TO-FLOAT PLAIN-LANGUAGE EXPLAINER ENGINE ====================
    let leaveTimer = null;
    let backdropEl = document.getElementById('cpa-float-backdrop');
    if (!backdropEl) {
      backdropEl = document.createElement('div');
      backdropEl.id = 'cpa-float-backdrop';
      backdropEl.className = 'hidden';
      backdropEl.innerHTML = `
        <div id="cpa-float-card" role="dialog" aria-modal="true">
          <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-[var(--border)]">
            <div class="space-y-1">
              <div id="cpa-f-badge" class="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--primary)]/15 text-[var(--primary)] text-xs font-mono font-bold"></div>
              <div id="cpa-f-title" class="cpa-f-title"></div>
              <div class="text-xs text-[var(--muted-foreground)]">💡 滑鼠移出此浮動視窗即自動變回原本樣式（亦可按 Esc 或點擊空白處關閉）</div>
            </div>
            <button type="button" onclick="closeFloatingExplainer()" class="shrink-0 px-3 py-1.5 rounded-lg bg-[var(--content)] border border-[var(--border)] text-sm font-bold cursor-pointer hover:border-[var(--error)]">✕ 關閉</button>
          </div>
          <div id="cpa-f-orig-wrap" class="mb-4">
            <div class="text-xs font-bold text-[var(--muted-foreground)] mb-1.5">📌 原本精簡版內容（老手速讀版）</div>
            <div id="cpa-f-orig" class="cpa-f-orig"></div>
          </div>
          <div>
            <div class="text-sm font-bold text-[var(--primary)] mb-2">📖 超詳細白話逐句解說（新手也能徹底看懂）</div>
            <div id="cpa-f-body" class="cpa-f-body"></div>
          </div>
        </div>
      `;
      document.body.appendChild(backdropEl);

      const cardEl = document.getElementById('cpa-float-card');
      // Close immediately on backdrop click
      backdropEl.addEventListener('click', (e) => {
        if (e.target === backdropEl) window.closeFloatingExplainer();
      });
      // Auto-close when mouse leaves the floating card (with 260ms grace to prevent edge flicker)
      cardEl.addEventListener('mouseenter', () => {
        if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      });
      cardEl.addEventListener('mouseleave', () => {
        if (leaveTimer) clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => { window.closeFloatingExplainer(); }, 260);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !backdropEl.classList.contains('hidden')) {
          window.closeFloatingExplainer();
        }
      });
    }

    window.openFloatingExplainer = function (data) {
      if (!data) return;
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      const bEl = document.getElementById('cpa-f-badge');
      const tEl = document.getElementById('cpa-f-title');
      const oWrap = document.getElementById('cpa-f-orig-wrap');
      const oEl = document.getElementById('cpa-f-orig');
      const bodyEl = document.getElementById('cpa-f-body');
      const cardEl = document.getElementById('cpa-float-card');

      if (bEl) bEl.textContent = data.badge || '白話深度詳解';
      if (tEl) tEl.textContent = data.title || '詳細白話解說';
      if (data.originalHtml) {
        if (oWrap) oWrap.classList.remove('hidden');
        if (oEl) oEl.innerHTML = data.originalHtml;
      } else {
        if (oWrap) oWrap.classList.add('hidden');
      }
      if (bodyEl) bodyEl.innerHTML = data.plainHtml || '';
      backdropEl.classList.remove('hidden');
      if (cardEl) cardEl.scrollTop = 0;
    };

    window.closeFloatingExplainer = function () {
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (backdropEl) backdropEl.classList.add('hidden');
    };

    // Bind [data-explain] blocks if cfg.explainers is provided
    const explainers = cfg.explainers || {};
    document.querySelectorAll('[data-explain]').forEach(el => {
      const key = el.getAttribute('data-explain');
      const item = explainers[key];
      if (!item) return;
      el.classList.add('cpa-explainable');
      if (!el.querySelector('.cpa-explain-chip')) {
        const chip = document.createElement('div');
        chip.className = 'cpa-explain-chip';
        chip.textContent = '🔍 點擊放大・超白話逐句詳解';
        el.appendChild(chip);
      }
      el.addEventListener('click', (e) => {
        // Don't hijack form inputs, buttons, links, or nested explainable children
        if (e.target.closest('input, select, textarea, button, a')) return;
        const innerExplain = e.target.closest('[data-explain]');
        if (innerExplain && innerExplain !== el) return;
        e.stopPropagation();
        window.openFloatingExplainer({
          badge: item.badge || '白話逐句拆解',
          title: item.title,
          originalHtml: item.originalHtml || '',
          plainHtml: item.plainHtml
        });
      });
    });

    // Stage 5 Case Step deep explainer
    const deepCases = cfg.deepCases || null;
    const deepQuizzes = cfg.deepQuizzes || null;
    window.openCaseStepExplainer = function (ci, si) {
      const c = cases[ci];
      if (!c || !c.steps[si]) return;
      const st = c.steps[si];
      const correctOpt = formatOptionWithLetter(st.opts[st.ans] || '', st.ans);
      const plain = renderSafeBold(st.deepFeedback || (deepCases && deepCases[ci] && deepCases[ci][si]) || `<p>${st.feedback}</p>`);
      window.openFloatingExplainer({
        badge: `Stage 5 漸進病例｜${c.label}`,
        title: st.title,
        originalHtml: `<div><strong>情境題幹：</strong>${renderSafeBold(st.vignette)}</div><div class="mt-2"><strong>✅ 正確答案：</strong>${correctOpt}</div>`,
        plainHtml: plain
      });
    };

    // Stage 6 Quiz deep explainer
    window.openQuizExplainer = function (i) {
      const q = quizzes[i];
      if (!q) return;
      const correctOpt = formatOptionWithLetter(q.opts[q.ans] || '', q.ans);
      const plain = renderSafeBold(q.deepExp || (deepQuizzes && deepQuizzes[i]) || `<p>${q.exp}</p>`);
      window.openFloatingExplainer({
        badge: `Stage 6 專科題庫 #${i + 1}｜${q.lvl}`,
        title: q.q,
        originalHtml: `<div><strong>✅ 正確答案：</strong>${correctOpt}</div><div class="mt-2"><strong>精簡解析：</strong>${renderSafeBold(q.exp)}</div>`,
        plainHtml: plain
      });
    };

    window.goStage(1);
  };
})();
