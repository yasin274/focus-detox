/* ============================================================
   app.js — главный модуль
   Связывает UI, Timer и AppStorage: выбор длительности,
   выбор приложений, экраны, кольцевой прогресс, звук.
   ============================================================ */

const App = (() => {
  /* --- Константы --- */

  // Стандартный список отвлекающих приложений
  const DEFAULT_APPS = [
    'Instagram',
    'TikTok',
    'YouTube',
    'Telegram',
    'Twitter/X',
    'VK',
    'WhatsApp',
  ];

  // FIX 3: длина окружности вычисляется из реальной геометрии SVG
  // в init() через getTotalLength() — единый источник правды
  let ringCircumference = 0;

  // FIX 7: заголовок вкладки по умолчанию (вне активной сессии)
  const DEFAULT_TITLE = 'Фокус — трекер экранного времени';

  /* --- Элементы DOM --- */
  const el = {
    setupScreen: document.getElementById('setupScreen'),
    timerScreen: document.getElementById('timerScreen'),
    doneScreen: document.getElementById('doneScreen'),

    durationChips: document.getElementById('durationChips'),
    customMinutes: document.getElementById('customMinutes'),

    // FIX 4: цели переноса фокуса при смене экранов
    setupHeading: document.getElementById('setupHeading'),
    doneTitle: document.getElementById('doneTitle'),

    appChips: document.getElementById('appChips'),
    addAppForm: document.getElementById('addAppForm'),
    customAppInput: document.getElementById('customAppInput'),

    durationFeedback: document.getElementById('durationFeedback'),

    // POMODORO
    pomodoroToggle: document.getElementById('pomodoroToggle'),
    pomoBreaks: document.getElementById('pomoBreaks'),
    shortBreakInput: document.getElementById('shortBreakInput'),
    longBreakInput: document.getElementById('longBreakInput'),
    pomoBar: document.getElementById('pomoBar'),
    pomoPhase: document.getElementById('pomoPhase'),
    pomoDots: document.getElementById('pomoDots'),

    startBtn: document.getElementById('startBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    resetBtn: document.getElementById('resetBtn'),
    doneBtn: document.getElementById('doneBtn'),

    resetModal: document.getElementById('resetModal'),
    resetModalBackdrop: document.getElementById('resetModalBackdrop'),
    resetCancelBtn: document.getElementById('resetCancelBtn'),
    resetConfirmBtn: document.getElementById('resetConfirmBtn'),

    ringWrap: document.querySelector('.timer-ring-wrap'),
    progressRing: document.getElementById('progressRing'),
    timerDisplay: document.getElementById('timerDisplay'),
    timerStatus: document.getElementById('timerStatus'),
    timerLockedLabel: document.getElementById('timerLockedLabel'),
    timerLockedApps: document.getElementById('timerLockedApps'),

    doneText: document.getElementById('doneText'),
    soundToggle: document.getElementById('soundToggle'),
    soundPreviewBtn: document.getElementById('soundPreviewBtn'),

    notifyBanner: document.getElementById('notifyBanner'),
    notifyAllowBtn: document.getElementById('notifyAllowBtn'),
    notifyLaterBtn: document.getElementById('notifyLaterBtn'),

    statsCard: document.getElementById('statsCard'),
    statToday: document.getElementById('statToday'),
    statWeek: document.getElementById('statWeek'),
    statStreak: document.getElementById('statStreak'),
    statSessions: document.getElementById('statSessions'),
  };

  /* --- Состояние UI --- */
  let selectedMinutes = 25;                       // выбранная длительность
  let apps = { selected: [], custom: [] };        // состояние выбора приложений

  // POMODORO: настройки + рантайм-фаза активного цикла
  const CYCLES_UNTIL_LONG = 4; // длинный перерыв после каждого 4-го рабочего отрезка
  let pomodoro = {
    enabled: false,
    shortBreak: 5,   // мин
    longBreak: 15,   // мин
    phase: null,     // 'work' | 'short' | 'long' | null (обычный режим)
    cycle: 1,        // номер текущего рабочего отрезка в наборе (1..CYCLES_UNTIL_LONG)
  };

  /* ============================================================
     Экраны
     ============================================================ */

  function showScreen(screen) {
    [el.setupScreen, el.timerScreen, el.doneScreen].forEach((s) =>
      s.classList.remove('is-active')
    );
    screen.classList.add('is-active');

    // ФИКС 4: переносим фокус на осмысленный элемент нового экрана.
    // Без этого фокус остаётся на кнопке из display:none-секции и "падает"
    // на body — скринридер не объявляет ни переход, ни завершение сессии,
    // а клавиатурная навигация каждый раз начинается с начала документа.
    let focusTarget = null;
    if (screen === el.setupScreen) {
      focusTarget = el.setupHeading;
    } else if (screen === el.timerScreen) {
      focusTarget = el.timerStatus;
    } else if (screen === el.doneScreen) {
      focusTarget = el.doneTitle;
    }
    if (focusTarget) {
      // focus() на заголовке с tabindex="-1" заставляет скринридер
      // объявить его содержимое — отдельный aria-live не нужен (не дублируем)
      focusTarget.focus();
    }
  }

  /* ============================================================
     Длительность
     ============================================================ */

  function selectDuration(minutes, fromCustomInput = false) {
    selectedMinutes = minutes;
    AppStorage.saveDuration(minutes);

    // FIX 5: ввод своего времени снимает выделение со всех пресетов,
    // клик по пресету подсвечивает его и очищает кастомный инпут
    let presetMatched = false;
    el.durationChips.querySelectorAll('.chip').forEach((chip) => {
      const isMatch =
        !fromCustomInput && Number(chip.dataset.minutes) === minutes;
      chip.classList.toggle('is-selected', isMatch);
      // FIX 8: aria-pressed синхронизируем вместе с классом is-selected
      chip.setAttribute('aria-pressed', String(isMatch));
      if (isMatch) presetMatched = true;
    });

    if (presetMatched && !fromCustomInput) {
      el.customMinutes.value = '';
      showDurationFeedback(''); // FIX 7: пресет выбран — подсказка не нужна
    }
  }

  function initDuration() {
    const saved = AppStorage.loadDuration();
    selectDuration(saved);

    // Если сохранённое значение не пресет — показываем его в инпуте
    const presets = [...el.durationChips.querySelectorAll('.chip')].map((c) =>
      Number(c.dataset.minutes)
    );
    if (!presets.includes(saved)) {
      el.customMinutes.value = saved;
    }

    // Клик по пресету
    el.durationChips.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      selectDuration(Number(chip.dataset.minutes));
    });

    // Ввод своего времени
    el.customMinutes.addEventListener('input', () => {
      const raw = Number(el.customMinutes.value);
      if (!el.customMinutes.value || Number.isNaN(raw)) {
        showDurationFeedback('');
        // FIX 10 (аудит): пустое/невалидное поле не должно оставлять
        // selectedMinutes со старым значением — иначе видимое (пусто) и то,
        // что реально запустится, расходятся. Откатываемся к пресету 25,
        // и он подсвечивается (selectDuration чистит инпут сам).
        selectDuration(25);
        return;
      }

      // FIX 7: значение обрезается до 1–480, но теперь с видимой подсказкой
      const value = Math.min(480, Math.max(1, raw));
      if (raw > 480) {
        showDurationFeedback('Максимум 480 минут (8 часов)');
      } else if (raw < 1) {
        showDurationFeedback('Минимум 1 минута');
      } else {
        showDurationFeedback('');
      }
      selectDuration(value, true);
    });

    // FIX 7: при уходе с поля приводим видимое значение к допустимому
    el.customMinutes.addEventListener('blur', () => {
      const raw = Number(el.customMinutes.value);
      if (el.customMinutes.value && !Number.isNaN(raw) && (raw < 1 || raw > 480)) {
        el.customMinutes.value = Math.min(480, Math.max(1, raw));
      }
    });
  }

  // FIX 7: показать/скрыть подсказку под полем времени
  function showDurationFeedback(message) {
    el.durationFeedback.textContent = message;
    el.durationFeedback.classList.toggle('is-visible', Boolean(message));
  }

  /* ============================================================
     Приложения (чипы-переключатели + свои)
     ============================================================ */

  function renderAppChips() {
    el.appChips.innerHTML = '';
    const allApps = [...DEFAULT_APPS, ...apps.custom];

    allApps.forEach((name) => {
      const isSelected = apps.selected.includes(name);

      // Стандартные приложения — простой чип-кнопка
      if (!apps.custom.includes(name)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = name;
        chip.classList.toggle('is-selected', isSelected);
        // FIX 8: aria-pressed синхронно с is-selected — как у кастомных чипов
        chip.setAttribute('aria-pressed', String(isSelected));
        chip.addEventListener('click', () => toggleApp(name));
        el.appChips.appendChild(chip);
        return;
      }

      // UX 2/4: пользовательский чип — контейнер с двумя настоящими кнопками:
      // название (переключение) и удаление (фокус с клавиатуры, Enter/Space, 44px)
      const chip = document.createElement('div');
      chip.className = 'chip chip--custom';
      chip.classList.toggle('is-selected', isSelected);

      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'chip__label';
      label.textContent = name;
      label.setAttribute('aria-pressed', String(isSelected));
      label.addEventListener('click', () => toggleApp(name));

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'chip__remove';
      removeBtn.textContent = '✕';
      removeBtn.setAttribute('aria-label', `Удалить ${name}`);
      removeBtn.addEventListener('click', () => removeCustomApp(name));

      chip.append(label, removeBtn);
      el.appChips.appendChild(chip);
    });
  }

  function toggleApp(name) {
    if (apps.selected.includes(name)) {
      apps.selected = apps.selected.filter((a) => a !== name);
    } else {
      apps.selected.push(name);
    }
    AppStorage.saveApps(apps);
    renderAppChips();
  }

  // FIX 16b: возвращает true при успешном добавлении — вызывающий код
  // решает, очищать ли поле ввода (при дубликате текст остаётся видимым
  // рядом с подсказкой о причине)
  function addCustomApp(name) {
    const trimmed = name.trim();
    if (!trimmed) return false;

    // Дубликаты не добавляем (без учёта регистра)
    const exists = [...DEFAULT_APPS, ...apps.custom].some(
      (a) => a.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      // FIX 16b: раньше дубликат молча игнорировался — теперь показываем
      // нативную подсказку браузера у поля ввода
      el.customAppInput.setCustomValidity('Такое приложение уже есть');
      el.customAppInput.reportValidity();
      return false;
    }

    el.customAppInput.setCustomValidity(''); // FIX 16b: сброс перед успешным добавлением
    apps.custom.push(trimmed);
    apps.selected.push(trimmed); // добавленное сразу считается выбранным
    AppStorage.saveApps(apps);
    renderAppChips();
    return true;
  }

  function removeCustomApp(name) {
    apps.custom = apps.custom.filter((a) => a !== name);
    apps.selected = apps.selected.filter((a) => a !== name);
    AppStorage.saveApps(apps);
    renderAppChips();
  }

  function initApps() {
    apps = AppStorage.loadApps();
    renderAppChips();

    el.addAppForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (addCustomApp(el.customAppInput.value)) {
        el.customAppInput.value = '';
      }
    });

    // FIX 16b: подсказка о дубликате не должна залипать — сбрасываем
    // при следующем вводе
    el.customAppInput.addEventListener('input', () => {
      el.customAppInput.setCustomValidity('');
    });
  }

  /* ============================================================
     Отрисовка таймера
     ============================================================ */

  function formatTime(totalSec) {
    const s = totalSec % 60;
    // FIX 16a: от часа и выше показываем Ч:ММ:СС (иначе 480 минут — «480:00»)
    if (totalSec >= 3600) {
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    const m = Math.floor(totalSec / 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // Вызывается таймером каждую секунду
  function handleTick(remainingSec, durationSec) {
    el.timerDisplay.textContent = formatTime(remainingSec);

    // Кольцо «съедается» по мере истечения времени
    const fraction = durationSec > 0 ? remainingSec / durationSec : 0;
    el.progressRing.style.strokeDashoffset =
      ringCircumference * (1 - fraction); // FIX 3

    // FIX 4: прогресс сессии для скринридеров (0–100, доля прошедшего времени)
    el.ringWrap.setAttribute('aria-valuenow', Math.round((1 - fraction) * 100));

    // FIX 7: остаток времени в заголовке вкладки — только пока таймер идёт
    if (Timer.isRunning()) {
      const label = pomodoro.enabled && isBreakPhase() ? 'Перерыв' : 'Фокус';
      document.title = `(${formatTime(remainingSec)}) ${label}`;
    }
  }

  function renderLockedApps() {
    el.timerLockedApps.innerHTML = '';
    // UX 1: подпись «Моё обещание себе» видна только при выбранных приложениях
    el.timerLockedLabel.hidden = apps.selected.length === 0;
    if (apps.selected.length === 0) return;

    apps.selected.forEach((name) => {
      const tag = document.createElement('span');
      tag.className = 'tag';

      // FIX 4: иконка отдельным элементом — зазор задаёт flexbox gap
      const icon = document.createElement('span');
      icon.className = 'tag__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '🔒';

      const label = document.createElement('span');
      label.textContent = name;

      tag.append(icon, label);
      el.timerLockedApps.appendChild(tag);
    });
  }

  /* ============================================================
     Завершение: анимация + звук
     ============================================================ */

  // FIX 5: AudioContext создаётся один раз по жесту пользователя
  // (клик «Запустить фокус») — иначе браузер заблокирует звук
  let audioCtx = null;

  function ensureAudioContext() {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
    } catch (e) {
      // Web Audio недоступен — работаем без звука
    }
    return audioCtx;
  }

  // Простой сигнал через Web Audio API (два восходящих тона).
  // UX 3: force = true — превью по кнопке ▶, играет даже при выключенном звуке
  function playBeep(force = false) {
    if (!force && !el.soundToggle.checked) return;

    try {
      // FIX 5: переиспользуем контекст, созданный по клику
      const ctx = ensureAudioContext();
      if (!ctx) return;
      [660, 880].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02 + i * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35 + i * 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.18);
        osc.stop(ctx.currentTime + 0.5 + i * 0.18);
      });
    } catch (e) {
      // Web Audio недоступен — просто без звука
    }
  }

  // restored = true — «догоняющее» завершение при восстановлении страницы
  // (время вышло, пока вкладка была закрыта)
  function handleComplete(durationSec, { restored = false } = {}) {
    // Обычный режим (без помодоро) — прежнее поведение: запись + экран «Готово»
    if (!pomodoro.enabled || !pomodoro.phase) {
      finalizeSingleSession(durationSec, restored);
      return;
    }
    // POMODORO: завершилась фаза цикла
    if (pomodoro.phase === 'work') {
      // Считаем только рабочие отрезки (перерывы в статистику не идут)
      const minutes = Math.round(durationSec / 60);
      recordSessionOnce(Timer.getSessionId(), minutes);
      // Каждый CYCLES_UNTIL_LONG-й отрезок → длинный перерыв, иначе короткий
      const nextBreak =
        pomodoro.cycle % CYCLES_UNTIL_LONG === 0 ? 'long' : 'short';
      // Время вышло, пока вкладка была закрыта — не продолжаем цикл «в прошлом»
      if (restored) {
        endPomodoro(minutes);
        return;
      }
      notifyPhaseTransition('break', nextBreak);
      startPhase(nextBreak);
    } else {
      // Перерыв закончился → следующий рабочий отрезок
      if (pomodoro.phase === 'long') {
        pomodoro.cycle = 1; // начинается новый набор
      } else {
        pomodoro.cycle += 1; // следующий отрезок в текущем наборе
      }
      if (restored) {
        endPomodoro(null);
        return;
      }
      notifyPhaseTransition('work');
      startPhase('work');
    }
  }

  // Завершение обычной (одиночной) сессии — экран «Готово»
  function finalizeSingleSession(durationSec, restored) {
    const minutes = Math.round(durationSec / 60);

    // FIX 5 (аудит): запись сессии — атомарно и идемпотентно между вкладками
    recordSessionOnce(Timer.getSessionId(), minutes);

    el.doneText.textContent = `Ты продержался ${minutes} ${pluralMinutes(minutes)} без отвлечений.`;
    document.title = '⏰ Время вышло!'; // UX 5: заметный фолбэк в заголовке вкладки

    // FIX 9 (аудит): при восстановлении звук не играем — на загрузке нет
    // пользовательского жеста, поэтому AudioContext всё равно заблокирован,
    // а сессия завершилась в прошлом. Сигнал — сам экран завершения.
    if (!restored) {
      playBeep();
    }
    // Уведомление само молчит, если вкладка на виду; при восстановлении в
    // фоновой вкладке (document.hidden) оно всё же позовёт пользователя.
    notifyCompletion(minutes); // UX 5: браузерное уведомление
    showScreen(el.doneScreen);
  }

  /* ============================================================
     POMODORO: циклы «работа → перерыв → работа»
     ============================================================ */

  function isBreakPhase() {
    return pomodoro.phase === 'short' || pomodoro.phase === 'long';
  }

  function phaseDurationSec(phase) {
    if (phase === 'short') return pomodoro.shortBreak * 60;
    if (phase === 'long') return pomodoro.longBreak * 60;
    return selectedMinutes * 60; // 'work'
  }

  function phaseLabel() {
    if (pomodoro.phase === 'short') return 'Перерыв';
    if (pomodoro.phase === 'long') return 'Длинный перерыв';
    return 'Фокус';
  }

  // Текст статуса под кольцом с учётом текущей фазы
  function runningStatusText() {
    if (pomodoro.enabled && pomodoro.phase === 'short') return 'Перерыв — отдохни ☕';
    if (pomodoro.enabled && pomodoro.phase === 'long') return 'Длинный перерыв 🌴';
    return 'Фокус идёт…';
  }

  // Запуск фазы цикла: новый таймер + сохранение фазы + отрисовка
  function startPhase(phase) {
    pomodoro.phase = phase;
    AppStorage.savePomodoroState({ phase: pomodoro.phase, cycle: pomodoro.cycle });
    Timer.start(phaseDurationSec(phase));
    renderPhaseUI();
    setPausedUI(false);
    showScreen(el.timerScreen);
  }

  // Отрисовка фазовой полосы: название фазы, точки прогресса, цвет кольца
  function renderPhaseUI() {
    const active = pomodoro.enabled && Boolean(pomodoro.phase);
    el.pomoBar.hidden = !active;
    el.ringWrap.classList.toggle('is-break', active && isBreakPhase());
    if (!active) return;

    el.pomoPhase.textContent = phaseLabel();

    // Точки набора: заполнены — завершённые рабочие отрезки, текущий — подсвечен
    const completed = isBreakPhase() ? pomodoro.cycle : pomodoro.cycle - 1;
    el.pomoDots.innerHTML = '';
    for (let i = 1; i <= CYCLES_UNTIL_LONG; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'pomo-dot';
      if (i <= completed) dot.classList.add('is-done');
      if (pomodoro.phase === 'work' && i === pomodoro.cycle) dot.classList.add('is-current');
      el.pomoDots.appendChild(dot);
    }
  }

  // Досрочный конец помодоро (время фазы вышло, пока вкладка была закрыта):
  // не продолжаем цикл «в прошлом», просто показываем экран завершения
  function endPomodoro(workMinutes) {
    AppStorage.clearPomodoroState();
    pomodoro.phase = null;
    el.ringWrap.classList.remove('is-break');
    el.pomoBar.hidden = true;
    el.doneText.textContent =
      workMinutes != null
        ? `Помодоро на паузе. Последний фокус — ${workMinutes} ${pluralMinutes(workMinutes)}.`
        : 'Перерыв закончился. Готов продолжить, когда захочешь.';
    document.title = '⏰ Время вышло!';
    notifyCompletion(workMinutes || 0);
    showScreen(el.doneScreen);
  }

  // Сигнал о смене фазы: звук всегда (если включён), уведомление — если вкладка скрыта
  function notifyPhaseTransition(to, breakType) {
    playBeep();
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!document.hidden) return; // на виду — хватает звука и смены экрана
    const info =
      to === 'break'
        ? {
            title: 'Время перерыва ☕',
            body:
              breakType === 'long'
                ? 'Длинный перерыв — отдохни как следует.'
                : 'Короткий перерыв. Немного отдохни.',
          }
        : { title: 'Снова в фокус 🎯', body: 'Перерыв закончился — продолжаем.' };
    try {
      new Notification(info.title, { body: info.body, icon: 'icons/icon-192.png', tag: 'focus-phase' });
    } catch (e) {
      // Notification недоступен — тихо пропускаем
    }
  }

  /* FIX 5 (аудит): без синхронизации две открытые вкладки делят один
     localStorage и по завершении КАЖДАЯ пишет сессию → статистика удваивается.
     Дедуплицируем по sessionId (он общий для всех вкладок одной сессии).
     Web Lock сериализует «проверить-и-записать», поэтому даже одновременное
     завершение в двух вкладках не задвоит запись — вторая увидит, что id уже
     записан, и пропустит. renderStats() зовём всегда, чтобы обе вкладки
     показали актуальный прогресс. */
  function recordSessionOnce(sessionId, minutes) {
    const critical = () => {
      if (!AppStorage.isSessionRecorded(sessionId)) {
        AppStorage.addCompletedSession(minutes);
        AppStorage.markSessionRecorded(sessionId);
      }
      renderStats(); // UX 6: прогресс сразу после записи
    };

    if (navigator.locks && navigator.locks.request) {
      navigator.locks.request('focusDetox.record', critical);
    } else {
      // Старый браузер без Web Locks — пишем без межвкладочной атомарности
      critical();
    }
  }

  /* ============================================================
     UX 5: Браузерные уведомления
     ============================================================ */

  function initNotifications() {
    if (!('Notification' in window)) return;

    // Баннер показываем, пока пользователь не решил (и не отложил)
    const settings = AppStorage.loadSettings();
    if (Notification.permission === 'default' && !settings.notifyDismissed) {
      el.notifyBanner.hidden = false;
    }

    el.notifyAllowBtn.addEventListener('click', () => {
      el.notifyBanner.hidden = true;
      Notification.requestPermission();
    });

    el.notifyLaterBtn.addEventListener('click', () => {
      el.notifyBanner.hidden = true;
      const s = AppStorage.loadSettings();
      s.notifyDismissed = true;
      AppStorage.saveSettings(s);
    });
  }

  // Уведомление по завершении — только если вкладка не на виду
  // (пользователь и так видит экран успеха, если смотрит на неё)
  function notifyCompletion(minutes) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!document.hidden) return;

    try {
      new Notification('Фокус завершён! 🏆', {
        body: `${minutes} ${pluralMinutes(minutes)} без отвлечений. Можно вернуться.`,
        icon: 'icons/icon-192.png',
        tag: 'focus-complete', // повторные уведомления заменяют друг друга
      });
    } catch (e) {
      // Notification может быть недоступен (iOS Safari без PWA) — тихо пропускаем
    }
  }

  /* ============================================================
     UX 6: Статистика «Мой прогресс»
     ============================================================ */

  // Локальный ключ дня YYYY-MM-DD (не UTC — сессии считаются по календарю пользователя)
  function dateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatMinutes(total) {
    if (total < 60) return `${total} мин`;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m ? `${h} ч ${m} мин` : `${h} ч`;
  }

  function renderStats() {
    const sessions = AppStorage.loadStats();
    el.statsCard.hidden = sessions.length === 0;
    if (sessions.length === 0) return;

    const now = new Date();
    const todayKey = dateKey(now);

    // Начало недели: понедельник, 00:00
    const weekStart = new Date(now);
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));

    let todayMin = 0;
    let weekMin = 0;
    const daysWithSessions = new Set();

    sessions.forEach((s) => {
      const d = new Date(s.completedAt);
      daysWithSessions.add(dateKey(d));
      if (dateKey(d) === todayKey) todayMin += s.minutes;
      if (d >= weekStart) weekMin += s.minutes;
    });

    // Стрик: непрерывные дни с сессиями. Если сегодня ещё пусто —
    // считаем от вчера (сегодняшний день ещё можно «спасти»)
    let streak = 0;
    const cursor = new Date(now);
    if (!daysWithSessions.has(todayKey)) cursor.setDate(cursor.getDate() - 1);
    while (daysWithSessions.has(dateKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    el.statToday.textContent = formatMinutes(todayMin);
    el.statWeek.textContent = formatMinutes(weekMin);
    el.statStreak.textContent = streak;
    // FIX 13: «всего сессий» — из постоянного счётчика, а не длины массива
    // (массив может быть обрезан до последних 1000 записей)
    el.statSessions.textContent = AppStorage.loadStatsTotal();
  }

  // Склонение слова «минута»
  function pluralMinutes(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'минуту';
    if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'минуты';
    return 'минут';
  }

  /* ============================================================
     Управление сессией
     ============================================================ */

  function startSession() {
    ensureAudioContext(); // FIX 5: инициализация звука по жесту пользователя
    renderLockedApps();
    if (pomodoro.enabled) {
      // POMODORO: начинаем с первого рабочего отрезка, дальше — авто-цикл
      pomodoro.cycle = 1;
      startPhase('work');
    } else {
      pomodoro.phase = null;
      renderPhaseUI(); // прячет фазовую полосу и снимает is-break
      Timer.start(selectedMinutes * 60);
      setPausedUI(false);
      showScreen(el.timerScreen);
    }
  }

  function setPausedUI(paused) {
    el.pauseBtn.textContent = paused ? 'Продолжить' : 'Пауза';
    // Текст статуса учитывает фазу помодоро (фокус / перерыв)
    el.timerStatus.textContent = paused ? 'На паузе' : runningStatusText();
    el.ringWrap.classList.toggle('is-paused', paused);

    // FIX 7: на паузе возвращаем обычный заголовок вкладки
    if (paused) {
      document.title = DEFAULT_TITLE;
    }
  }

  function togglePause() {
    if (Timer.isRunning()) {
      Timer.pause();
      setPausedUI(true);
    } else {
      Timer.resume();
      setPausedUI(false);
    }
  }

  function resetSession() {
    Timer.reset();
    // POMODORO: обрываем цикл полностью
    AppStorage.clearPomodoroState();
    pomodoro.phase = null;
    el.ringWrap.classList.remove('is-break');
    el.pomoBar.hidden = true;
    document.title = DEFAULT_TITLE;
    showScreen(el.setupScreen);
  }

  /* ============================================================
     FIX 12 / FIX 14: вкладка вернулась в фокус
     ============================================================ */

  // FIX 12: заголовок-«будильник» (⏰ Время вышло!) нужен только пока
  // вкладка в фоне — если пользователь уже смотрит на экран завершения,
  // сигнал возвращаем к обычному.
  // FIX 14: заодно пересчитываем статистику — если вкладка провисела
  // открытой через полночь, «сегодня»/стрик обновятся без перезагрузки.
  function handleVisibilityChange() {
    if (document.hidden) return;
    if (el.doneScreen.classList.contains('is-active')) {
      document.title = DEFAULT_TITLE;
    }
    renderStats();
  }

  /* FIX 6: подтверждение сброса — защита от случайного тапа */
  /* FIX 7 (аудит): модалка — полноценная ловушка фокуса. Tab не выходит
     наружу, фон изолирован от скринридера через inert, фокус возвращается
     на кнопку-триггер после закрытия. */

  let elementBeforeModal = null; // куда вернуть фокус после закрытия модалки

  // Фон, который прячем от Tab и скринридера, пока модалка открыта.
  // Модалка — сосед этих блоков в .app, поэтому сама остаётся доступной.
  function backgroundNodes() {
    return [
      document.querySelector('.app-header'),
      document.querySelector('.app-main'),
    ];
  }

  // Порядок обхода Tab внутри модалки
  function modalFocusable() {
    return [el.resetCancelBtn, el.resetConfirmBtn];
  }

  // Удержание фокуса: с последнего элемента Tab уводит на первый и наоборот
  function trapModalTab(e) {
    if (e.key !== 'Tab') return;
    const items = modalFocusable();
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function openResetModal() {
    elementBeforeModal = document.activeElement; // обычно кнопка «Сбросить»
    backgroundNodes().forEach((n) => n && n.setAttribute('inert', ''));
    el.resetModal.hidden = false;
    el.resetModal.addEventListener('keydown', trapModalTab);
    el.resetCancelBtn.focus(); // фокус на безопасном действии
  }

  function closeResetModal() {
    el.resetModal.removeEventListener('keydown', trapModalTab);
    el.resetModal.hidden = true;
    backgroundNodes().forEach((n) => n && n.removeAttribute('inert'));
    // Возвращаем фокус туда, откуда открыли (если элемент ещё в DOM)
    if (elementBeforeModal && document.contains(elementBeforeModal)) {
      elementBeforeModal.focus();
    }
    elementBeforeModal = null;
  }

  function confirmReset() {
    closeResetModal();
    resetSession();
  }

  /* ============================================================
     Настройки (звук)
     ============================================================ */

  function initSettings() {
    const settings = AppStorage.loadSettings();
    el.soundToggle.checked = settings.soundOn;

    // Настройки мержим, а не перезаписываем — не теряем notifyDismissed и др.
    el.soundToggle.addEventListener('change', () => {
      const s = AppStorage.loadSettings();
      s.soundOn = el.soundToggle.checked;
      AppStorage.saveSettings(s);
    });

    // UX 3: превью звука — клик и есть жест для AudioContext
    el.soundPreviewBtn.addEventListener('click', () => {
      ensureAudioContext();
      playBeep(true);
    });
  }

  /* ============================================================
     POMODORO: инициализация переключателя и полей перерывов
     ============================================================ */

  function persistPomodoroSettings() {
    AppStorage.savePomodoroSettings({
      enabled: pomodoro.enabled,
      shortBreak: pomodoro.shortBreak,
      longBreak: pomodoro.longBreak,
    });
  }

  function initPomodoro() {
    const s = AppStorage.loadPomodoroSettings();
    pomodoro.enabled = s.enabled;
    pomodoro.shortBreak = s.shortBreak;
    pomodoro.longBreak = s.longBreak;

    el.pomodoroToggle.checked = pomodoro.enabled;
    el.shortBreakInput.value = pomodoro.shortBreak;
    el.longBreakInput.value = pomodoro.longBreak;
    el.pomoBreaks.hidden = !pomodoro.enabled;

    el.pomodoroToggle.addEventListener('change', () => {
      pomodoro.enabled = el.pomodoroToggle.checked;
      el.pomoBreaks.hidden = !pomodoro.enabled;
      persistPomodoroSettings();
    });

    // Поля перерывов: приводим к допустимому диапазону при изменении
    const bindBreak = (input, min, max, fallback, apply) => {
      input.addEventListener('change', () => {
        const raw = Number(input.value);
        const value = Number.isFinite(raw)
          ? Math.min(max, Math.max(min, Math.round(raw)))
          : fallback;
        input.value = value;
        apply(value);
        persistPomodoroSettings();
      });
    };
    bindBreak(el.shortBreakInput, 1, 60, 5, (v) => (pomodoro.shortBreak = v));
    bindBreak(el.longBreakInput, 1, 120, 15, (v) => (pomodoro.longBreak = v));
  }

  /* ============================================================
     FIX 3 (аудит): регистрация service worker — офлайн и установка PWA
     ============================================================ */

  function initServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    // Регистрируем после загрузки страницы, чтобы не задерживать первый рендер
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // SW недоступен (file://, приватный режим и т.п.) — работаем без офлайна
      });
    });
  }

  /* ============================================================
     Инициализация
     ============================================================ */

  function init() {
    // FIX 3: длина окружности — из реальной геометрии SVG.
    // Обязательно до Timer.restore(), который дергает handleTick
    ringCircumference = el.progressRing.getTotalLength();
    // FIX 6 (аудит): часть движков возвращает 0 для SVG внутри display:none
    // (#timerScreen на старте скрыт). Фолбэк на геометрию окружности 2πr,
    // радиус берём из атрибута r — он не зависит от рендера.
    if (!ringCircumference) {
      ringCircumference = 2 * Math.PI * el.progressRing.r.baseVal.value;
    }
    el.progressRing.style.strokeDasharray = ringCircumference;

    Timer.init({
      onTick: handleTick,
      onComplete: handleComplete,
    });

    initDuration();
    initApps();
    initSettings();
    initPomodoro();        // POMODORO: переключатель и поля перерывов
    initNotifications();   // UX 5
    renderStats();         // UX 6
    initServiceWorker();   // FIX 3 (аудит): офлайн и установка PWA

    el.startBtn.addEventListener('click', startSession);
    el.pauseBtn.addEventListener('click', togglePause);

    // FIX 6: сброс активной сессии — только через подтверждение;
    // кнопка «Отлично» на экране завершения сбрасывает сразу (терять нечего)
    el.resetBtn.addEventListener('click', openResetModal);
    el.doneBtn.addEventListener('click', resetSession);
    el.resetConfirmBtn.addEventListener('click', confirmReset);
    el.resetCancelBtn.addEventListener('click', closeResetModal);
    el.resetModalBackdrop.addEventListener('click', closeResetModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.resetModal.hidden) closeResetModal();
    });
    // FIX 12 / FIX 14: возврат на вкладку — сброс заголовка-будильника
    // и обновление статистики
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // POMODORO: восстанавливаем фазу ДО Timer.restore(), потому что restore()
    // сразу дёргает onTick (handleTick), а тот смотрит на pomodoro.phase —
    // иначе заголовок вкладки на миг покажет «Фокус» вместо «Перерыв».
    const pomoState = AppStorage.loadPomodoroState();
    if (pomoState) {
      pomodoro.enabled = true;
      pomodoro.phase = pomoState.phase;
      pomodoro.cycle = pomoState.cycle;
    }

    // Восстановление сессии после перезагрузки страницы
    const restored = Timer.restore();

    // Сохранённая фаза была, а живой сессии нет — подчищаем «висящую» фазу
    if (pomoState && !restored) {
      pomodoro.phase = null;
      AppStorage.clearPomodoroState();
    }

    if (restored === 'running' || restored === 'paused') {
      renderLockedApps();
      renderPhaseUI(); // POMODORO: фазовая полоса и цвет кольца (или прячет их)
      setPausedUI(restored === 'paused');
      showScreen(el.timerScreen);
    } else if (restored === 'completed') {
      // Время вышло, пока вкладка была закрыта — без звука (нет жеста)
      handleComplete(Timer.getDuration(), { restored: true });
    }
  }

  return { init };
})();

// Запуск приложения
document.addEventListener('DOMContentLoaded', App.init);
