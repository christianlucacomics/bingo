(() => {
  'use strict';

  const TOTAL_NUMBERS = 90;
  const STORAGE_KEY = 'bingo90_state_v1';
  const THEME_KEY = 'bingo90_theme_v1';
  const SOUND_KEY = 'bingo90_sound_v1';
  const VOICE_KEY = 'bingo90_voice_v1';

  // DOM References
  const el = {
    board: document.getElementById('bingoBoard'),
    orb: document.getElementById('bingoOrb'),
    orbNumber: document.getElementById('orbNumber'),
    shockwave1: document.getElementById('shockwaveRing'),
    shockwave2: document.getElementById('shockwaveRing2'),
    statusPill: document.getElementById('statusPill'),
    turnBadge: document.getElementById('turnBadge'),
    stageCaption: document.getElementById('stageCaption'),
    drawBtn: document.getElementById('drawBtn'),
    drawBtnText: document.getElementById('drawBtnText'),
    autoBtn: document.getElementById('autoBtn'),
    autoBtnText: document.getElementById('autoBtnText'),
    intervalSelect: document.getElementById('intervalSelect'),
    drawnCount: document.getElementById('drawnCount'),
    remainingCount: document.getElementById('remainingCount'),
    progressPercent: document.getElementById('progressPercent'),
    progressFill: document.getElementById('progressFill'),
    progressTrack: document.getElementById('progressTrack'),
    recentStrip: document.getElementById('recentStrip'),
    cellInspector: document.getElementById('cellInspector'),
    voiceBtn: document.getElementById('voiceBtn'),
    voiceIconOn: document.getElementById('voiceIconOn'),
    voiceIconOff: document.getElementById('voiceIconOff'),
    soundBtn: document.getElementById('soundBtn'),
    soundIconOn: document.getElementById('soundIconOn'),
    soundIconOff: document.getElementById('soundIconOff'),
    themeBtn: document.getElementById('themeBtn'),
    themeIconMoon: document.getElementById('themeIconMoon'),
    themeIconSun: document.getElementById('themeIconSun'),
    resetBtn: document.getElementById('resetBtn'),
    resetModal: document.getElementById('resetModal'),
    cancelResetBtn: document.getElementById('cancelResetBtn'),
    confirmResetBtn: document.getElementById('confirmResetBtn'),
    historyBtn: document.getElementById('historyBtn'),
    historyModal: document.getElementById('historyModal'),
    closeHistoryBtn: document.getElementById('closeHistoryBtn'),
    historyModalCount: document.getElementById('historyModalCount'),
    historySearch: document.getElementById('historySearch'),
    historySearchResult: document.getElementById('historySearchResult'),
    historyList: document.getElementById('historyList'),
    completeModal: document.getElementById('completeModal'),
    closeCompleteBtn: document.getElementById('closeCompleteBtn'),
    restartCompleteBtn: document.getElementById('restartCompleteBtn'),
    confettiCanvas: document.getElementById('confettiCanvas'),
  };

  // App State
  let drawn = []; // Ordered list of extracted numbers
  let remaining = []; // Unextracted numbers
  let drawnMap = new Map(); // number -> turn (1-based)
  let cellElements = new Map(); // number -> HTMLButtonElement
  let isDrawing = false;
  let drawSessionId = 0;
  let shuffleTimer = null;
  let autoTimer = null;
  let isAutoRunning = false;
  let soundEnabled = true;
  let audioCtx = null;
  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';
  let voiceEnabled = speechSupported;
  let italianVoice = null;
  let speakTimer = null;

  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // =========================================================================
  // Audio Engine (Web Audio API — zero external assets)
  // =========================================================================
  function getAudioContext() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTick(pitch = 520) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.65, now + 0.04);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  function playRevealChime() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [587.33, 880, 1174.66]; // D5 - A5 - D6 warm bright chord
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      const start = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.09 / (idx + 1) + 0.03, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  function playCompleteFanfare() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const start = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.1, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }

  // =========================================================================
  // Virtual Voice Engine (Web Speech API — Italian TTS)
  // =========================================================================
  function pickItalianVoice() {
    if (!speechSupported) return;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return;

    const exact = voices.filter((v) => v.lang && v.lang.toLowerCase() === 'it-it');
    const partial = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('it'));
    const pool = exact.length > 0 ? exact : partial;
    if (pool.length === 0) {
      italianVoice = null;
      return;
    }

    const preferred = pool.find((v) => /natural|google|elsa|isabella|alice|federica|diego|cosimo/i.test(v.name));
    italianVoice = preferred || pool[0];
  }

  function stopSpeech() {
    clearTimeout(speakTimer);
    speakTimer = null;
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    el.voiceBtn.classList.remove('is-speaking');
  }

  function speakText(text, delayMs = 0) {
    if (!speechSupported || !voiceEnabled) return;
    stopSpeech();

    const run = () => {
      if (!voiceEnabled) return;
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = italianVoice ? italianVoice.lang : 'it-IT';
        if (italianVoice) utterance.voice = italianVoice;
        utterance.rate = 0.96;
        utterance.pitch = 1.02;
        utterance.volume = 1;

        utterance.onstart = () => el.voiceBtn.classList.add('is-speaking');
        utterance.onend = () => el.voiceBtn.classList.remove('is-speaking');
        utterance.onerror = () => el.voiceBtn.classList.remove('is-speaking');

        window.speechSynthesis.speak(utterance);
      } catch {
        el.voiceBtn.classList.remove('is-speaking');
      }
    };

    if (delayMs > 0) {
      speakTimer = setTimeout(run, delayMs);
    } else {
      run();
    }
  }

  function announceNumber(num, isFinal = false, delayMs = 0) {
    const phrase = isFinal
      ? `Numero ${num}. Tabellone completo!`
      : `Numero ${num}`;
    speakText(phrase, delayMs);
  }

  function initVoice() {
    if (!speechSupported) {
      voiceEnabled = false;
      el.voiceBtn.disabled = true;
      el.voiceBtn.title = 'Voce virtuale non supportata da questo browser';
      updateVoiceUI();
      return;
    }

    try {
      const saved = localStorage.getItem(VOICE_KEY);
      if (saved === '0') voiceEnabled = false;
      else if (saved === '1') voiceEnabled = true;
    } catch {}

    pickItalianVoice();
    if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = pickItalianVoice;
    }
    updateVoiceUI();
  }

  function updateVoiceUI() {
    el.voiceBtn.setAttribute('aria-pressed', String(voiceEnabled));
    el.voiceBtn.classList.toggle('muted', !voiceEnabled);
    el.voiceIconOn.classList.toggle('hidden', !voiceEnabled);
    el.voiceIconOff.classList.toggle('hidden', voiceEnabled);
  }

  // =========================================================================
  // Confetti Particle Engine
  // =========================================================================
  const confetti = {
    ctx: el.confettiCanvas.getContext('2d'),
    particles: [],
    rafId: null,
    colors: ['#dc2626', '#ef4444', '#f87171', '#fb7185', '#f59e0b', '#fbbf24', '#ffffff'],
  };

  function resizeConfetti() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confetti.canvasWidth = window.innerWidth;
    confetti.canvasHeight = window.innerHeight;
    el.confettiCanvas.width = Math.floor(confetti.canvasWidth * dpr);
    el.confettiCanvas.height = Math.floor(confetti.canvasHeight * dpr);
    confetti.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function burstConfetti(originX, originY, count = 28, power = 1) {
    if (prefersReducedMotion()) return;
    resizeConfetti();
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const speed = (3.4 + Math.random() * 5.8) * power;
      confetti.particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.6 * power,
        size: 4.5 + Math.random() * 5.5,
        color: confetti.colors[Math.floor(Math.random() * confetti.colors.length)],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        alpha: 1,
        decay: 0.014 + Math.random() * 0.012,
        shape: Math.random() > 0.4 ? 'rect' : 'circle',
      });
    }
    if (!confetti.rafId) {
      confetti.rafId = requestAnimationFrame(stepConfetti);
    }
  }

  function burstFromOrb(count = 30, power = 1) {
    const rect = el.orb.getBoundingClientRect();
    burstConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2, count, power);
  }

  function stepConfetti() {
    const ctx = confetti.ctx;
    ctx.clearRect(0, 0, confetti.canvasWidth, confetti.canvasHeight);

    for (let i = confetti.particles.length - 1; i >= 0; i--) {
      const p = confetti.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16; // gravity
      p.vx *= 0.985; // drag
      p.rotation += p.vRot;
      p.alpha -= p.decay;

      if (p.alpha <= 0) {
        confetti.particles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (confetti.particles.length > 0) {
      confetti.rafId = requestAnimationFrame(stepConfetti);
    } else {
      confetti.rafId = null;
      ctx.clearRect(0, 0, confetti.canvasWidth, confetti.canvasHeight);
    }
  }

  // =========================================================================
  // Persistence & Pool Management
  // =========================================================================
  function rebuildPool() {
    drawnMap = new Map();
    drawn.forEach((n, idx) => drawnMap.set(n, idx + 1));
    remaining = [];
    for (let i = 1; i <= TOTAL_NUMBERS; i++) {
      if (!drawnMap.has(i)) remaining.push(i);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ drawn }));
    } catch {
      // Ignore storage quota / privacy restrictions
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.drawn)) {
          const seen = new Set();
          drawn = parsed.drawn.filter((n) => {
            if (!Number.isInteger(n) || n < 1 || n > TOTAL_NUMBERS || seen.has(n)) return false;
            seen.add(n);
            return true;
          });
        }
      }
    } catch {
      drawn = [];
    }
    rebuildPool();
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const theme = saved === 'dark' || saved === 'light' ? saved : 'light';
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const isDark = theme === 'dark';
    el.themeIconMoon.classList.toggle('hidden', isDark);
    el.themeIconSun.classList.toggle('hidden', !isDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }

  function initSound() {
    try {
      const saved = localStorage.getItem(SOUND_KEY);
      if (saved === '0') soundEnabled = false;
    } catch {}
    updateSoundUI();
  }

  function updateSoundUI() {
    el.soundBtn.setAttribute('aria-pressed', String(soundEnabled));
    el.soundBtn.classList.toggle('muted', !soundEnabled);
    el.soundIconOn.classList.toggle('hidden', !soundEnabled);
    el.soundIconOff.classList.toggle('hidden', soundEnabled);
  }

  // =========================================================================
  // UI Rendering
  // =========================================================================
  function buildBoard() {
    const fragment = document.createDocumentFragment();
    cellElements.clear();
    for (let i = 1; i <= TOTAL_NUMBERS; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'board-cell';
      btn.textContent = String(i);
      btn.dataset.num = String(i);
      btn.setAttribute('role', 'gridcell');
      btn.setAttribute('aria-label', `Numero ${i}, non estratto`);

      btn.addEventListener('click', () => inspectCell(i, true));
      btn.addEventListener('mouseenter', () => inspectCell(i, false));

      cellElements.set(i, btn);
      fragment.appendChild(btn);
    }
    el.board.innerHTML = '';
    el.board.appendChild(fragment);
  }

  function syncBoardState(latestAnimated = null) {
    const latest = drawn.length > 0 ? drawn[drawn.length - 1] : null;
    for (let i = 1; i <= TOTAL_NUMBERS; i++) {
      const cell = cellElements.get(i);
      if (!cell) continue;
      const turn = drawnMap.get(i);
      const isDrawn = turn !== undefined;
      const isLatest = i === latest;

      cell.classList.toggle('drawn', isDrawn);
      cell.classList.toggle('latest', isLatest);
      if (isDrawn) {
        cell.setAttribute('aria-label', `Numero ${i}, estratto al turno ${turn}`);
      } else {
        cell.setAttribute('aria-label', `Numero ${i}, non estratto`);
      }

      if (latestAnimated === i) {
        cell.classList.remove('just-drawn');
        void cell.offsetWidth; // trigger reflow to restart animation
        cell.classList.add('just-drawn');
      }
    }
  }

  function inspectCell(num, shouldPing) {
    const turn = drawnMap.get(num);
    if (turn !== undefined) {
      el.cellInspector.innerHTML = `Numero <strong>${num}</strong> — estratto al turno <strong>#${turn}</strong>`;
      if (shouldPing) {
        const cell = cellElements.get(num);
        if (cell) {
          cell.classList.remove('ping');
          void cell.offsetWidth;
          cell.classList.add('ping');
        }
        announceNumber(num, false, 0);
      }
    } else {
      el.cellInspector.textContent = `Numero ${num} — non ancora estratto`;
    }
  }

  function renderStats() {
    const count = drawn.length;
    const rem = TOTAL_NUMBERS - count;
    const pct = Math.round((count / TOTAL_NUMBERS) * 100);

    el.drawnCount.textContent = String(count);
    el.remainingCount.textContent = String(rem);
    el.progressPercent.textContent = `${pct}%`;
    el.progressFill.style.width = `${pct}%`;
    el.progressTrack.setAttribute('aria-valuenow', String(count));
    el.turnBadge.textContent = `Turno ${count} / ${TOTAL_NUMBERS}`;

    const finished = rem === 0;
    el.drawBtn.disabled = isDrawing || finished;
    el.autoBtn.disabled = finished;

    if (finished) {
      el.drawBtnText.textContent = 'Tabellone completo';
    } else if (isDrawing) {
      el.drawBtnText.textContent = 'Estrazione in corso...';
    } else {
      el.drawBtnText.textContent = 'Estrai numero';
    }
  }

  function renderRecent() {
    el.recentStrip.innerHTML = '';
    if (drawn.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-recent';
      p.textContent = 'Nessun numero estratto finora';
      el.recentStrip.appendChild(p);
      return;
    }

    const recent = drawn.slice(-8).reverse();
    recent.forEach((num, idx) => {
      const ball = document.createElement('button');
      ball.type = 'button';
      ball.className = idx === 0 ? 'recent-ball is-latest' : 'recent-ball';
      ball.textContent = String(num);
      ball.title = `Estratto al turno #${drawnMap.get(num)}`;
      ball.addEventListener('click', () => inspectCell(num, true));
      el.recentStrip.appendChild(ball);
    });
  }

  function syncOrbFromState() {
    if (drawn.length === 0) {
      el.orbNumber.textContent = '—';
      el.orb.classList.remove('has-number', 'revealed', 'shuffling');
      el.orb.classList.add('idle');
      el.orb.removeAttribute('title');
      el.statusPill.textContent = 'Pronto per iniziare';
      el.statusPill.className = 'status-pill';
      el.stageCaption.textContent = 'Premi il pulsante o barra spaziatrice per estrarre';
    } else {
      const latest = drawn[drawn.length - 1];
      el.orbNumber.textContent = String(latest);
      el.orb.classList.remove('idle', 'shuffling');
      el.orb.classList.add('has-number');
      el.orb.title = 'Clicca per ripetere l’ultimo numero';
      if (remaining.length === 0) {
        el.statusPill.textContent = 'Estrazione completata';
        el.statusPill.className = 'status-pill is-revealed';
        el.stageCaption.textContent = 'Tutti i 90 numeri sono stati estratti!';
      } else {
        el.statusPill.textContent = isAutoRunning ? 'Auto-estrazione attiva' : 'Ultimo numero estratto';
        el.statusPill.className = isAutoRunning
          ? 'status-pill is-revealed is-auto'
          : 'status-pill is-revealed';
        el.stageCaption.textContent = `Numero ${latest} segnato in rosso sul cartellone`;
      }
    }
  }

  function triggerShockwaves() {
    if (prefersReducedMotion()) return;
    [el.shockwave1, el.shockwave2].forEach((ring) => {
      ring.classList.remove('fire');
      void ring.offsetWidth;
      ring.classList.add('fire');
    });
  }

  // =========================================================================
  // Draw Animation & Logic
  // =========================================================================
  function pickRandomRemaining() {
    const idx = Math.floor(Math.random() * remaining.length);
    return remaining[idx];
  }

  function performDraw() {
    if (isDrawing || remaining.length === 0) return;

    const target = pickRandomRemaining();
    isDrawing = true;
    renderStats();

    // Update status while shuffling
    el.statusPill.textContent = 'Estrazione in corso...';
    el.statusPill.className = 'status-pill is-drawing';
    el.stageCaption.textContent = 'Mescolamento delle palline...';
    el.orb.classList.remove('idle', 'revealed');
    el.orb.classList.add('has-number', 'shuffling');

    if (prefersReducedMotion()) {
      finalizeDraw(target);
      return;
    }

    // Decelerating roulette step schedule (~880ms total)
    const sessionId = ++drawSessionId;
    const delays = [48, 50, 54, 58, 64, 72, 82, 95, 112, 134, 160];
    let step = 0;

    function nextTick() {
      if (sessionId !== drawSessionId) return;
      if (step < delays.length) {
        // Show a random unextracted number (avoiding repeating the exact previous flash)
        let preview = pickRandomRemaining();
        if (remaining.length > 1 && String(preview) === el.orbNumber.textContent) {
          preview = remaining[(remaining.indexOf(preview) + 1) % remaining.length];
        }
        el.orbNumber.textContent = String(preview);
        playTick(440 + step * 28);
        const wait = delays[step];
        step += 1;
        shuffleTimer = setTimeout(nextTick, wait);
      } else {
        finalizeDraw(target);
      }
    }

    nextTick();
  }

  function finalizeDraw(number) {
    // Commit state
    drawn.push(number);
    drawnMap.set(number, drawn.length);
    remaining = remaining.filter((n) => n !== number);
    saveState();

    isDrawing = false;

    // Orb reveal animation
    el.orbNumber.textContent = String(number);
    el.orb.classList.remove('shuffling');
    void el.orb.offsetWidth;
    el.orb.classList.add('revealed', 'has-number');

    triggerShockwaves();
    burstFromOrb(32, 1);

    // Sync UI
    syncBoardState(number);
    renderRecent();
    renderStats();
    syncOrbFromState();
    el.cellInspector.innerHTML = `Estratto ora: <strong>${number}</strong> (turno <strong>#${drawn.length}</strong>)`;

    if (remaining.length === 0) {
      stopAutoDraw();
      playCompleteFanfare();
      announceNumber(number, true, 160);
      const completedSession = drawSessionId;
      setTimeout(() => {
        if (completedSession !== drawSessionId || remaining.length !== 0) return;
        burstConfetti(window.innerWidth * 0.3, window.innerHeight * 0.35, 42, 1.25);
        burstConfetti(window.innerWidth * 0.7, window.innerHeight * 0.35, 42, 1.25);
        openModal(el.completeModal);
      }, 450);
    } else {
      playRevealChime();
      announceNumber(number, false, 130);
    }
  }

  // =========================================================================
  // Auto-Draw
  // =========================================================================
  function scheduleNextAuto() {
    clearTimeout(autoTimer);
    if (!isAutoRunning || remaining.length === 0) return;
    const ms = Number(el.intervalSelect.value) || 4000;
    autoTimer = setTimeout(() => {
      if (!isAutoRunning || remaining.length === 0) return;
      if (!isDrawing) {
        performDraw();
      }
      scheduleNextAuto();
    }, ms);
  }

  function startAutoDraw() {
    if (remaining.length === 0) return;
    isAutoRunning = true;
    el.autoBtn.classList.add('active');
    el.autoBtn.setAttribute('aria-pressed', 'true');
    el.autoBtnText.textContent = 'Pausa auto';
    syncOrbFromState();
    if (!isDrawing) {
      performDraw();
    }
    scheduleNextAuto();
  }

  function stopAutoDraw() {
    isAutoRunning = false;
    clearTimeout(autoTimer);
    autoTimer = null;
    el.autoBtn.classList.remove('active');
    el.autoBtn.setAttribute('aria-pressed', 'false');
    el.autoBtnText.textContent = 'Auto-estrazione';
    syncOrbFromState();
  }

  // =========================================================================
  // Reset & Modals
  // =========================================================================
  function resetGame() {
    drawSessionId += 1;
    clearTimeout(shuffleTimer);
    shuffleTimer = null;
    stopSpeech();
    stopAutoDraw();
    isDrawing = false;
    drawn = [];
    rebuildPool();
    saveState();

    syncBoardState();
    renderRecent();
    renderStats();
    syncOrbFromState();
    el.cellInspector.textContent = 'Passa o clicca su un numero estratto per vederne il turno';
    closeAllModals();
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  function closeAllModals() {
    [el.resetModal, el.historyModal, el.completeModal].forEach((m) => m.classList.add('hidden'));
  }

  function renderHistoryModal(filterNum = null) {
    el.historyModalCount.textContent =
      drawn.length === 1 ? '1 numero estratto' : `${drawn.length} numeri estratti`;

    el.historyList.innerHTML = '';
    if (drawn.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-recent';
      p.textContent = 'Nessun numero ancora estratto.';
      el.historyList.appendChild(p);
      el.historySearchResult.textContent = '';
      el.historySearchResult.className = 'history-search-result';
      return;
    }

    if (filterNum !== null && Number.isInteger(filterNum)) {
      if (filterNum < 1 || filterNum > TOTAL_NUMBERS) {
        el.historySearchResult.textContent = 'Inserisci 1–90';
        el.historySearchResult.className = 'history-search-result';
      } else {
        const turn = drawnMap.get(filterNum);
        if (turn !== undefined) {
          el.historySearchResult.textContent = `Uscito al turno #${turn}`;
          el.historySearchResult.className = 'history-search-result found';
        } else {
          el.historySearchResult.textContent = 'Non ancora estratto';
          el.historySearchResult.className = 'history-search-result';
        }
      }
    } else {
      el.historySearchResult.textContent = '';
      el.historySearchResult.className = 'history-search-result';
    }

    // Show newest first for quick lookup
    for (let i = drawn.length - 1; i >= 0; i--) {
      const num = drawn[i];
      const turn = i + 1;
      const chip = document.createElement('div');
      chip.className = num === filterNum ? 'history-chip match' : 'history-chip';
      chip.innerHTML = `<span class="turn">#${turn}</span><span class="num">${num}</span>`;
      el.historyList.appendChild(chip);
    }
  }

  // =========================================================================
  // Event Wiring
  // =========================================================================
  function bindEvents() {
    el.drawBtn.addEventListener('click', () => {
      performDraw();
      if (isAutoRunning) scheduleNextAuto();
    });

    el.autoBtn.addEventListener('click', () => {
      if (isAutoRunning) stopAutoDraw();
      else startAutoDraw();
    });

    el.intervalSelect.addEventListener('change', () => {
      if (isAutoRunning) scheduleNextAuto();
    });

    el.orb.addEventListener('click', () => {
      if (!isDrawing && drawn.length > 0) {
        const latest = drawn[drawn.length - 1];
        inspectCell(latest, true);
      }
    });

    el.voiceBtn.addEventListener('click', () => {
      if (!speechSupported) return;
      voiceEnabled = !voiceEnabled;
      updateVoiceUI();
      try {
        localStorage.setItem(VOICE_KEY, voiceEnabled ? '1' : '0');
      } catch {}
      if (voiceEnabled) {
        if (drawn.length > 0) {
          announceNumber(drawn[drawn.length - 1], false, 0);
        } else {
          speakText('Voce attiva');
        }
      } else {
        stopSpeech();
      }
    });

    el.soundBtn.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      updateSoundUI();
      try {
        localStorage.setItem(SOUND_KEY, soundEnabled ? '1' : '0');
      } catch {}
      if (soundEnabled) playTick(760);
    });

    el.themeBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // Reset modal
    el.resetBtn.addEventListener('click', () => {
      if (drawn.length === 0) return;
      openModal(el.resetModal);
    });
    el.cancelResetBtn.addEventListener('click', () => closeModal(el.resetModal));
    el.confirmResetBtn.addEventListener('click', resetGame);

    // History modal
    el.historyBtn.addEventListener('click', () => {
      el.historySearch.value = '';
      renderHistoryModal(null);
      openModal(el.historyModal);
    });
    el.closeHistoryBtn.addEventListener('click', () => closeModal(el.historyModal));
    el.historySearch.addEventListener('input', () => {
      const val = el.historySearch.value.trim();
      if (!val) {
        renderHistoryModal(null);
        return;
      }
      renderHistoryModal(Number(val));
    });

    // Complete modal
    el.closeCompleteBtn.addEventListener('click', () => closeModal(el.completeModal));
    el.restartCompleteBtn.addEventListener('click', resetGame);

    // Close modals on backdrop click
    [el.resetModal, el.historyModal, el.completeModal].forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal(modal);
      });
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const anyModalOpen = [el.resetModal, el.historyModal, el.completeModal].some(
        (m) => !m.classList.contains('hidden')
      );

      if (e.key === 'Escape' && anyModalOpen) {
        closeAllModals();
        return;
      }

      if (
        e.code === 'Space' &&
        !anyModalOpen &&
        document.activeElement.tagName !== 'INPUT' &&
        document.activeElement.tagName !== 'SELECT' &&
        document.activeElement.tagName !== 'BUTTON'
      ) {
        e.preventDefault();
        if (!isDrawing && remaining.length > 0) {
          performDraw();
          if (isAutoRunning) scheduleNextAuto();
        }
      }
    });

    window.addEventListener('resize', resizeConfetti);
  }

  // =========================================================================
  // Init
  // =========================================================================
  function init() {
    initTheme();
    initSound();
    initVoice();
    loadState();
    buildBoard();
    syncBoardState();
    renderRecent();
    renderStats();
    syncOrbFromState();
    resizeConfetti();
    bindEvents();
  }

  init();
})();
