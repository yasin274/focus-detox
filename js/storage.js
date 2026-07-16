/* ============================================================
   storage.js — обёртка над localStorage
   Единая точка чтения/записи: длительность, приложения,
   состояние таймера, настройки, статистика.
   Подключается первым, кладёт объект Storage в window.
   ============================================================ */

const AppStorage = (() => {
  // Префикс, чтобы не конфликтовать с другими приложениями на том же origin
  const PREFIX = 'focusDetox.';

  const KEYS = {
    duration: PREFIX + 'duration',       // последняя выбранная длительность (мин)
    apps: PREFIX + 'apps',               // { selected: [...], custom: [...] }
    timerState: PREFIX + 'timerState',   // активная сессия таймера
    settings: PREFIX + 'settings',       // { soundOn: bool }
    stats: PREFIX + 'stats',             // массив завершённых сессий (задел на будущее)
    statsTotal: PREFIX + 'statsTotal',   // FIX 13: постоянный счётчик — не зависит от обрезки stats
    lastSession: PREFIX + 'lastSession', // FIX 5: id последней записанной сессии (дедуп между вкладками)
    pomodoro: PREFIX + 'pomodoro',       // POMODORO: настройки { enabled, shortBreak, longBreak }
    pomodoroState: PREFIX + 'pomodoroState', // POMODORO: рантайм-фаза { phase, cycle }
  };

  /* --- Низкоуровневые помощники (JSON + защита от битых данных) --- */

  function get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      // Битый JSON — считаем, что данных нет
      return fallback;
    }
  }

  function set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // localStorage может быть недоступен (приватный режим) — молча пропускаем
    }
  }

  function remove(key) {
    localStorage.removeItem(key);
  }

  // Проверка «это обычный объект, а не массив/null/примитив» —
  // нужна, чтобы отличать { ... } от чисел/строк/массивов при валидации формы
  function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  /* --- Длительность --- */

  function saveDuration(minutes) {
    set(KEYS.duration, minutes);
  }

  function loadDuration() {
    const value = get(KEYS.duration, 25); // по умолчанию 25 минут
    // Форма битая (не конечное число) — считаем, что данных нет
    return Number.isFinite(value) ? value : 25;
  }

  /* --- Приложения (выбранные + пользовательские) --- */

  function saveApps(data) {
    // data: { selected: string[], custom: string[] }
    set(KEYS.apps, data);
  }

  function loadApps() {
    const data = get(KEYS.apps, { selected: [], custom: [] });
    if (!isPlainObject(data)) {
      return { selected: [], custom: [] };
    }
    // Гарантируем, что selected/custom всегда массивы, даже если форма частично битая
    return {
      selected: Array.isArray(data.selected) ? data.selected : [],
      custom: Array.isArray(data.custom) ? data.custom : [],
    };
  }

  /* --- Состояние таймера (для восстановления после перезагрузки) --- */

  function saveTimerState(state) {
    // state: { durationSec, remainingSec, isRunning, endAt }
    set(KEYS.timerState, state);
  }

  function loadTimerState() {
    const data = get(KEYS.timerState, null);
    // Валидное состояние обязано быть объектом с числовым durationSec —
    // иначе дальше по коду таймер упадёт на попытке его использовать
    if (!isPlainObject(data) || !Number.isFinite(data.durationSec)) {
      return null;
    }
    return data;
  }

  function clearTimerState() {
    remove(KEYS.timerState);
  }

  /* --- Настройки --- */

  function saveSettings(settings) {
    set(KEYS.settings, settings);
  }

  function loadSettings() {
    const defaults = { soundOn: true };
    const data = get(KEYS.settings, defaults);
    if (!isPlainObject(data)) {
      return { ...defaults };
    }
    // Мёрджим с дефолтом — на случай, если сохранён объект без нужных полей
    return { ...defaults, ...data };
  }

  /* --- Статистика (фундамент для следующих фич) --- */

  function addCompletedSession(minutes) {
    // FIX 13: считаем общий счётчик ДО изменения массива — если он ещё не
    // заведён (старые данные), loadStatsTotal() подставит текущую длину
    // массива, и следующая строка добавит именно эту, новую, сессию
    const total = loadStatsTotal() + 1;
    set(KEYS.statsTotal, total);

    const stats = loadStats();
    stats.push({
      minutes,
      completedAt: new Date().toISOString(),
    });

    // FIX 13: не даём массиву расти бесконечно (упрётся в квоту
    // localStorage) — храним только последние 1000 сессий. Общий счётчик
    // «всего сессий» при этом не теряется, он живёт в statsTotal отдельно
    const MAX_STORED_SESSIONS = 1000;
    if (stats.length > MAX_STORED_SESSIONS) {
      stats.splice(0, stats.length - MAX_STORED_SESSIONS);
    }
    set(KEYS.stats, stats);
  }

  function loadStats() {
    const data = get(KEYS.stats, []);
    return Array.isArray(data) ? data : [];
  }

  // FIX 13: общее число завершённых сессий за всё время, не урезается
  // при обрезке массива stats. Обратная совместимость: если счётчика ещё
  // нет (пользователь со старыми данными) — инициализируем текущей длиной
  // массива, чтобы число не обнулилось.
  function loadStatsTotal() {
    const value = get(KEYS.statsTotal, null);
    return Number.isFinite(value) ? value : loadStats().length;
  }

  /* --- FIX 5: дедупликация записи сессии между вкладками --- */

  // Все вкладки одной сессии имеют одинаковый sessionId. Первая вкладка
  // записывает сессию и помечает её id здесь; вторая видит совпадение и не
  // задваивает статистику. Вызывать под Web Lock — чтобы «проверить-и-
  // записать» было атомарным между вкладками.
  function isSessionRecorded(sessionId) {
    return sessionId != null && get(KEYS.lastSession) === sessionId;
  }

  function markSessionRecorded(sessionId) {
    set(KEYS.lastSession, sessionId);
  }

  /* --- POMODORO: настройки и рантайм-фаза --- */

  function loadPomodoroSettings() {
    const defaults = { enabled: false, shortBreak: 5, longBreak: 15 };
    const data = get(KEYS.pomodoro, defaults);
    if (!isPlainObject(data)) return { ...defaults };
    return {
      enabled: Boolean(data.enabled),
      shortBreak: Number.isFinite(data.shortBreak) ? data.shortBreak : 5,
      longBreak: Number.isFinite(data.longBreak) ? data.longBreak : 15,
    };
  }

  function savePomodoroSettings(settings) {
    set(KEYS.pomodoro, settings);
  }

  // Рантайм-фаза активного помодоро (чтобы пережить перезагрузку): { phase, cycle }
  function loadPomodoroState() {
    const data = get(KEYS.pomodoroState, null);
    if (!isPlainObject(data) || typeof data.phase !== 'string') return null;
    return { phase: data.phase, cycle: Number.isFinite(data.cycle) ? data.cycle : 1 };
  }

  function savePomodoroState(state) {
    set(KEYS.pomodoroState, state);
  }

  function clearPomodoroState() {
    remove(KEYS.pomodoroState);
  }

  // Публичный интерфейс модуля
  return {
    saveDuration,
    loadDuration,
    saveApps,
    loadApps,
    saveTimerState,
    loadTimerState,
    clearTimerState,
    saveSettings,
    loadSettings,
    addCompletedSession,
    loadStats,
    loadStatsTotal,
    isSessionRecorded,
    markSessionRecorded,
    loadPomodoroSettings,
    savePomodoroSettings,
    loadPomodoroState,
    savePomodoroState,
    clearPomodoroState,
  };
})();
