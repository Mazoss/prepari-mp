(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const params = new URLSearchParams(location.search);
  const stateKey = 'prepari_hub_v1';

  const defaults = {
    track: 'MP',
    year: localStorage.getItem('prepari_year') || '2',
    dailyGoal: 180,
    concoursDate: '',
    sessions: [],
    days: {},
    flashcards: [],
    tasks: [],
    library: [],
    formulas: [],
    customDrives: [],
    posts: [],
    notes: {},
    bookmarks: {},
    activePdf: null,
    activePdfPage: 1,
    streakBest: 0
  };

  let state = loadState();
  state.track = 'MP';

  let currentView = params.get('view') || 'dashboard';
  let driveYearFilter = 'all';
  let driveCatFilter = 'all';
  let zenMode = false;
  let lastResetSnap = null;

  function loadTimer() {
    try {
      const saved = JSON.parse(localStorage.getItem('prepari_timer_v1') || 'null');
      if (saved && typeof saved === 'object') {
        const remaining = saved.running && saved.endsAt
          ? Math.max(0, Math.ceil((saved.endsAt - Date.now()) / 1000))
          : Number(saved.remaining) || 25 * 60;
        const total = Number(saved.total) || 25 * 60;
        return {
          remaining: Math.min(remaining, total),
          total,
          interval: null,
          running: false,
          subject: saved.subject || (window.PREPARI_DATA?.[state.track]?.subjects?.[0]) || 'Révision',
          mode: saved.mode || 'Pomodoro',
          wasRunning: Boolean(saved.running)
        };
      }
    } catch {}
    return {
      remaining: 25 * 60,
      total: 25 * 60,
      interval: null,
      running: false,
      subject: (window.PREPARI_DATA?.[state.track]?.subjects?.[0]) || 'Révision',
      mode: 'Pomodoro',
      wasRunning: false
    };
  }

  let timer = loadTimer();
  let currentCard = null;
  let toastTimer = null;
  let activePdfObjectUrl = null;

  const trackInfo = () => (window.PREPARI_DATA || {})[state.track] || (window.PREPARI_DATA || {}).MP;
  const accent = () => trackInfo()?.color || '#2563eb';
  const subjects = () => trackInfo()?.subjects || ['Révision'];
  const nowKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function loadState() {
    try {
      const parsed = JSON.parse(localStorage.getItem(stateKey) || '{}');
      return { ...defaults, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    } catch {
      return { ...defaults };
    }
  }

  function save() {
    try {
      localStorage.setItem(stateKey, JSON.stringify(state));
    } catch (err) {
      console.warn('Prepari: sauvegarde impossible.', err);
    }
    updateTrackTheme();
  }

  function updateTrackTheme() {
    document.documentElement.style.setProperty('--accent', accent());
    document.documentElement.style.setProperty('--accent-soft', `${accent()}26`);
    $('#track-avatar').textContent = state.track;
    if ($('#track-select')) $('#track-select').value = state.track;
    $('#year-select').value = state.year;
    $('#year-label').textContent = state.year === '1' ? '1re année' : '2e année';
    if (!subjects().includes(timer.subject)) timer.subject = subjects()[0] || 'Révision';
  }

  function notify(message) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
  }

  function setView(view) {
    currentView = view;
    currentCard = null;
    if (view !== 'focus') zenMode = false;
    $('#app-shell')?.classList.toggle('focus-zen', zenMode && currentView === 'focus');
    $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    $('#sidebar')?.classList.remove('open');

    const titles = {
      dashboard: "Vue d'ensemble",
      drives: 'Drives & Ressources',
      focus: 'Focus & Pomodoro',
      flashcards: 'Flashcards',
      planner: 'Planning',
      library: 'Ma bibliothèque',
      pdf: 'Lecteur PDF & notes',
      achievements: 'Défis & habitudes',
      encyclopedia: 'Formules & méthodes',
      community: 'Communauté'
    };

    $('#top-title').textContent = titles[view] || view;
    $('#top-eyebrow').textContent = `TON ESPACE DE TRAVAIL · ${state.track}`;
    render();
  }

  function pageHead(title, desc, action = '') {
    return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;
  }

  function empty(title, desc) {
    return `<div class="empty"><b>${esc(title)}</b>${esc(desc)}</div>`;
  }

  function button(label, action, cls = '') {
    return `<button class="btn ${cls}" data-action="${esc(action)}">${esc(label)}</button>`;
  }

  function minutes(n) {
    const val = Math.max(0, Math.round(Number(n) || 0));
    const h = Math.floor(val / 60);
    const m = val % 60;
    return h ? `${h} h ${m} min` : `${m} min`;
  }

  function currentStreak() {
    let n = 0;
    const d = new Date();
    if (!((state.days[nowKey(d)]?.minutes || 0) > 0)) d.setDate(d.getDate() - 1);
    while ((state.days[nowKey(d)]?.minutes || 0) > 0) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function totalMinutes() {
    return state.sessions.reduce((s, x) => s + (Number(x.minutes) || 0), 0);
  }

  function subjectStats() {
    const map = {};
    state.sessions.forEach(s => {
      const subj = s.subject || 'Révision';
      map[subj] = (map[subj] || 0) + (Number(s.minutes) || 0);
    });
    return map;
  }

  function resourcesCount() {
    const info = trackInfo();
    let total = 0;
    let done = 0;
    if (!info) return { total, done };
    Object.entries(info.resources || {}).forEach(([subject, years]) => {
      const modes = years?.[state.year] || {};
      Object.entries(modes).forEach(([section, items]) => {
        const flat = window.PrepariProgress?.flattenItems ? window.PrepariProgress.flattenItems(items) : (items || []);
        flat.forEach(item => {
          total++;
          if (window.PrepariProgress?.isComplete(state.track, state.year, subject, section, item.title)) done++;
        });
      });
    });
    (info.sharedResources?.[state.year]?.['Autres ressources'] || []).forEach(item => {
      total++;
      if (window.PrepariProgress?.isComplete(state.track, state.year, 'Autres ressources', 'Autres ressources', item.title)) done++;
    });
    return { total, done };
  }

  function flashcardStrength() {
    const map = {};
    state.flashcards.filter(c => (c.reviews || 0) > 0).forEach(c => {
      map[c.subject] ??= [];
      const hard = c.hardCount || 0;
      map[c.subject].push(Math.round(100 * (1 - hard / Math.max(1, c.reviews))));
    });
    return Object.entries(map)
      .map(([subject, a]) => ({
        subject,
        score: Math.round(a.reduce((x, y) => x + y, 0) / a.length),
        count: a.length
      }))
      .filter(x => x.count >= 2)
      .sort((a, b) => a.score - b.score);
  }

  function render() {
    updateTrackTheme();
    $('#app-shell')?.classList.toggle('focus-zen', zenMode && currentView === 'focus');
    const root = $('#view-container');
    const views = {
      dashboard: renderDashboard,
      drives: renderDrives,
      focus: renderFocus,
      flashcards: renderFlashcards,
      planner: renderPlanner,
      library: renderLibrary,
      pdf: renderPdf,
      achievements: renderAchievements,
      encyclopedia: renderEncyclopedia,
      community: renderCommunity
    };
    root.innerHTML = (views[currentView] || renderDashboard)();
    if (currentView === 'focus') updateTimerDisplay();
    if (currentView === 'pdf' && state.activePdf) attachPdfFrame();
  }

  function renderDashboard() {
    const today = state.days[nowKey()]?.minutes || 0;
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      return state.days[nowKey(d)]?.minutes || 0;
    });
    const weekTotal = week.reduce((a, b) => a + b, 0);
    const stats = subjectStats();
    const r = resourcesCount();
    const weak = flashcardStrength();
    const streak = currentStreak();
    const maxWeek = Math.max(1, ...week);

    const weekBars = week.map((m, i) => {
      const dayIdx = new Date(Date.now() - (6 - i) * 86400000).getDay();
      const dayLetter = ['D', 'L', 'M', 'M', 'J', 'V', 'S'][dayIdx];
      return `<div style="flex:1;text-align:center">
        <div style="height:92px;display:flex;align-items:flex-end;background:#172338;border-radius:7px;overflow:hidden">
          <i style="display:block;width:100%;height:${Math.max(4, Math.round(m / maxWeek * 100))}%;background:var(--accent);border-radius:6px"></i>
        </div>
        <small style="display:block;color:#7f8da2;font-size:9px;margin-top:6px">${dayLetter}</small>
      </div>`;
    }).join('');

    const weakest = weak.length
      ? weak.slice(0, 3).map(x => `<div class="list-row"><div><strong>${esc(x.subject)}</strong><small>${x.count} cartes révisées · maîtrise ${x.score}%</small></div><span class="chip">À revoir</span></div>`).join('')
      : empty('Pas encore assez de données', 'Révise au moins deux cartes dans une matière pour voir tes priorités de mémorisation.');

    const countdownText = state.concoursDate
      ? `${Math.max(0, Math.ceil((new Date(state.concoursDate + 'T00:00:00') - new Date(nowKey() + 'T00:00:00')) / 86400000))} jours restants`
      : 'Configure une date pour afficher ton compte à rebours.';

    return `
      ${pageHead(`Bonjour, ${state.track}`, 'Voici ton activité et les prochaines étapes de ta préparation.', button('Planifier ma journée', 'quick-task', 'primary'))}
      <div class="grid grid-4">
        <div class="card">
          <span class="stat-icon">◷</span>
          <div class="stat-label">ÉTUDE AUJOURD'HUI</div>
          <div class="stat-value">${minutes(today)}</div>
          <div class="stat-foot">Objectif : ${minutes(state.dailyGoal)}</div>
          <div class="progress-track"><i style="width:${Math.min(100, today / Math.max(1, state.dailyGoal) * 100)}%"></i></div>
        </div>
        <div class="card">
          <span class="stat-icon">▥</span>
          <div class="stat-label">CETTE SEMAINE</div>
          <div class="stat-value">${minutes(weekTotal)}</div>
          <div class="stat-foot">Temps de concentration enregistré</div>
        </div>
        <div class="card">
          <span class="stat-icon">✦</span>
          <div class="stat-label">SÉRIE ACTUELLE</div>
          <div class="stat-value">${streak} jour${streak > 1 ? 's' : ''}</div>
          <div class="stat-foot">Record : ${Math.max(state.streakBest, streak)} jours</div>
        </div>
        <div class="card">
          <span class="stat-icon">✓</span>
          <div class="stat-label">RESSOURCES TERMINÉES</div>
          <div class="stat-value">${r.done}/${r.total}</div>
          <div class="stat-foot">Dans ${esc(state.track)} · ${state.year === '1' ? '1re' : '2e'} année</div>
          <div class="progress-track"><i style="width:${r.total ? 100 * r.done / r.total : 0}%"></i></div>
        </div>
      </div>

      <div class="grid grid-2" style="margin-top:14px">
        <section class="card">
          <h2>Activité des 7 derniers jours</h2>
          <div style="display:flex;gap:9px;align-items:flex-end;margin-top:17px">${weekBars}</div>
          <div class="stat-foot" style="margin-top:13px">Total : ${minutes(weekTotal)}</div>
        </section>
        <section class="card">
          <h2>Temps par matière</h2>
          ${Object.keys(stats).length
            ? Object.entries(stats).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, m]) => `
                <div class="subject-progress">
                  <span>${esc(s)}</span>
                  <div class="progress-track"><i style="width:${Math.max(3, m / Math.max(1, ...Object.values(stats)) * 100)}%"></i></div>
                  <b>${minutes(m)}</b>
                </div>`).join('')
            : empty('Ton suivi commence ici', 'Lance une session Focus pour voir tes statistiques par matière.')}
        </section>
      </div>

      <div class="grid grid-2" style="margin-top:14px">
        <section class="card">
          <h2>Cartes à renforcer</h2>
          <div class="list">${weakest}</div>
        </section>
        <section class="card">
          <h2>Accès rapide</h2>
          <div class="grid grid-2">
            <button class="btn" data-view="drives">⊞ Drives MP</button>
            <button class="btn" data-view="focus">◷ Écran Focus</button>
            <button class="btn" data-view="flashcards">▤ Réviser cartes</button>
            <button class="btn" data-view="encyclopedia">∑ Formules</button>
            <button class="btn" data-view="planner">▦ Voir planning</button>
          </div>
          <div class="field" style="margin-top:17px">
            <label for="concours-date">DATE DU CONCOURS / OBJECTIF</label>
            <div class="btn-row">
              <input id="concours-date" type="date" value="${esc(state.concoursDate)}" class="input">
              <button class="btn small" data-action="save-countdown">Enregistrer</button>
            </div>
            <small class="muted">${esc(countdownText)}</small>
          </div>
        </section>
      </div>

      <div class="grid grid-2" style="margin-top:14px">
        <section class="card">
          <h2>Activité récente</h2>
          <div class="list">
            ${state.sessions.slice(-5).reverse().map(s => `
              <div class="list-row">
                <div><strong>${esc(s.subject)}</strong><small>${esc(new Date(s.date).toLocaleString('fr-FR'))}</small></div>
                <span class="chip">${esc(s.minutes)} min</span>
              </div>`).join('') || empty("Pas encore d'activité", 'Tes sessions Focus récentes apparaîtront ici.')}
          </div>
        </section>
        <section class="card">
          <h2>Prochaines échéances</h2>
          <div class="list">
            ${state.tasks.filter(t => !t.done).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 5).map(t => `
              <div class="list-row">
                <div><strong>${esc(t.title)}</strong><small>${esc(t.subject)} · ${esc(t.date ? new Date(t.date + 'T12:00:00').toLocaleDateString('fr-FR') : 'Sans date')}</small></div>
                <span class="chip">${esc(t.priority)}</span>
              </div>`).join('') || empty('Aucune échéance', 'Ajoute des tâches dans ton planning pour les retrouver ici.')}
          </div>
        </section>
      </div>
    `;
  }

  function renderFocus() {
    const elapsed = Math.max(0, timer.total - timer.remaining);
    const progress = timer.total ? Math.min(100, (elapsed / timer.total) * 100) : 0;
    const todayMins = state.days[nowKey()]?.minutes || 0;

    return `
      <div class="focus-screen">
        <div class="page-head">
          <div>
            <h1>Écran Focus</h1>
            <p>Un espace dédié sans distraction pour tes blocs de révision et de concours.</p>
          </div>
          <div class="btn-row">
            ${lastResetSnap ? button('Annuler réinitialisation', 'undo-timer-reset', 'small') : ''}
            <button class="btn" data-action="toggle-zen">${zenMode ? 'Quitter plein écran' : 'Mode plein écran'}</button>
          </div>
        </div>

        <section class="focus-stage-card ${timer.running ? 'is-running' : ''}">
          <div class="focus-topbar">
            <span class="chip">${esc(state.track)} · ${esc(timer.mode)}</span>
            <span class="muted" style="font-size:11px">Aujourd'hui : <strong>${minutes(todayMins)}</strong> / ${minutes(state.dailyGoal)}</span>
          </div>

          <div class="timer-wrap">
            <div class="timer-ring" style="--timer-progress:${progress}%">
              <div class="timer-inner">
                <div class="timer-clock" id="timer-clock">${clock(timer.remaining)}</div>
                <div class="stat-foot" id="timer-state">${timer.running ? 'SESSION EN COURS' : 'PRÊT À COMMENCER'}</div>
              </div>
            </div>
            <div class="timer-context" id="timer-context">${esc(timer.subject)} · ${esc(timer.mode)}</div>

            <div class="preset-row">
              <button class="preset ${timer.total === 25 * 60 && timer.mode !== 'Pause' ? 'active' : ''}" data-action="preset-25">Pomodoro 25</button>
              <button class="preset ${timer.total === 50 * 60 && timer.mode !== 'Pause' ? 'active' : ''}" data-action="preset-50">Focus 50</button>
              <button class="preset ${timer.total === 5 * 60 && timer.mode === 'Pause' ? 'active' : ''}" data-action="preset-5">Pause 5</button>
              <button class="preset ${timer.total === 15 * 60 && timer.mode === 'Pause' ? 'active' : ''}" data-action="preset-15">Pause 15</button>
            </div>

            <div class="two-fields focus-controls-grid">
              <div class="field">
                <label for="custom-minutes">Durée (min)</label>
                <input type="number" id="custom-minutes" min="1" max="240" value="${Math.max(1, Math.round(timer.total / 60))}">
              </div>
              <div class="field">
                <label for="focus-subject">Matière</label>
                <select id="focus-subject">
                  ${subjects().map(s => `<option ${s === timer.subject ? 'selected' : ''}>${esc(s)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="btn-row" style="justify-content:center">
              <button class="btn primary" id="timer-toggle" data-action="timer-toggle">${timer.running ? 'Pause' : 'Démarrer'}</button>
              <button class="btn" data-action="timer-reset">Réinitialiser</button>
              <button class="btn" data-action="timer-custom">Appliquer</button>
            </div>
          </div>
        </section>

        <div class="grid grid-2" style="margin-top:14px">
          <section class="card">
            <h2>Objectif du jour</h2>
            <div class="grid grid-2" style="margin-bottom:10px">
              <div><div class="stat-label">AUJOURD'HUI</div><div class="stat-value">${minutes(todayMins)}</div></div>
              <div><div class="stat-label">SESSIONS</div><div class="stat-value">${state.sessions.length}</div></div>
            </div>
            <div class="field">
              <label for="daily-goal">OBJECTIF QUOTIDIEN (MINUTES)</label>
              <div class="btn-row">
                <input class="input" id="daily-goal" type="number" min="15" max="1000" value="${esc(state.dailyGoal)}" style="max-width:140px">
                <button class="btn small" data-action="save-goal">Mettre à jour</button>
              </div>
            </div>
          </section>

          <section class="card">
            <h2>Dernières sessions</h2>
            <div class="list">
              ${state.sessions.slice(-5).reverse().map(s => `
                <div class="list-row">
                  <div><strong>${esc(s.subject)}</strong><small>${esc(new Date(s.date).toLocaleString('fr-FR'))}</small></div>
                  <span class="chip">${esc(s.minutes)} min</span>
                </div>`).join('') || empty('Aucune session terminée', 'Tes sessions apparaîtront ici dès la fin d’un bloc.')}
            </div>
          </section>
        </div>
      </div>
    `;
  }

  function clock(s) {
    const safe = Math.max(0, Math.floor(Number(s) || 0));
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  function renderFlashcards() {
    const due = state.flashcards.filter(c => !c.due || c.due <= Date.now());
    const active = currentCard?.card && due.some(c => c.id === currentCard.card.id) ? currentCard.card : due[0];
    if (!active) currentCard = null;
    else if (!currentCard || currentCard.card.id !== active.id) currentCard = { card: active, flipped: false };

    return `
      ${pageHead('Flashcards', 'Mémorise activement avec la répétition espacée.', button('+ Nouvelle carte', 'new-card', 'primary'))}
      <div class="grid grid-2">
        <section class="card">
          <div class="btn-row" style="justify-content:space-between">
            <h2>Session de révision</h2>
            <span class="chip">${due.length} à réviser</span>
          </div>
          ${active ? `
            <div id="flashcard" class="flashcard" data-action="flip-card">
              <div>
                <div class="fc-label" id="fc-label">${currentCard.flipped ? 'RÉPONSE' : 'QUESTION'}</div>
                <div class="fc-text" id="fc-text">${esc(currentCard.flipped ? active.back : active.front)}</div>
                <div class="fc-hint">Clique pour retourner la carte</div>
              </div>
            </div>
            <div class="btn-row" style="justify-content:center;margin-top:12px">
              <button class="btn" data-action="rate-hard">Difficile</button>
              <button class="btn" data-action="rate-medium">Moyen</button>
              <button class="btn primary" data-action="rate-easy">Facile</button>
            </div>` : empty('Tout est à jour !', 'Ajoute des cartes ou reviens plus tard pour réviser.')}
        </section>
        <section class="card">
          <h2>Mes cartes</h2>
          <div class="field"><input class="input" id="flash-search" placeholder="Rechercher une carte…"></div>
          <div class="list" id="flash-list">${flashList(state.flashcards)}</div>
        </section>
      </div>
    `;
  }

  function flashList(cards) {
    return cards.length
      ? cards.slice().reverse().map(c => `
          <div class="list-row">
            <div><strong>${esc(c.front)}</strong><small>${esc(c.subject)} · ${esc(c.reviews || 0)} révision(s)</small></div>
            <div class="btn-row">
              <button class="btn small" data-action="edit-card" data-id="${esc(c.id)}">Modifier</button>
              <button class="btn small danger" data-action="delete-card" data-id="${esc(c.id)}">×</button>
            </div>
          </div>`).join('')
      : empty('Aucune flashcard', 'Crée tes premières cartes question / réponse.');
  }

  function renderPlanner() {
    const tasks = state.tasks.slice().sort((a, b) => (Number(a.done) - Number(b.done)) || ((a.date || '').localeCompare(b.date || '')));
    const dueSoon = tasks.filter(t => !t.done && t.date && (new Date(t.date + 'T23:59:59') - new Date()) < 7 * 86400000 && new Date(t.date + 'T00:00:00') >= new Date(nowKey() + 'T00:00:00')).length;

    return `
      ${pageHead('Planning intelligent', 'Organise tes révisions, DS, concours blancs et échéances.', button('+ Ajouter une tâche', 'new-task', 'primary'))}
      <div class="grid grid-3">
        <div class="card"><div class="stat-label">À FAIRE</div><div class="stat-value">${tasks.filter(t => !t.done).length}</div></div>
        <div class="card"><div class="stat-label">TERMINÉES</div><div class="stat-value">${tasks.filter(t => t.done).length}</div></div>
        <div class="card"><div class="stat-label">ÉCHÉANCES CETTE SEMAINE</div><div class="stat-value">${dueSoon}</div></div>
      </div>
      <section class="card" style="margin-top:14px">
        <div class="btn-row" style="justify-content:space-between">
          <h2>Mes tâches &amp; échéances</h2>
          <div class="tag-row"><span class="tag">Cours</span><span class="tag">Révision</span><span class="tag">DS / Examen</span></div>
        </div>
        <div class="list">
          ${tasks.map(t => `
            <div class="list-row">
              <div style="display:flex;align-items:center;gap:10px">
                <input type="checkbox" data-action="toggle-task" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Terminer ${esc(t.title)}">
                <div>
                  <strong style="${t.done ? 'text-decoration:line-through;opacity:.55' : ''}">${esc(t.title)}</strong>
                  <small>${esc(t.subject)} · ${esc(t.type)} · ${esc(t.date ? new Date(t.date + 'T12:00:00').toLocaleDateString('fr-FR') : 'Sans date')} · Priorité ${esc(t.priority)}</small>
                </div>
              </div>
              <button class="btn small danger" data-action="delete-task" data-id="${esc(t.id)}">Supprimer</button>
            </div>`).join('') || empty('Ton planning est libre', 'Ajoute une séance ou une échéance pour structurer ta semaine.')}
        </div>
      </section>
    `;
  }


  function allDrives() {
    const base = (trackInfo()?.drives || []).map(d => ({ ...d, isCustom: false }));
    const custom = (state.customDrives || []).map(d => ({ ...d, isCustom: true }));
    return [...custom, ...base];
  }

  function renderDrives() {
    const items = allDrives();
    const categories = ['all', ...new Set(items.map(d => d.category).filter(Boolean))];
    return `
      ${pageHead('Drives & Ressources MP', 'Centralise ici tous les liens Google Drive partagés (cours, TDs, concours et résumés).', button('+ Ajouter un Drive', 'new-drive', 'primary'))}
      <div class="drives-toolbar">
        <input class="input" id="drives-search" placeholder="Rechercher un drive, une matière, un mot-clé…">
        <div class="filter-pills" role="group" aria-label="Filtrer par année">
          <button class="filter-pill ${driveYearFilter === 'all' ? 'active' : ''}" data-action="drive-year" data-value="all">Tout</button>
          <button class="filter-pill ${driveYearFilter === '1' ? 'active' : ''}" data-action="drive-year" data-value="1">MP1</button>
          <button class="filter-pill ${driveYearFilter === '2' ? 'active' : ''}" data-action="drive-year" data-value="2">MP2</button>
        </div>
      </div>
      <div class="filter-pills" style="margin-bottom:16px" role="group" aria-label="Filtrer par catégorie">
        ${categories.map(cat => `
          <button class="filter-pill ${driveCatFilter === cat ? 'active' : ''}" data-action="drive-cat" data-value="${esc(cat)}">
            ${cat === 'all' ? 'Toutes les catégories' : esc(cat)}
          </button>`).join('')}
      </div>
      <div class="grid grid-3" id="drives-list">${drivesListHtml(filteredDrives())}</div>
      <p class="muted" style="font-size:10px;margin-top:16px">
        Astuce : pour publier un Drive pour tout le monde, ajoute-le dans le tableau <code>drives</code> de <code>data.js</code>. Les Drives ajoutés via le bouton ci-dessus sont enregistrés localement sur cet appareil.
      </p>
    `;
  }

  function filteredDrives(query = '') {
    const q = (query || ($('#drives-search')?.value || '')).toLowerCase().trim();
    return allDrives().filter(d => {
      if (driveYearFilter !== 'all' && String(d.year) !== String(driveYearFilter)) return false;
      if (driveCatFilter !== 'all' && d.category !== driveCatFilter) return false;
      if (q && !(d.title + ' ' + d.description + ' ' + d.category + ' ' + (d.source || '')).toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function drivesListHtml(items) {
    if (!items.length) {
      return empty('Aucun Drive trouvé', 'Modifie tes filtres ou ajoute un nouveau lien Google Drive.');
    }
    return items.map(d => {
      const hasUrl = d.url && d.url !== '#';
      const yearLabel = d.year === '1' ? 'MP1' : d.year === '2' ? 'MP2' : 'MP1 & MP2';
      return `
        <article class="card drive-card">
          <div class="btn-row" style="justify-content:space-between">
            <div class="tag-row">
              <span class="chip">${esc(yearLabel)}</span>
              <span class="tag">${esc(d.category || 'Général')}</span>
            </div>
            ${d.isCustom ? `<button class="btn small danger" data-action="delete-drive" data-id="${esc(d.id)}" aria-label="Supprimer">×</button>` : ''}
          </div>
          <h3 style="margin:6px 0 0">${esc(d.title)}</h3>
          <p class="muted" style="font-size:11.5px;line-height:1.45;margin:0">${esc(d.description || '')}</p>
          <div class="drive-card-footer">
            <small class="muted">${esc(d.source || 'Prepari')}${d.addedAt ? ' · ' + esc(d.addedAt) : ''}</small>
            ${hasUrl
              ? `<a class="btn small primary" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">Ouvrir sur Drive ↗</a>`
              : `<button class="btn small" disabled style="opacity:.6;cursor:default">Lien à ajouter</button>`}
          </div>
        </article>`;
    }).join('');
  }

  function renderLibrary() {
    return `
      ${pageHead('Ma bibliothèque', 'Centralise tes fichiers PDF, liens externes et ressources favorites.', `<div class="btn-row">${button('Ajouter un PDF', 'upload-pdf', 'primary')}${button('Ajouter un lien', 'new-link')}</div>`)}
      <div class="field"><input class="input" id="library-search" placeholder="Rechercher par titre, matière ou dossier…"></div>
      <div class="grid grid-3" id="library-list">${libraryList(state.library)}</div>
    `;
  }

  function libraryList(items) {
    return items.length
      ? items.map(x => `
          <article class="card">
            <div class="btn-row" style="justify-content:space-between">
              <span class="chip">${x.kind === 'file' ? 'PDF' : 'LIEN'}</span>
              <button class="btn small danger" data-action="remove-library" data-id="${esc(x.id)}">×</button>
            </div>
            <h3 style="margin-top:12px">${esc(x.title)}</h3>
            <p class="muted" style="font-size:10px">${esc(x.subject || 'Sans matière')} · ${esc(x.folder || 'Général')}</p>
            <div class="btn-row">
              ${x.kind === 'file'
                ? `<button class="btn small primary" data-action="open-pdf" data-id="${esc(x.id)}">Ouvrir</button>`
                : `<a class="btn small" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien ↗</a>`}
              <button class="btn small" data-action="favorite-library" data-id="${esc(x.id)}">${x.favorite ? '★ Favori' : '☆ Favoriser'}</button>
            </div>
          </article>`).join('')
      : empty('Bibliothèque vide', 'Ajoute un PDF ou un lien pour créer ta collection.');
  }

  function renderPdf() {
    const selected = state.activePdf ? state.library.find(x => x.id === state.activePdf) : null;
    const marks = selected ? (state.bookmarks[selected.id] || []) : [];

    return `
      ${pageHead('Lecteur PDF & notes', 'Lis tes documents et conserve tes notes personnelles au même endroit.', button('Importer un PDF', 'upload-pdf', 'primary'))}
      <div class="split">
        <section class="card">
          <h2>Documents disponibles</h2>
          <div class="list">
            ${state.library.filter(x => x.kind === 'file').map(x => `
              <div class="list-row">
                <div><strong>${esc(x.title)}</strong><small>${esc(x.subject || 'Sans matière')}</small></div>
                <button class="btn small" data-action="open-pdf" data-id="${esc(x.id)}">Lire</button>
              </div>`).join('') || empty('Aucun PDF importé', 'Importe un document depuis ta bibliothèque.')}
          </div>
        </section>
        <section class="card">
          <h2>Notes personnelles</h2>
          <div class="field">
            <label for="note-document">DOCUMENT</label>
            <select id="note-document">
              <option value="">Notes générales</option>
              ${state.library.filter(x => x.kind === 'file').map(x => `<option value="${esc(x.id)}" ${selected?.id === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pdf-notes">NOTES</label>
            <textarea id="pdf-notes" placeholder="Écris tes idées, méthodes, questions à revoir…">${esc(state.notes[selected?.id || 'general'] || '')}</textarea>
          </div>
          <button class="btn primary" data-action="save-notes">Enregistrer les notes</button>
        </section>
      </div>
      ${selected ? `
        <section class="card" style="margin-top:14px">
          <div class="btn-row" style="justify-content:space-between">
            <h2>${esc(selected.title)}</h2>
            <button class="btn small" data-action="close-pdf">Fermer</button>
          </div>
          <div class="btn-row" style="margin-bottom:10px">
            <label class="muted" style="font-size:10px" for="bookmark-page">Page</label>
            <input id="bookmark-page" class="input" type="number" min="1" value="${esc(state.activePdfPage || 1)}" style="width:85px">
            <button class="btn small" data-action="save-bookmark">Ajouter un signet</button>
          </div>
          <div class="tag-row" style="margin-bottom:10px">
            ${marks.map(m => `<button class="tag" data-action="go-bookmark" data-page="${esc(m.page)}">Page ${esc(m.page)} · ${esc(m.label || 'Signet')}</button>`).join('')}
          </div>
          <div id="pdf-viewer" class="empty">Chargement du document…</div>
        </section>` : ''}
      <p class="muted" style="font-size:10px;margin-top:12px">Le lecteur utilise l'aperçu PDF intégré du navigateur.</p>
    `;
  }

  function renderAchievements() {
    const streak = currentStreak();
    const days = Array.from({ length: 28 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (27 - i));
      const n = state.days[nowKey(d)]?.minutes || 0;
      return `<div class="streak-cell ${n >= 120 ? 'l3' : n >= 45 ? 'l2' : n > 0 ? 'l1' : ''}" title="${esc(nowKey(d))} · ${esc(n)} min"></div>`;
    }).join('');

    const total = totalMinutes();
    const badges = [
      ['Premier pas', state.sessions.length >= 1, 'Termine ta première session Focus'],
      ['5 jours de suite', streak >= 5, 'Étudie cinq jours consécutifs'],
      ['10 heures', total >= 600, 'Cumule 10 heures de concentration'],
      ['50 heures', total >= 3000, 'Cumule 50 heures de concentration'],
      ['25 cartes', state.flashcards.length >= 25, 'Crée 25 flashcards'],
      ['Explorateur', state.library.length >= 5, 'Ajoute cinq ressources à ta bibliothèque']
    ];

    const weekSessions = state.sessions.filter(s => Date.now() - new Date(s.date).getTime() < 7 * 86400000);
    const weekMins = weekSessions.reduce((n, s) => n + (Number(s.minutes) || 0), 0);
    const reviewsTotal = state.flashcards.reduce((n, c) => n + (c.reviews || 0), 0);
    const goals = [
      ['3 sessions Focus', weekSessions.length, 3],
      ['5 heures de concentration', weekMins, 300],
      ['5 cartes révisées', reviewsTotal, 5]
    ];

    return `
      ${pageHead('Défis & habitudes', 'La régularité compte davantage que les longues journées isolées.')}
      <div class="grid grid-3">
        <div class="card"><div class="stat-label">SÉRIE ACTUELLE</div><div class="stat-value">${streak} 🔥</div><div class="stat-foot">Meilleure série : ${Math.max(streak, state.streakBest)} jours</div></div>
        <div class="card"><div class="stat-label">TEMPS TOTAL</div><div class="stat-value">${minutes(total)}</div><div class="stat-foot">Depuis le début du suivi</div></div>
        <div class="card"><div class="stat-label">SESSIONS FOCUS</div><div class="stat-value">${state.sessions.length}</div><div class="stat-foot">Sessions terminées</div></div>
      </div>
      <section class="card" style="margin-top:14px">
        <h2>Ton activité · 28 derniers jours</h2>
        <div class="grid" style="grid-template-columns:repeat(14,1fr);gap:6px;margin-top:14px">${days}</div>
        <div class="stat-foot" style="margin-top:10px">Chaque case représente une journée. Plus la couleur est intense, plus le temps d'étude est élevé.</div>
      </section>
      <section class="card" style="margin-top:14px">
        <h2>Défis de la semaine</h2>
        <div class="grid grid-3">
          ${goals.map(([name, value, target]) => `
            <div class="list-row" style="display:block">
              <strong>${esc(name)}</strong>
              <div class="progress-track"><i style="width:${Math.min(100, value / target * 100)}%"></i></div>
              <small>${esc(value)}/${esc(target)} · ${value >= target ? 'Défi atteint' : 'En cours'}</small>
            </div>`).join('')}
        </div>
      </section>
      <section class="card" style="margin-top:14px">
        <h2>Badges</h2>
        <div class="grid grid-3">
          ${badges.map(([name, ok, desc]) => `
            <div class="list-row" style="opacity:${ok ? 1 : 0.52}">
              <div><strong>${ok ? '✦' : '◇'} ${esc(name)}</strong><small>${esc(desc)}</small></div>
              <span class="chip">${ok ? 'Débloqué' : 'Verrouillé'}</span>
            </div>`).join('')}
        </div>
      </section>
    `;
  }

  function renderEncyclopedia() {
    return `
      ${pageHead('Formules & méthodes', 'Construis ton propre carnet de référence, classé par matière et chapitre.', button('+ Ajouter une fiche', 'new-formula', 'primary'))}
      <div class="field"><input id="formula-search" class="input" placeholder="Rechercher une formule, un théorème, une méthode…"></div>
      <div class="grid grid-2" id="formula-list">${formulaList(state.formulas)}</div>
    `;
  }

  function formulaList(items) {
    return items.length
      ? items.map(f => `
          <article class="card">
            <div class="btn-row" style="justify-content:space-between">
              <span class="chip">${esc(f.subject)}</span>
              <div class="btn-row">
                <button class="btn small" data-action="favorite-formula" data-id="${esc(f.id)}">${f.favorite ? '★' : '☆'}</button>
                <button class="btn small" data-action="copy-formula" data-id="${esc(f.id)}">Copier</button>
                <button class="btn small danger" data-action="delete-formula" data-id="${esc(f.id)}">×</button>
              </div>
            </div>
            <h3 style="margin-top:12px">${esc(f.title)}</h3>
            <div class="formula">${esc(f.expression)}</div>
            <p class="muted" style="font-size:11px;line-height:1.5">${esc(f.explanation || '')}</p>
            <small class="muted">${esc(f.chapter || 'Sans chapitre')}</small>
          </article>`).join('')
      : empty("Ton encyclopédie est vide", 'Ajoute les formules et méthodes que tu veux retrouver rapidement.');
  }

  function renderCommunity() {
    return `
      ${pageHead('Communauté', 'Un espace de brouillon local pour préparer les échanges et organiser tes groupes.')}
      <div class="notice">Prototype local : les publications sont enregistrées uniquement sur cet appareil.</div>
      <div class="grid grid-2" style="margin-top:14px">
        <section class="card">
          <h2>Publier une question ou une idée</h2>
          <div class="field"><label for="post-type">TYPE DE PUBLICATION</label><select id="post-type"><option>Question</option><option>Groupe de révision</option><option>Partage de ressource</option><option>Discussion</option></select></div>
          <div class="field"><label for="post-subject">SUJET</label><select id="post-subject">${subjectOptions()}</select></div>
          <div class="field"><label for="post-title">TITRE</label><input id="post-title" class="input" placeholder="Ex. Besoin d'aide sur les espaces vectoriels"></div>
          <div class="field"><label for="post-body">MESSAGE</label><textarea id="post-body" placeholder="Décris ta question ou ta proposition…"></textarea></div>
          <button class="btn primary" data-action="publish-post">Enregistrer localement</button>
        </section>
        <section class="card">
          <h2>Discussions enregistrées</h2>
          <div class="list">
            ${state.posts.slice().reverse().map(p => `
              <div class="list-row">
                <div>
                  <span class="chip">${esc(p.type)} · ${esc(p.subject)}</span>
                  <strong style="display:block;margin-top:7px">${esc(p.title)}</strong>
                  <small>${esc(p.body)}</small>
                  <small>${esc((p.replies || []).length)} réponse(s)</small>
                  <div class="btn-row" style="margin-top:7px">
                    <button class="btn small" data-action="reply-post" data-id="${esc(p.id)}">Répondre</button>
                    <button class="btn small danger" data-action="delete-post" data-id="${esc(p.id)}">Supprimer</button>
                  </div>
                  ${(p.replies || []).map(r => `<small style="display:block;margin-top:7px;padding:7px;background:#111c2e;border-radius:8px">↳ ${esc(r.body)}</small>`).join('')}
                </div>
              </div>`).join('') || empty('Aucune publication', 'Les sujets que tu ajoutes apparaîtront ici.')}
          </div>
        </section>
      </div>
    `;
  }

  function closeModal() {
    $('#modal-backdrop')?.remove();
  }

  function showModal(title, body) {
    closeModal();
    const wrap = document.createElement('div');
    wrap.id = 'modal-backdrop';
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h2>${esc(title)}</h2><button class="modal-close" data-action="close-modal" aria-label="Fermer">×</button></div>${body}</div>`;
    document.body.append(wrap);
  }

  function modalForm(fields, submitLabel = 'Enregistrer') {
    return `<form id="modal-form">${fields}<div class="btn-row" style="justify-content:flex-end;margin-top:15px"><button type="button" class="btn" data-action="close-modal">Annuler</button><button class="btn primary" type="submit">${esc(submitLabel)}</button></div></form>`;
  }

  function subjectOptions(selected = '') {
    return subjects().map(s => `<option ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('');
  }

  function openCardForm(card) {
    showModal(card ? 'Modifier la flashcard' : 'Nouvelle flashcard', modalForm(`
      <div class="field"><label>MATIÈRE</label><select name="subject">${subjectOptions(card?.subject || subjects()[0])}</select></div>
      <div class="field"><label>QUESTION / RECTO</label><textarea name="front" required>${esc(card?.front || '')}</textarea></div>
      <div class="field"><label>RÉPONSE / VERSO</label><textarea name="back" required>${esc(card?.back || '')}</textarea></div>
    `, card ? 'Enregistrer' : 'Créer la carte'));

    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const data = {
        id: card?.id || uid(),
        subject: f.get('subject'),
        front: String(f.get('front') || '').trim(),
        back: String(f.get('back') || '').trim(),
        reviews: card?.reviews || 0,
        hardCount: card?.hardCount || 0,
        interval: card?.interval || 0,
        due: card?.due || Date.now()
      };
      state.flashcards = state.flashcards.filter(x => x.id !== data.id);
      state.flashcards.push(data);
      currentCard = null;
      save();
      closeModal();
      render();
      notify('Flashcard enregistrée');
    };
  }

  function openTaskForm() {
    showModal('Ajouter une tâche', modalForm(`
      <div class="field"><label>TITRE</label><input name="title" required placeholder="Réviser le chapitre 3…"></div>
      <div class="two-fields">
        <div class="field"><label>MATIÈRE</label><select name="subject">${subjectOptions(subjects()[0])}</select></div>
        <div class="field"><label>TYPE</label><select name="type"><option>Révision</option><option>Exercices</option><option>DS / Examen</option><option>Cours</option><option>Autre</option></select></div>
      </div>
      <div class="two-fields">
        <div class="field"><label>DATE</label><input name="date" type="date"></div>
        <div class="field"><label>PRIORITÉ</label><select name="priority"><option>Normale</option><option>Haute</option><option>Basse</option></select></div>
      </div>
    `));

    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      state.tasks.push({
        id: uid(),
        title: String(f.get('title') || '').trim(),
        subject: f.get('subject'),
        type: f.get('type'),
        date: f.get('date'),
        priority: f.get('priority'),
        done: false
      });
      save();
      closeModal();
      render();
      notify('Tâche ajoutée');
    };
  }

  const DB_NAME = 'PrepariFiles';
  const DB_STORE = 'pdfs';

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function putFile(id, file) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(file, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getFile(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const r = db.transaction(DB_STORE).objectStore(DB_STORE).get(id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async function deleteFile(id) {
    const db = await openDB();
    db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).delete(id);
  }
  function revokePdfUrl() {
    if (activePdfObjectUrl) {
      URL.revokeObjectURL(activePdfObjectUrl);
      activePdfObjectUrl = null;
    }
  }
  async function attachPdfFrame(page = state.activePdfPage || 1) {
    const id = state.activePdf;
    const file = await getFile(id);
    if (!file) return;
    revokePdfUrl();
    activePdfObjectUrl = URL.createObjectURL(file);
    const viewer = $('#pdf-viewer');
    if (viewer) {
      viewer.outerHTML = `<iframe id="pdf-viewer" class="pdf-frame" title="${esc(file.name)}" src="${esc(activePdfObjectUrl)}#page=${esc(page)}&toolbar=1&navpanes=1"></iframe>`;
    }
  }

  async function openPdf(id) {
    const file = await getFile(id);
    if (!file) {
      notify('Fichier introuvable sur cet appareil');
      return;
    }
    state.activePdf = id;
    state.activePdfPage = 1;
    save();
    setView('pdf');
  }

  function handleAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'new-card':
        openCardForm();
        break;
      case 'edit-card':
        openCardForm(state.flashcards.find(x => x.id === id));
        break;
      case 'delete-card':
        state.flashcards = state.flashcards.filter(x => x.id !== id);
        if (currentCard?.card?.id === id) currentCard = null;
        save();
        render();
        notify('Carte supprimée');
        break;
      case 'flip-card': {
        const due = state.flashcards.filter(c => !c.due || c.due <= Date.now());
        if (!currentCard && due[0]) currentCard = { card: due[0], flipped: false };
        if (currentCard?.card) {
          currentCard.flipped = !currentCard.flipped;
          $('#fc-text').textContent = currentCard.flipped ? currentCard.card.back : currentCard.card.front;
          $('#fc-label').textContent = currentCard.flipped ? 'RÉPONSE' : 'QUESTION';
        }
        break;
      }
      case 'rate-hard':
      case 'rate-medium':
      case 'rate-easy': {
        const due = state.flashcards.filter(c => !c.due || c.due <= Date.now());
        const card = currentCard?.card || due[0];
        if (!card) break;
        const days = action === 'rate-hard' ? 1 : action === 'rate-medium' ? 3 : Math.max(5, (card.interval || 1) * 2);
        card.interval = days;
        card.due = Date.now() + days * 86400000;
        card.reviews = (card.reviews || 0) + 1;
        if (action === 'rate-hard') card.hardCount = (card.hardCount || 0) + 1;
        currentCard = null;
        save();
        render();
        notify(`Prochaine révision dans ${days} jour(s)`);
        break;
      }
      case 'new-task':
      case 'quick-task':
        openTaskForm();
        break;
      case 'toggle-task': {
        const t = state.tasks.find(x => x.id === id);
        if (t) {
          t.done = el.checked;
          save();
          render();
        }
        break;
      }
      case 'delete-task':
        state.tasks = state.tasks.filter(x => x.id !== id);
        save();
        render();
        break;
      case 'new-drive':
        showModal('Ajouter un Drive', modalForm(`
          <div class="field"><label>TITRE DU DRIVE</label><input name="title" required placeholder="Ex. Drive Physique MP2 — Cours & TD"></div>
          <div class="field"><label>LIEN GOOGLE DRIVE</label><input name="url" type="url" required placeholder="https://drive.google.com/drive/folders/…"></div>
          <div class="two-fields">
            <div class="field"><label>ANNÉE</label><select name="year"><option value="1">MP1 (1re année)</option><option value="2" selected>MP2 (2e année)</option><option value="all">MP1 & MP2</option></select></div>
            <div class="field"><label>CATÉGORIE</label><input name="category" value="Concours" placeholder="Maths I, Physique, Concours…"></div>
          </div>
          <div class="field"><label>DESCRIPTION</label><textarea name="description" placeholder="Contenu du dossier…"></textarea></div>
        `, 'Ajouter le Drive'));
        $('#modal-form').onsubmit = e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          let parsed;
          try { parsed = new URL(String(f.get('url') || '')); } catch { notify('URL invalide'); return; }
          if (!['http:', 'https:'].includes(parsed.protocol)) { notify('Seuls les liens HTTP/HTTPS sont acceptés'); return; }
          state.customDrives ??= [];
          state.customDrives.push({
            id: uid(),
            title: String(f.get('title') || '').trim(),
            url: parsed.href,
            year: String(f.get('year') || '2'),
            category: String(f.get('category') || 'Général').trim() || 'Général',
            description: String(f.get('description') || '').trim(),
            source: 'Local',
            addedAt: new Date().toISOString().slice(0, 7)
          });
          save();
          closeModal();
          render();
          notify('Drive ajouté localement');
        };
        break;
      case 'delete-drive':
        state.customDrives = (state.customDrives || []).filter(d => d.id !== id);
        save();
        render();
        notify('Drive supprimé');
        break;
      case 'drive-year':
        driveYearFilter = el.dataset.value || 'all';
        render();
        break;
      case 'drive-cat':
        driveCatFilter = el.dataset.value || 'all';
        render();
        break;
      case 'new-link':
        showModal('Ajouter un lien', modalForm(`
          <div class="field"><label>TITRE</label><input name="title" required></div>
          <div class="field"><label>URL</label><input name="url" type="url" required placeholder="https://…"></div>
          <div class="field"><label>MATIÈRE</label><select name="subject">${subjectOptions(subjects()[0])}</select></div>
          <div class="field"><label>DOSSIER</label><input name="folder" value="Général"></div>
        `));
        $('#modal-form').onsubmit = e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          let parsed;
          try {
            parsed = new URL(String(f.get('url') || ''));
          } catch {
            notify('URL invalide');
            return;
          }
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            notify('Seuls les liens HTTP et HTTPS sont acceptés');
            return;
          }
          state.library.push({
            id: uid(),
            kind: 'link',
            title: String(f.get('title') || '').trim(),
            url: parsed.href,
            subject: f.get('subject'),
            folder: String(f.get('folder') || 'Général').trim() || 'Général',
            favorite: false
          });
          save();
          closeModal();
          render();
        };
        break;
      case 'upload-pdf':
        $('#hidden-file')?.click();
        break;
      case 'remove-library': {
        const item = state.library.find(x => x.id === id);
        if (item?.kind === 'file') deleteFile(id);
        state.library = state.library.filter(x => x.id !== id);
        if (state.activePdf === id) state.activePdf = null;
        save();
        render();
        notify('Ressource supprimée');
        break;
      }
      case 'favorite-library': {
        const x = state.library.find(item => item.id === id);
        if (x) x.favorite = !x.favorite;
        save();
        render();
        break;
      }
      case 'open-pdf':
        openPdf(id);
        break;
      case 'close-pdf':
        revokePdfUrl();
        state.activePdf = null;
        save();
        render();
        break;
      case 'save-bookmark': {
        const doc = $('#note-document')?.value || state.activePdf;
        const page = Math.max(1, Number($('#bookmark-page')?.value) || 1);
        if (!doc) {
          notify('Sélectionne un PDF');
          break;
        }
        state.bookmarks[doc] ??= [];
        if (!state.bookmarks[doc].some(x => x.page === page)) state.bookmarks[doc].push({ page, label: 'Signet' });
        state.activePdfPage = page;
        save();
        render();
        notify(`Signet ajouté · page ${page}`);
        break;
      }
      case 'go-bookmark':
        state.activePdfPage = Math.max(1, Number(el.dataset.page) || 1);
        save();
        attachPdfFrame(state.activePdfPage);
        break;
      case 'save-notes': {
        const docId = $('#note-document')?.value || 'general';
        state.notes[docId] = $('#pdf-notes')?.value || '';
        save();
        notify('Notes enregistrées');
        break;
      }
      case 'new-formula':
        showModal('Ajouter une fiche', modalForm(`
          <div class="field"><label>TITRE</label><input name="title" required placeholder="Théorème de…"></div>
          <div class="field"><label>MATIÈRE</label><select name="subject">${subjectOptions(subjects()[0])}</select></div>
          <div class="field"><label>CHAPITRE / THÈME</label><input name="chapter"></div>
          <div class="field"><label>FORMULE / EXPRESSION (texte ou notation LaTeX)</label><textarea name="expression" required></textarea></div>
          <div class="field"><label>EXPLICATION / CONDITIONS</label><textarea name="explanation"></textarea></div>
        `));
        $('#modal-form').onsubmit = e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          state.formulas.push({
            id: uid(),
            title: String(f.get('title') || '').trim(),
            subject: f.get('subject'),
            chapter: String(f.get('chapter') || '').trim(),
            expression: String(f.get('expression') || '').trim(),
            explanation: String(f.get('explanation') || '').trim(),
            favorite: false
          });
          save();
          closeModal();
          render();
        };
        break;
      case 'delete-formula':
        state.formulas = state.formulas.filter(x => x.id !== id);
        save();
        render();
        break;
      case 'favorite-formula': {
        const f = state.formulas.find(x => x.id === id);
        if (f) f.favorite = !f.favorite;
        save();
        render();
        break;
      }
      case 'copy-formula': {
        const f = state.formulas.find(x => x.id === id);
        if (f) {
          navigator.clipboard?.writeText(f.expression)
            .then(() => notify('Formule copiée'))
            .catch(() => notify('Copie non disponible'));
        }
        break;
      }
      case 'publish-post': {
        const type = $('#post-type')?.value || 'Question';
        const subject = $('#post-subject')?.value || subjects()[0];
        const title = $('#post-title')?.value.trim() || '';
        const body = $('#post-body')?.value.trim() || '';
        if (!title || !body) {
          notify('Complète le titre et le message');
          break;
        }
        state.posts.push({ id: uid(), type, subject, title, body, date: new Date().toISOString(), replies: [] });
        save();
        render();
        notify('Publication enregistrée sur cet appareil');
        break;
      }
      case 'reply-post': {
        const post = state.posts.find(x => x.id === id);
        if (!post) break;
        showModal('Répondre à la discussion', modalForm(`
          <div class="field"><label>RÉPONSE</label><textarea name="reply" required placeholder="Écris ta réponse…"></textarea></div>
        `, 'Publier la réponse'));
        $('#modal-form').onsubmit = e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          post.replies ??= [];
          post.replies.push({ body: String(f.get('reply') || '').trim(), date: new Date().toISOString() });
          save();
          closeModal();
          render();
        };
        break;
      }
      case 'delete-post':
        state.posts = state.posts.filter(x => x.id !== id);
        save();
        render();
        break;
      case 'save-countdown':
        state.concoursDate = $('#concours-date')?.value || '';
        save();
        render();
        notify('Date enregistrée');
        break;
      case 'save-goal':
        state.dailyGoal = Math.max(15, Number($('#daily-goal')?.value) || 180);
        save();
        render();
        notify('Objectif mis à jour');
        break;
      case 'toggle-zen':
        zenMode = !zenMode;
        render();
        break;
      case 'timer-toggle':
        toggleTimer();
        break;
      case 'timer-reset':
        resetTimer();
        break;
      case 'undo-timer-reset':
        undoResetTimer();
        break;
      case 'timer-custom': {
        const m = Math.min(240, Math.max(1, Number($('#custom-minutes')?.value) || 25));
        setTimer(m);
        break;
      }
      case 'preset-25':
        setTimer(25, 'Pomodoro');
        break;
      case 'preset-50':
        setTimer(50, 'Focus');
        break;
      case 'preset-5':
        setTimer(5, 'Pause');
        break;
      case 'preset-15':
        setTimer(15, 'Pause');
        break;
      case 'close-modal':
        closeModal();
        break;
    }
  }

  function setTimer(min, modeLabel) {
    if (timer.interval) clearInterval(timer.interval);
    timer.interval = null;
    timer.endsAt = null;
    timer.total = timer.remaining = min * 60;
    timer.running = false;
    timer.mode = modeLabel || (min === 5 || min === 15 ? 'Pause' : 'Pomodoro');
    lastResetSnap = null;
    persistTimer();
    render();
  }

  function updateTimerDisplay() {
    const el = $('#timer-clock');
    if (el) el.textContent = clock(timer.remaining);
    const stateEl = $('#timer-state');
    if (stateEl) stateEl.textContent = timer.running ? 'SESSION EN COURS' : 'PRÊT À COMMENCER';
    const ctxEl = $('#timer-context');
    if (ctxEl) ctxEl.textContent = `${timer.subject} · ${timer.mode}`;
    const ring = $('.timer-ring');
    if (ring) {
      const pct = timer.total ? Math.min(100, Math.max(0, ((timer.total - timer.remaining) / timer.total) * 100)) : 0;
      ring.style.setProperty('--timer-progress', `${pct}%`);
    }
    const btn = $('#timer-toggle');
    if (btn) btn.textContent = timer.running ? 'Pause' : 'Démarrer';
    $('.focus-stage-card')?.classList.toggle('is-running', Boolean(timer.running));
  }

  function persistTimer() {
    localStorage.setItem('prepari_timer_v1', JSON.stringify({
      remaining: timer.remaining,
      total: timer.total,
      subject: timer.subject,
      mode: timer.mode,
      running: timer.running,
      endsAt: timer.endsAt || null
    }));
  }

  function timerTick() {
    timer.remaining = Math.max(0, Math.ceil((timer.endsAt - Date.now()) / 1000));
    updateTimerDisplay();
    if (timer.remaining <= 0) {
      clearInterval(timer.interval);
      timer.interval = null;
      timer.running = false;
      const mins = Math.max(1, Math.round(timer.total / 60));
      if (timer.mode !== 'Pause') recordSession(mins, timer.subject);
      localStorage.removeItem('prepari_timer_v1');
      notify(timer.mode === 'Pause' ? 'Pause terminée. Reprends quand tu es prêt.' : 'Session terminée ! Bien joué.');
      if (currentView === 'focus') render();
      else updateTimerDisplay();
    }
  }

  function toggleTimer() {
    if (timer.running) {
      timerTick();
      if (timer.remaining <= 0) return;
      clearInterval(timer.interval);
      timer.interval = null;
      timer.running = false;
      timer.endsAt = null;
      persistTimer();
      updateTimerDisplay();
      return;
    }
    if (timer.remaining <= 0) timer.remaining = timer.total;
    timer.subject = $('#focus-subject')?.value || timer.subject;
    lastResetSnap = null;
    timer.running = true;
    timer.endsAt = Date.now() + timer.remaining * 1000;
    persistTimer();
    clearInterval(timer.interval);
    timer.interval = setInterval(timerTick, 250);
    updateTimerDisplay();
  }

  function resetTimer() {
    lastResetSnap = {
      remaining: timer.remaining,
      total: timer.total,
      subject: timer.subject,
      mode: timer.mode,
      wasRunning: Boolean(timer.running),
      endsAt: timer.endsAt
    };
    if (timer.interval) clearInterval(timer.interval);
    timer.interval = null;
    timer.running = false;
    timer.endsAt = null;
    timer.remaining = timer.total;
    localStorage.removeItem('prepari_timer_v1');
    if (currentView === 'focus') render();
    else updateTimerDisplay();
    notify('Minuteur réinitialisé');
  }

  function undoResetTimer() {
    if (!lastResetSnap) return;
    const snap = lastResetSnap;
    lastResetSnap = null;
    timer.remaining = snap.remaining;
    timer.total = snap.total;
    timer.subject = snap.subject;
    timer.mode = snap.mode;
    if (snap.wasRunning) {
      timer.running = true;
      timer.endsAt = snap.endsAt && snap.endsAt > Date.now() ? snap.endsAt : Date.now() + timer.remaining * 1000;
      persistTimer();
      clearInterval(timer.interval);
      timer.interval = setInterval(timerTick, 250);
    } else {
      timer.running = false;
      timer.endsAt = null;
      persistTimer();
    }
    render();
    notify('Réinitialisation annulée');
  }

  function resumeTimerIfNeeded() {
    if (!timer.wasRunning) return;
    timer.wasRunning = false;
    if (timer.remaining <= 0) {
      const mins = Math.max(1, Math.round(timer.total / 60));
      if (timer.mode !== 'Pause') recordSession(mins, timer.subject);
      localStorage.removeItem('prepari_timer_v1');
      timer.remaining = 0;
      notify('Ta session de concentration est terminée.');
      if (currentView === 'focus') render();
      return;
    }
    timer.running = true;
    timer.endsAt = Date.now() + timer.remaining * 1000;
    persistTimer();
    clearInterval(timer.interval);
    timer.interval = setInterval(timerTick, 250);
    updateTimerDisplay();
  }

  function recordSession(mins, subject) {
    const key = nowKey();
    state.sessions.push({ id: uid(), minutes: mins, subject, date: new Date().toISOString() });
    state.days[key] ??= { minutes: 0 };
    state.days[key].minutes += mins;
    state.streakBest = Math.max(state.streakBest, currentStreak());
    save();
  }

  function handleFileUpload(file) {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      notify('Choisis un fichier PDF');
      return;
    }
    const id = uid();
    putFile(id, file).then(() => {
      state.library.push({
        id,
        kind: 'file',
        title: file.name.replace(/\.pdf$/i, ''),
        subject: subjects()[0] || 'Général',
        folder: 'Importés',
        favorite: false
      });
      save();
      render();
      notify('PDF ajouté à ta bibliothèque');
    }).catch(() => notify('Impossible de stocker ce PDF dans le navigateur'));
  }

  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-view]');
    if (nav) {
      setView(nav.dataset.view);
      return;
    }
    const act = e.target.closest('[data-action]');
    if (act) handleAction(act.dataset.action, act);
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if ($('#modal-backdrop')) closeModal();
      else if (zenMode && currentView === 'focus') {
        zenMode = false;
        render();
      }
    }
  });

  $('#mobile-menu')?.addEventListener('click', () => $('#sidebar')?.classList.toggle('open'));
  $('#track-select')?.addEventListener('change', e => {
    state.track = e.target.value;
    const u = new URL(location.href);
    u.searchParams.set('track', state.track);
    history.replaceState(null, '', u);
    save();
    setView(currentView);
  });
  $('#year-select')?.addEventListener('change', e => {
    state.year = e.target.value;
    localStorage.setItem('prepari_year', state.year);
    save();
    render();
  });
  $('#hidden-file')?.addEventListener('change', e => {
    handleFileUpload(e.target.files[0]);
    e.target.value = '';
  });

  document.addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    if (e.target.id === 'flash-search') {
      $('#flash-list').innerHTML = flashList(state.flashcards.filter(c => (c.front + ' ' + c.back + ' ' + c.subject).toLowerCase().includes(q)));
    }
    if (e.target.id === 'drives-search') {
      $('#drives-list').innerHTML = drivesListHtml(filteredDrives(e.target.value));
    }
    if (e.target.id === 'library-search') {
      $('#library-list').innerHTML = libraryList(state.library.filter(x => JSON.stringify(x).toLowerCase().includes(q)));
    }
    if (e.target.id === 'formula-search') {
      $('#formula-list').innerHTML = formulaList(state.formulas.filter(x => JSON.stringify(x).toLowerCase().includes(q)));
    }
  });

  updateTrackTheme();
  setView(['dashboard','drives','focus','flashcards','encyclopedia','planner','library','pdf','achievements','community'].includes(currentView) ? currentView : 'dashboard');
  resumeTimerIfNeeded();
})();
