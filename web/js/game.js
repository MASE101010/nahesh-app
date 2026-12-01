/* נחש את המילה: לוגיקת המשחק */
(function () {
  "use strict";

  const cfg = window.NAHESH_CONFIG;
  const Ads = window.NaheshAds;
  const Native = window.NaheshNative;

  /* ---------------- מילים ---------------- */
  const ALPH = "אבגדהוזחטיכלמנסעפצקרשת";
  const TO_FINAL = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
  const FROM_FINAL = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
  const WORD_LEN = 5;
  const BASE_ROWS = 6;

  const encode = (w) => Array.from(w, (c) => String.fromCharCode(97 + ALPH.indexOf(c))).join("");
  function decodeList(s) {
    const out = [];
    for (let i = 0; i < s.length; i += WORD_LEN) {
      let w = "";
      for (let j = 0; j < WORD_LEN; j++) w += ALPH[s.charCodeAt(i + j) - 97];
      out.push(w);
    }
    return out;
  }
  const ANSWERS = decodeList(window.NAHESH_WORDS.a);
  const VALID = new Set();
  (function buildValid() {
    const v = window.NAHESH_WORDS.v;
    for (let i = 0; i < v.length; i += WORD_LEN) VALID.add(v.substr(i, WORD_LEN));
    window.NAHESH_WORDS.a.match(/.{5}/g).forEach((w) => VALID.add(w));
  })();
  const isValid = (w) => VALID.has(encode(w));
  const showLetter = (c, i) => (i === WORD_LEN - 1 && TO_FINAL[c]) || c;
  const showWord = (w) => Array.from(w, showLetter).join("");

  /* ---------------- אחסון ----------------
   * שלוש שכבות, כדי שהתקדמות לא תאבד באף פלטפורמה:
   *   1. זיכרון (תמיד עובד)
   *   2. localStorage (דפדפן ואנדרואיד)
   *   3. מראה נייטיבי (iOS, שבו WKWebView עלול למחוק את localStorage)
   */
  const memStore = {};
  (function seedFromNative() {
    const saved = window.NAHESH_SAVED;
    if (!saved || typeof saved !== "object") return;
    Object.keys(saved).forEach((k) => {
      try { memStore[k] = JSON.parse(saved[k]); } catch (e) { /* ערך פגום, מתעלמים */ }
    });
  })();

  const store = {
    get(k, def) {
      try {
        const v = localStorage.getItem("nahesh:" + k);
        if (v != null) return JSON.parse(v);
      } catch (e) { /* ממשיכים לזיכרון */ }
      return k in memStore ? memStore[k] : def;
    },
    set(k, v) {
      memStore[k] = v;
      const json = JSON.stringify(v);
      try { localStorage.setItem("nahesh:" + k, json); } catch (e) { /* זיכרון בלבד */ }
      if (Native.hasStorageMirror) Native.storageSave(k, json);
    },
    clear() {
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("nahesh:")).forEach((k) => localStorage.removeItem(k));
      } catch (e) { /* */ }
      Object.keys(memStore).forEach((k) => delete memStore[k]);
      if (Native.hasStorageMirror) Native.storageClear();
    }
  };

  const defaultStats = () => ({ played: 0, won: 0, streak: 0, best: 0, dist: [0, 0, 0, 0, 0, 0, 0], hintsUsed: 0, finished: 0 });
  const defaultSettings = () => ({ sound: true, vibrate: true, hard: false, contrast: false });

  let stats = Object.assign(defaultStats(), store.get("stats", {}));
  let settings = Object.assign(defaultSettings(), store.get("settings", {}));
  let wallet = Object.assign({ hints: cfg.startingHints, adDay: "", adCount: 0 }, store.get("wallet", {}));
  let order = store.get("order", null);
  let state = store.get("state", null);
  let seenHowTo = store.get("seenHowTo", false);

  const saveAll = () => {
    store.set("stats", stats);
    store.set("settings", settings);
    store.set("wallet", wallet);
    store.set("order", order);
    store.set("state", state);
  };

  /* ---------------- סדר מילים ---------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function permutation(seed) {
    const rnd = mulberry32(seed);
    const idx = ANSWERS.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx;
  }
  let perm = null;
  function nextAnswer() {
    if (!order || order.count !== ANSWERS.length || order.pos >= ANSWERS.length) {
      order = { seed: (Math.random() * 2 ** 31) | 0, pos: 0, count: ANSWERS.length, round: order ? (order.round || 0) + 1 : 1 };
      perm = null;
    }
    if (!perm) perm = permutation(order.seed);
    const w = ANSWERS[perm[order.pos]];
    order.pos += 1;
    return w;
  }

  function newState() {
    return {
      answer: nextAnswer(),
      guesses: [],
      current: "",
      status: "playing",   // playing | won | lost | done
      rows: BASE_ROWS,
      saveUsed: false,
      revealed: {},
      eliminated: []
    };
  }

  /* ---------------- עזרי DOM ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let toastTimer = null;
  function toast(msg, ms = 1800) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), ms);
  }

  /* ---------------- צלילים ---------------- */
  let audio = null;
  function tone(freq, dur = 0.08, type = "sine", vol = 0.08, delay = 0) {
    if (!settings.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      const t0 = audio.currentTime + delay;
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(audio.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    } catch (e) { /* */ }
  }
  const sfx = {
    key: () => tone(520, 0.05, "triangle", 0.05),
    del: () => tone(300, 0.05, "triangle", 0.05),
    flip: (i) => tone(420 + i * 60, 0.09, "sine", 0.06),
    bad: () => { tone(180, 0.12, "square", 0.04); tone(150, 0.14, "square", 0.04, 0.1); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, "triangle", 0.08, i * 0.11)),
    lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.22, "sine", 0.07, i * 0.16)),
    coin: () => { tone(988, 0.08, "square", 0.04); tone(1319, 0.2, "square", 0.04, 0.08); }
  };
  const buzz = (ms) => { if (settings.vibrate) Native.vibrate(ms); };

  /* ---------------- לוגו ---------------- */
  function renderLogo() {
    const rows = [["נ", "ח", "ש"], ["א", "ת"], ["ה", "מ", "י", "ל", "ה"]];
    const colors = [["g", "", "y"], ["w", "g"], ["", "y", "g", "", "g"]];
    const logo = $("#logo");
    logo.innerHTML = "";
    let n = 0;
    rows.forEach((r, ri) => {
      const row = el("div", "logo-row");
      r.forEach((c, ci) => {
        const t = el("div", "logo-tile " + colors[ri][ci], c);
        t.style.animationDelay = n++ * 70 + "ms";
        row.appendChild(t);
      });
      logo.appendChild(row);
    });
    logo.classList.remove("animate");
    void logo.offsetWidth;
    logo.classList.add("animate");
  }

  /* ---------------- מסכים ---------------- */
  let screen = "home";
  function showScreen(name) {
    screen = name;
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + name));
    if (name === "home") {
      renderLogo();
      updateChips();
    } else {
      layout();
    }
    Ads.setBannerVisible(true);
  }

  function updateChips(bump) {
    ["#streak", "#home-streak"].forEach((s) => ($(s).textContent = stats.streak));
    ["#best", "#home-best"].forEach((s) => ($(s).textContent = stats.best));
    if (bump) {
      const s = $("#streak");
      s.classList.remove("bump");
      void s.offsetWidth;
      s.classList.add("bump");
    }
    const hc = $("#hint-count");
    if (wallet.hints > 0) hc.textContent = wallet.hints;
    else hc.innerHTML = '<svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
  }

  /* ---------------- לוח ---------------- */
  const board = $("#board");

  function buildBoard() {
    board.innerHTML = "";
    for (let r = 0; r < state.rows; r++) {
      const row = el("div", "row");
      for (let c = 0; c < WORD_LEN; c++) {
        const t = el("div", "tile");
        if (r >= BASE_ROWS) t.classList.add("extra");
        row.appendChild(t);
      }
      board.appendChild(row);
    }
    state.guesses.forEach((g, r) => paintRow(r, g, evaluate(g, state.answer), false));
    renderCurrent();
    layout();
  }

  function paintRow(r, word, res, animate) {
    const tiles = board.children[r].children;
    for (let i = 0; i < WORD_LEN; i++) {
      const t = tiles[i];
      t.textContent = showLetter(word[i], i);
      t.classList.remove("ghost", "filled");
      if (!animate) t.classList.add(res[i]);
    }
  }

  function renderCurrent() {
    const r = state.guesses.length;
    if (state.status !== "playing" || r >= state.rows) {
      $("#btn-submit").disabled = true;
      return;
    }
    const tiles = board.children[r].children;
    for (let i = 0; i < WORD_LEN; i++) {
      const t = tiles[i];
      const c = state.current[i];
      t.classList.remove("ghost");
      if (c) {
        t.textContent = showLetter(c, i);
      } else if (state.revealed[i]) {
        t.textContent = showLetter(state.revealed[i], i);
        t.classList.add("ghost");
      } else {
        t.textContent = "";
      }
    }
    $("#btn-submit").disabled = state.current.length !== WORD_LEN;
  }

  function layout() {
    const wrap = $("#board-wrap");
    if (!wrap.clientHeight) return;
    const gap = 6;
    const h = wrap.clientHeight - 16;
    const w = Math.min(wrap.clientWidth, 420);
    const size = Math.floor(Math.max(30, Math.min((w - gap * 4) / 5.2, (h - gap * (state.rows - 1)) / state.rows, 70)));
    document.documentElement.style.setProperty("--tile-size", size + "px");
  }
  window.addEventListener("resize", layout);

  /* ---------------- מקלדת ---------------- */
  const KB_ROWS = [
    ["ק", "ר", "א", "ט", "ו", "פ", "DEL"],
    ["ש", "ד", "ג", "כ", "ע", "י", "ח", "ל"],
    ["ז", "ס", "ב", "ה", "נ", "מ", "צ", "ת"]
  ];
  const CODE_MAP = {
    KeyE: "ק", KeyR: "ר", KeyT: "א", KeyY: "ט", KeyU: "ו", KeyI: "נ", KeyO: "מ", KeyP: "פ",
    KeyA: "ש", KeyS: "ד", KeyD: "ג", KeyF: "כ", KeyG: "ע", KeyH: "י", KeyJ: "ח", KeyK: "ל", KeyL: "כ", Semicolon: "פ",
    KeyZ: "ז", KeyX: "ס", KeyC: "ב", KeyV: "ה", KeyB: "נ", KeyN: "מ", KeyM: "צ", Comma: "ת", Period: "צ"
  };
  const keyEls = {};

  function buildKeyboard() {
    const kb = $("#keyboard");
    kb.innerHTML = "";
    KB_ROWS.forEach((row) => {
      const r = el("div", "kb-row");
      row.forEach((k) => {
        const b = el("button", "key");
        if (k === "DEL") {
          b.classList.add("wide");
          b.setAttribute("aria-label", "מחיקה");
          b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 5H8.5L2 12l6.5 7H21z" fill="rgba(0,0,0,.08)"/><path d="M11.5 9.5l5 5M16.5 9.5l-5 5"/></svg>';
          b.addEventListener("click", () => onKey("DEL"));
        } else {
          b.textContent = k;
          b.dataset.k = k;
          keyEls[k] = b;
          b.addEventListener("click", () => onKey(k));
        }
        r.appendChild(b);
      });
      kb.appendChild(r);
    });
  }

  function paintKeyboard() {
    const rank = { absent: 1, present: 2, correct: 3 };
    const best = {};
    state.guesses.forEach((g) => {
      evaluate(g, state.answer).forEach((res, i) => {
        const c = g[i];
        if (!best[c] || rank[res] > rank[best[c]]) best[c] = res;
      });
    });
    state.eliminated.forEach((c) => { if (!best[c]) best[c] = "absent"; });
    Object.values(state.revealed).forEach((c) => { best[c] = "correct"; });
    Object.entries(keyEls).forEach(([k, b]) => {
      b.classList.remove("absent", "present", "correct");
      if (best[k]) b.classList.add(best[k]);
    });
  }

  /* ---------------- הערכת ניחוש ---------------- */
  function evaluate(guess, answer) {
    const res = Array(WORD_LEN).fill("absent");
    const left = {};
    for (let i = 0; i < WORD_LEN; i++) {
      if (guess[i] === answer[i]) res[i] = "correct";
      else left[answer[i]] = (left[answer[i]] || 0) + 1;
    }
    for (let i = 0; i < WORD_LEN; i++) {
      if (res[i] === "correct") continue;
      if (left[guess[i]] > 0) { res[i] = "present"; left[guess[i]]--; }
    }
    return res;
  }

  function hardModeError(word) {
    for (const g of state.guesses) {
      const res = evaluate(g, state.answer);
      for (let i = 0; i < WORD_LEN; i++) {
        if (res[i] === "correct" && word[i] !== g[i]) return `האות ${showLetter(g[i], i)} צריכה להיות במקום ${i + 1}`;
      }
      for (let i = 0; i < WORD_LEN; i++) {
        if (res[i] === "present" && !word.includes(g[i])) return `חייבים להשתמש באות ${g[i]}`;
      }
    }
    return null;
  }

  /* ---------------- קלט ---------------- */
  let locked = false;

  function onKey(k) {
    if (locked || modalOpen() || screen !== "game" || state.status !== "playing") return;
    if (k === "DEL") {
      if (!state.current) return;
      state.current = state.current.slice(0, -1);
      sfx.del();
    } else if (k === "ENTER") {
      submit();
      return;
    } else {
      if (state.current.length >= WORD_LEN) return;
      state.current += k;
      sfx.key();
      const t = board.children[state.guesses.length].children[state.current.length - 1];
      t.classList.remove("filled");
      void t.offsetWidth;
      t.classList.add("filled");
    }
    renderCurrent();
  }

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") { if (modalOpen()) closeModal(); return; }
    if (screen !== "game" || modalOpen()) return;
    if (e.key === "Enter") { e.preventDefault(); onKey("ENTER"); return; }
    if (e.key === "Backspace") { e.preventDefault(); onKey("DEL"); return; }
    let ch = e.key;
    if (FROM_FINAL[ch]) ch = FROM_FINAL[ch];
    if (ALPH.includes(ch) && ch.length === 1) { onKey(ch); return; }
    if (CODE_MAP[e.code]) onKey(CODE_MAP[e.code]);
  });

  function shakeRow(msg) {
    const row = board.children[state.guesses.length];
    row.classList.remove("shake");
    void row.offsetWidth;
    row.classList.add("shake");
    sfx.bad();
    buzz(60);
    toast(msg);
  }

  async function submit() {
    const word = state.current;
    if (word.length < WORD_LEN) return shakeRow("חסרות אותיות");
    if (!isValid(word)) return shakeRow("המילה לא נמצאת במאגר");
    if (settings.hard) {
      const err = hardModeError(word);
      if (err) return shakeRow(err);
    }
    locked = true;
    const r = state.guesses.length;
    const res = evaluate(word, state.answer);
    state.guesses.push(word);
    state.current = "";
    const won = word === state.answer;
    if (won) state.status = "won";
    else if (state.guesses.length >= state.rows) state.status = "lost";
    store.set("state", state);

    await revealRow(r, word, res);
    paintKeyboard();

    if (won) {
      await winSequence(r);
      onWin();
    } else if (state.status === "lost") {
      sfx.lose();
      buzz(200);
      await wait(400);
      onLose();
    } else {
      renderCurrent();
    }
    locked = false;
  }

  async function revealRow(r, word, res) {
    const tiles = board.children[r].children;
    const step = reduceMotion ? 0 : 260;
    for (let i = 0; i < WORD_LEN; i++) {
      const t = tiles[i];
      t.textContent = showLetter(word[i], i);
      t.classList.remove("ghost", "filled");
      if (step) {
        t.classList.add("flip");
        setTimeout(() => { t.classList.add(res[i]); sfx.flip(i); }, 250);
        await wait(step);
      } else {
        t.classList.add(res[i]);
      }
    }
    await wait(step ? 300 : 0);
    Array.from(tiles).forEach((t) => t.classList.remove("flip"));
  }

  async function winSequence(r) {
    sfx.win();
    buzz(40);
    if (reduceMotion) return;
    const tiles = board.children[r].children;
    Array.from(tiles).forEach((t, i) => { t.style.animationDelay = i * 90 + "ms"; t.classList.add("win"); });
    confetti();
    await wait(1000);
    Array.from(tiles).forEach((t) => { t.classList.remove("win"); t.style.animationDelay = ""; });
  }

  function confetti() {
    const box = el("div", "confetti");
    const colors = ["#35b04a", "#f8b92b", "#e0609f", "#935a9b", "#5aa9f0"];
    for (let i = 0; i < 60; i++) {
      const p = el("i");
      p.style.left = Math.random() * 100 + "%";
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = 1.6 + Math.random() * 1.4 + "s";
      p.style.animationDelay = Math.random() * 0.4 + "s";
      p.style.transform = `rotate(${Math.random() * 180}deg)`;
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 3400);
  }

  /* ---------------- סיום מילה ---------------- */
  function onWin() {
    const tries = state.guesses.length;
    stats.played += 1;
    stats.won += 1;
    stats.streak += 1;
    stats.best = Math.max(stats.best, stats.streak);
    stats.dist[Math.min(tries, 7) - 1] += 1;
    let reward = false;
    if (stats.streak % cfg.streakRewardEvery === 0 && wallet.hints < cfg.maxHints) {
      wallet.hints += 1;
      reward = true;
    }
    saveAll();
    updateChips(true);
    openResult({ won: true, tries, reward });
  }

  function onLose() {
    saveAll();
    openResult({ won: false });
  }

  function finalizeLoss() {
    if (state.status !== "lost") return;
    stats.played += 1;
    stats.streak = 0;
    state.status = "done";
    saveAll();
    updateChips();
  }

  function nextWord() {
    if (state.status === "lost") finalizeLoss();
    stats.finished += 1;
    const finished = stats.finished;
    state = newState();
    saveAll();
    buildBoard();
    paintKeyboard();
    Ads.maybeInterstitial(finished);
  }

  async function saveStreakWithAd() {
    if (!Ads.isRewardedReady()) { toast("הפרסומת עדיין נטענת, נסו שוב בעוד רגע"); return; }
    const ok = await Ads.showRewarded("save_streak");
    if (!ok) { toast("צריך לצפות בפרסומת עד הסוף"); return; }
    closeModal();
    state.saveUsed = true;
    state.status = "playing";
    state.rows = BASE_ROWS + 1;
    saveAll();
    buildBoard();
    paintKeyboard();
    sfx.coin();
    toast("קיבלתם ניסיון נוסף!");
  }

  /* ---------------- רמזים ---------------- */
  function knownPositions() {
    const known = new Set(Object.keys(state.revealed).map(Number));
    state.guesses.forEach((g) => evaluate(g, state.answer).forEach((r, i) => { if (r === "correct") known.add(i); }));
    return known;
  }

  function eliminable() {
    const used = new Set();
    state.guesses.forEach((g) => Array.from(g).forEach((c) => used.add(c)));
    return Array.from(ALPH).filter((c) => !state.answer.includes(c) && !used.has(c) && !state.eliminated.includes(c));
  }

  function useHint(kind) {
    if (wallet.hints <= 0) return;
    if (kind === "reveal") {
      const known = knownPositions();
      const free = [0, 1, 2, 3, 4].filter((i) => !known.has(i));
      if (!free.length) return toast("כל האותיות כבר ידועות");
      const pos = free[Math.floor(Math.random() * free.length)];
      state.revealed[pos] = state.answer[pos];
      toast(`האות ${showLetter(state.answer[pos], pos)} במקום ${pos + 1}`);
    } else {
      const pool = eliminable();
      if (!pool.length) return toast("אין עוד אותיות לנקות");
      const pick = pool.sort(() => Math.random() - 0.5).slice(0, cfg.eliminateCount);
      state.eliminated.push(...pick);
      toast(`${pick.length} אותיות סומנו כשגויות`);
    }
    wallet.hints -= 1;
    stats.hintsUsed += 1;
    saveAll();
    closeModal();
    sfx.coin();
    updateChips();
    renderCurrent();
    paintKeyboard();
  }

  async function hintFromAd() {
    const today = new Date().toDateString();
    if (wallet.adDay !== today) { wallet.adDay = today; wallet.adCount = 0; }
    if (wallet.adCount >= cfg.rewardedHintsPerDay) { toast("הגעתם למכסת הרמזים היומית"); return; }
    if (!Ads.isRewardedReady()) { toast("הפרסומת עדיין נטענת, נסו שוב בעוד רגע"); return; }
    const ok = await Ads.showRewarded("hint");
    if (!ok) { toast("צריך לצפות בפרסומת עד הסוף"); return; }
    wallet.adCount += 1;
    wallet.hints = Math.min(cfg.maxHints, wallet.hints + 1);
    saveAll();
    sfx.coin();
    updateChips();
    openHints();
    toast("קיבלתם רמז!");
  }

  /* ---------------- מודלים ---------------- */
  const modalRoot = $("#modal-root");
  let modalOnClose = null;
  const modalOpen = () => !!modalRoot.firstChild;
  const X_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function openModal(html, { closable = true, onClose = null } = {}) {
    closeModal(true);
    const overlay = el("div", "overlay");
    const modal = el("div", "modal", html);
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    if (closable) {
      const x = el("button", "close", X_ICON);
      x.setAttribute("aria-label", "סגירה");
      x.onclick = () => closeModal();
      modal.prepend(x);
      overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(); });
    }
    overlay.dataset.closable = closable ? "1" : "";
    overlay.appendChild(modal);
    modalRoot.appendChild(overlay);
    modalOnClose = onClose;
    return modal;
  }

  function closeModal(silent) {
    if (!modalRoot.firstChild) return;
    modalRoot.innerHTML = "";
    const fn = modalOnClose;
    modalOnClose = null;
    if (!silent && fn) fn();
  }

  /* איך משחקים */
  const HOWTO = [
    { rows: [["", "", "", "", ""], ["", "", "", "", ""], ["", "", "", "", ""]], text: "יש לכם <b>שישה</b> ניסיונות לנחש מילה בת חמש אותיות." },
    { rows: [["ג:", "ל:", "י:", "ד:", "ה:"]], text: "כתבו <b>מילה אמיתית</b> בעזרת המקלדת ולחצו על <b>בדיקה</b>." },
    { rows: [["ש:g", "ו:x", "ל:x", "ח:x", "ן:x"]], text: 'אות <span class="g">ירוקה</span> נמצאת במילה ובמקום הנכון.' },
    { rows: [["ש:x", "ו:y", "ל:x", "ח:y", "ן:x"]], text: 'אות <span class="y">צהובה</span> נמצאת במילה, אבל במקום אחר.' },
    { rows: [["ש:a", "ו:a", "ל:a", "ח:a", "ן:a"]], text: "אות <b>אפורה</b> לא נמצאת במילה בכלל." },
    { rows: [["ש:", "ו:", "ל:", "ח:", "ן:"]], text: "אותיות סופיות (ך ם ן ף ץ) נכתבות לבד בסוף המילה. ן ו־נ נחשבות לאותה אות." },
    { rows: [["", "", "", "", ""]], text: "נתקעתם? לחצו על <b>הנורה</b> לקבלת רמז. כל מילה שמנחשים מאריכה את הרצף." }
  ];

  function demoRows(rows) {
    return rows.map((r) => {
      return '<div class="row">' + r.map((cell) => {
        const [ch, st] = cell.split(":");
        const cls = { g: "correct", y: "present", a: "absent" }[st] || "";
        return `<div class="tile ${cls}">${ch || ""}</div>`;
      }).join("") + "</div>";
    }).join("");
  }

  function openHowTo(onDone) {
    let page = 0;
    const m = openModal(
      '<h2>איך משחקים</h2>' +
      '<div class="modal-panel"><div class="howto-stage"><div class="demo" id="demo"></div><p class="howto-text" id="howto-text"></p></div></div>' +
      '<div class="dots" id="dots"></div>' +
      '<div class="nav-row">' +
      '<button class="btn sq" id="h-prev" aria-label="הקודם"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>' +
      '<button class="btn" id="h-ok">הבנתי</button>' +
      '<button class="btn sq" id="h-next" aria-label="הבא"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      "</div>",
      { onClose: () => { store.set("seenHowTo", true); seenHowTo = true; if (onDone) onDone(); } }
    );
    const render = () => {
      const p = HOWTO[page];
      m.querySelector("#demo").innerHTML = demoRows(p.rows);
      m.querySelector("#howto-text").innerHTML = "<span>" + p.text + "</span>";
      m.querySelector("#dots").innerHTML = HOWTO.map((_, i) => `<span class="dot ${i === page ? "on" : ""}"></span>`).join("");
      m.querySelector("#h-prev").disabled = page === 0;
      m.querySelector("#h-next").disabled = page === HOWTO.length - 1;
    };
    m.querySelector("#h-prev").onclick = () => { if (page > 0) { page--; render(); } };
    m.querySelector("#h-next").onclick = () => { if (page < HOWTO.length - 1) { page++; render(); } };
    m.querySelector("#h-ok").onclick = () => closeModal();
    render();
  }

  /* סטטיסטיקה */
  function openStats() {
    const pct = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
    const max = Math.max(1, ...stats.dist);
    const lastTries = state && state.status === "won" ? state.guesses.length : 0;
    const labels = ["1", "2", "3", "4", "5", "6", "+"];
    const dist = stats.dist.map((n, i) => {
      if (i === 6 && n === 0) return "";
      const w = Math.max(8, Math.round((n / max) * 100));
      return `<div class="dist-row"><span>${labels[i]}</span><div class="dist-bar ${lastTries === i + 1 ? "hl" : ""}" style="width:${w}%">${n}</div></div>`;
    }).join("");
    openModal(
      "<h2>סטטיסטיקה</h2>" +
      '<div class="modal-panel"><div class="stat-grid">' +
      `<div><div class="stat-num">${stats.played}</div><div class="stat-lbl">מילים ששוחקו</div></div>` +
      `<div><div class="stat-num">${pct}%</div><div class="stat-lbl">הצלחה</div></div>` +
      `<div><div class="stat-num">${stats.streak}</div><div class="stat-lbl">רצף נוכחי</div></div>` +
      `<div><div class="stat-num">${stats.best}</div><div class="stat-lbl">השיא שלי</div></div>` +
      "</div>" +
      '<div class="section-title">בכמה ניסיונות ניחשתם</div>' +
      `<div class="dist" dir="rtl">${dist}</div>` +
      "</div>" +
      '<div class="modal-buttons"><button class="btn" id="st-ok">סגירה</button></div>'
    ).querySelector("#st-ok").onclick = () => closeModal();
  }

  /* הגדרות */
  function openSettings() {
    const row = (key, title, sub) =>
      `<div class="setting"><div>${title}${sub ? `<small>${sub}</small>` : ""}</div>` +
      `<button class="switch" role="switch" aria-checked="${settings[key]}" data-key="${key}" aria-label="${title}"></button></div>`;
    const m = openModal(
      "<h2>הגדרות</h2>" +
      '<div class="modal-panel">' +
      row("sound", "צלילים") +
      row("vibrate", "רטט") +
      row("hard", "מצב קשה", "חובה להשתמש באותיות שכבר נמצאו") +
      row("contrast", "צבעים בניגודיות גבוהה", "כתום וכחול במקום ירוק וצהוב") +
      "</div>" +
      '<div class="modal-buttons">' +
      '<button class="link-btn" id="s-howto">איך משחקים</button>' +
      (Native.canRate ? '<button class="link-btn" id="s-rate">דרגו אותנו בחנות</button>' : "") +
      '<button class="link-btn" id="s-privacy">מדיניות פרטיות</button>' +
      (Native.privacyOptionsRequired() ? '<button class="link-btn" id="s-consent">הגדרות פרסומות ופרטיות</button>' : "") +
      '<button class="link-btn danger" id="s-reset">איפוס כל הנתונים</button>' +
      "</div>" +
      `<div class="version">נחש את המילה, גרסה ${cfg.version}</div>`
    );
    m.querySelectorAll(".switch").forEach((sw) => {
      sw.onclick = () => {
        const k = sw.dataset.key;
        if (k === "hard" && state.status === "playing" && state.guesses.length > 0) {
          toast("אפשר לשנות מצב קשה רק בתחילת מילה");
          return;
        }
        settings[k] = !settings[k];
        sw.setAttribute("aria-checked", settings[k]);
        applySettings();
        store.set("settings", settings);
      };
    });
    m.querySelector("#s-howto").onclick = () => openHowTo();
    if (Native.canRate) m.querySelector("#s-rate").onclick = () => Native.rateApp();
    m.querySelector("#s-privacy").onclick = openPrivacy;
    const consentBtn = m.querySelector("#s-consent");
    if (consentBtn) consentBtn.onclick = () => Native.showPrivacyOptions();
    m.querySelector("#s-reset").onclick = confirmReset;
  }

  function openPrivacy() {
    const m = openModal(
      "<h2>מדיניות פרטיות</h2>" +
      `<iframe src="${cfg.privacyUrl}" title="מדיניות פרטיות" style="width:100%;height:60vh;border:0;border-radius:18px;background:#fff"></iframe>` +
      '<div class="modal-buttons"><button class="btn" id="p-ok">סגירה</button></div>',
      { onClose: openSettings }
    );
    m.querySelector("#p-ok").onclick = () => closeModal();
  }

  function confirmReset() {
    const m = openModal(
      "<h2>לאפס הכול?</h2>" +
      "<p>הרצף, השיא, הסטטיסטיקה והרמזים יימחקו. אי אפשר לבטל את הפעולה.</p>" +
      '<div class="modal-buttons"><button class="btn btn-pink" id="r-yes">כן, לאפס</button><button class="btn btn-quiet" id="r-no">ביטול</button></div>'
    );
    m.querySelector("#r-no").onclick = () => openSettings();
    m.querySelector("#r-yes").onclick = () => {
      store.clear();
      stats = defaultStats();
      settings = defaultSettings();
      wallet = { hints: cfg.startingHints, adDay: "", adCount: 0 };
      order = null;
      perm = null;
      state = newState();
      saveAll();
      applySettings();
      buildBoard();
      paintKeyboard();
      updateChips();
      closeModal(true);
      toast("הנתונים אופסו");
    };
  }

  function applySettings() {
    document.body.classList.toggle("contrast", !!settings.contrast);
  }

  /* תוצאה */
  const PRAISE = ["גאוני!", "מדהים!", "מצוין!", "כל הכבוד!", "יפה מאוד!", "בדיוק בזמן!", "הצלה ברגע האחרון!"];

  function wordTiles(word, cls) {
    return Array.from(word).map((c, i) => `<div class="tile ${cls}">${showLetter(c, i)}</div>`).join("");
  }

  function shareText() {
    const lines = state.guesses.map((g) =>
      "\u200F" + evaluate(g, state.answer).map((r) => (r === "correct" ? (settings.contrast ? "🟧" : "🟩") : r === "present" ? (settings.contrast ? "🟦" : "🟨") : "⬛")).join("")
    );
    const head = state.status === "won"
      ? `${cfg.shareTitle} 🔥 רצף ${stats.streak} · ${state.guesses.length}/${state.rows}`
      : `${cfg.shareTitle} · X/${state.rows}`;
    return head + "\n" + lines.join("\n") + "\n" + cfg.storeUrl;
  }

  async function doShare() {
    const r = await Native.share(shareText());
    if (r === "copied") toast("התוצאה הועתקה");
  }

  function openResult({ won, tries, reward }) {
    let html;
    if (won) {
      html =
        `<h2>${PRAISE[Math.min(tries, 7) - 1]}</h2>` +
        `<div class="result-word">${wordTiles(state.answer, "correct")}</div>` +
        `<div class="result-streak"><div class="chip"><span class="chip-label">רצף נוכחי</span><span class="chip-value">${stats.streak}</span></div></div>` +
        (reward ? `<div class="reward-note">רמז במתנה על ${stats.streak} מילים ברצף!</div>` : "") +
        '<div class="modal-buttons">' +
        '<button class="btn btn-green" id="res-next">למילה הבאה</button>' +
        '<button class="btn btn-quiet" id="res-share">שיתוף התוצאה</button>' +
        "</div>";
    } else {
      const canSave = cfg.allowSaveStreak && !state.saveUsed && state.status === "lost";
      html = "<h2>לא הפעם</h2>";
      if (canSave) {
        html += stats.streak > 0
          ? `<p>נגמרו הניסיונות. אפשר לשמור על רצף של <b>${stats.streak}</b> מילים עם ניסיון נוסף.</p>`
          : "<p>נגמרו הניסיונות. רוצים עוד הזדמנות?</p>";
      } else {
        html += `<p>המילה הייתה</p><div class="result-word">${wordTiles(state.answer, "absent")}</div>`;
      }
      html += '<div class="modal-buttons">';
      if (canSave) {
        html += '<button class="btn btn-pink" id="res-save"><svg width="26" height="26" viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l10.5-6.5z"/></svg><span class="btn-col"><span>ניסיון נוסף</span><small>צפייה בפרסומת</small></span></button>';
        html += '<button class="btn btn-quiet" id="res-giveup">לגלות את המילה</button>';
      } else {
        html += '<button class="btn btn-green" id="res-next">מילה חדשה</button>';
        html += '<button class="btn btn-quiet" id="res-share">שיתוף</button>';
      }
      html += "</div>";
    }
    const m = openModal(html, { closable: false });
    const on = (id, fn) => { const b = m.querySelector(id); if (b) b.onclick = fn; };
    on("#res-next", () => { closeModal(true); nextWord(); });
    on("#res-share", doShare);
    on("#res-save", saveStreakWithAd);
    on("#res-giveup", () => { state.saveUsed = true; store.set("state", state); openResult({ won: false }); });
  }

  /* רמזים */
  function openHints() {
    const known = knownPositions();
    const canReveal = known.size < WORD_LEN;
    const canElim = eliminable().length > 0;
    const has = wallet.hints > 0;
    const playing = state.status === "playing";
    const m = openModal(
      "<h2>רמזים</h2>" +
      `<div class="hint-count">${has ? `יש לך ${wallet.hints} ${wallet.hints === 1 ? "רמז" : "רמזים"}` : "נגמרו הרמזים"}</div>` +
      `<button class="hint-option" id="hi-reveal" ${has && canReveal && playing ? "" : "disabled"}>` +
      '<span class="hint-icon" style="background:var(--correct)">א</span>' +
      "<div><b>חשיפת אות</b><span>אות אחת במקומה הנכון</span></div><span class=\"hint-cost\">1 רמז</span></button>" +
      `<button class="hint-option" id="hi-elim" ${has && canElim && playing ? "" : "disabled"}>` +
      '<span class="hint-icon" style="background:var(--absent)"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span>' +
      `<div><b>ניקוי מקלדת</b><span>${cfg.eliminateCount} אותיות שלא במילה</span></div><span class="hint-cost">1 רמז</span></button>` +
      '<button class="hint-option" id="hi-ad">' +
      '<span class="hint-icon" style="background:var(--pink)"><svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l10.5-6.5z"/></svg></span>' +
      "<div><b>רמז בחינם</b><span>צפייה בפרסומת קצרה</span></div><span class=\"hint-cost\">+1</span></button>"
    );
    m.querySelector("#hi-reveal").onclick = () => useHint("reveal");
    m.querySelector("#hi-elim").onclick = () => useHint("elim");
    m.querySelector("#hi-ad").onclick = hintFromAd;
  }

  /* ---------------- כפתור חזרה של אנדרואיד ---------------- */
  window.NaheshApp = {
    /** מחזיר true אם המשחק טיפל בלחיצה, false כדי לצאת מהאפליקציה */
    onBack() {
      if (modalOpen()) {
        const overlay = modalRoot.firstChild;
        if (overlay.dataset.closable) closeModal();
        return true;
      }
      if (screen === "game") { showScreen("home"); return true; }
      return false;
    },
    onPause() { saveAll(); },
    onResume() { layout(); }
  };

  document.addEventListener("visibilitychange", () => { if (document.hidden) saveAll(); });

  /* ---------------- אתחול ---------------- */
  function startGame() {
    showScreen("game");
    buildBoard();
    paintKeyboard();
    if (state.status === "won") openResult({ won: true, tries: state.guesses.length, reward: false });
    else if (state.status === "lost") openResult({ won: false });
    else if (state.status === "done") nextWord();
    if (!seenHowTo && state.status === "playing") openHowTo();
  }

  /** מתקן שמירה ישנה או פגומה, כדי שעדכון גרסה לא ישבור משחק שמור */
  function normalizeState(s) {
    if (!s || typeof s !== "object") return null;
    if (typeof s.answer !== "string" || !ANSWERS.includes(s.answer)) return null;
    if (!Array.isArray(s.guesses)) s.guesses = [];
    s.guesses = s.guesses.filter((g) => typeof g === "string" && g.length === WORD_LEN);
    if (typeof s.current !== "string") s.current = "";
    s.current = s.current.slice(0, WORD_LEN);
    s.saveUsed = !!s.saveUsed;
    if (typeof s.rows !== "number" || s.rows < BASE_ROWS || s.rows > BASE_ROWS + 1) {
      s.rows = s.saveUsed ? BASE_ROWS + 1 : BASE_ROWS;
    }
    if (!s.revealed || typeof s.revealed !== "object") s.revealed = {};
    if (!Array.isArray(s.eliminated)) s.eliminated = [];
    const valid = ["playing", "won", "lost", "done"];
    if (valid.indexOf(s.status) === -1) s.status = "playing";
    // התאמת המצב למספר הניחושים בפועל, למקרה שהשמירה נקטעה באמצע
    const last = s.guesses[s.guesses.length - 1];
    if (last === s.answer) s.status = s.status === "done" ? "done" : "won";
    else if (s.guesses.length >= s.rows && s.status === "playing") s.status = "lost";
    else if (s.guesses.length < s.rows && (s.status === "won" || s.status === "lost")) s.status = "playing";
    return s;
  }

  function normalizeStats(st) {
    const d = defaultStats();
    Object.keys(d).forEach((k) => {
      if (k === "dist") return;
      if (typeof st[k] !== "number" || !isFinite(st[k]) || st[k] < 0) st[k] = d[k];
      else st[k] = Math.floor(st[k]);
    });
    if (!Array.isArray(st.dist) || st.dist.length !== 7) st.dist = d.dist.slice();
    st.dist = st.dist.map((n) => (typeof n === "number" && isFinite(n) && n >= 0 ? Math.floor(n) : 0));
    if (st.best < st.streak) st.best = st.streak;
    return st;
  }

  function init() {
    stats = normalizeStats(stats);
    if (typeof wallet.hints !== "number" || !isFinite(wallet.hints) || wallet.hints < 0) wallet.hints = cfg.startingHints;
    wallet.hints = Math.min(cfg.maxHints, Math.floor(wallet.hints));
    if (typeof wallet.adCount !== "number" || !isFinite(wallet.adCount) || wallet.adCount < 0) wallet.adCount = 0;

    state = normalizeState(state) || newState();
    saveAll();
    applySettings();
    buildKeyboard();
    updateChips();

    $("#btn-play").onclick = startGame;
    $("#btn-home").onclick = () => showScreen("home");
    $("#btn-stats").onclick = openStats;
    $("#btn-stats-home").onclick = openStats;
    $("#btn-settings-home").onclick = openSettings;
    $("#btn-help-home").onclick = () => openHowTo();
    $("#btn-submit").onclick = () => onKey("ENTER");
    $("#btn-hint").onclick = () => { if (state.status === "playing") openHints(); };

    showScreen("home");
  }

  init();
})();
