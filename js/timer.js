/* ============================================================
   timer.js — логика обратного отсчёта
   Считает по временным меткам (Date.now), а не по числу тиков —
   поэтому не «плывёт» и переживает перезагрузку страницы.
   Зависит от AppStorage (storage.js подключается раньше).
   ============================================================ */

const Timer = (() => {
  let durationSec = 0;    // полная длительность сессии
  let remainingSec = 0;   // остаток (актуален на паузе)
  let endAt = null;       // timestamp окончания в мс (актуален при работе)
  let running = false;
  let intervalId = null;
  let finishTimeoutId = null; // FIX 4: отложенное завершение (показ 00:00)
  let sessionId = null;       // FIX 5: id текущей сессии, общий для всех вкладок

  // Колбэки задаёт app.js
  let onTick = () => {};
  let onComplete = () => {};

  function init(callbacks) {
    if (callbacks.onTick) onTick = callbacks.onTick;
    if (callbacks.onComplete) onComplete = callbacks.onComplete;
  }

  /* --- Внутреннее --- */

  // FIX 5: уникальный id сессии — по нему вкладки дедуплицируют запись
  // статистики (одинаковый id у всех вкладок одной сессии)
  function generateSessionId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  function persist() {
    AppStorage.saveTimerState({
      durationSec,
      remainingSec,
      isRunning: running,
      endAt,
      sessionId, // FIX 5: чтобы все вкладки видели один и тот же id сессии
    });
  }

  function startInterval() {
    stopInterval();
    intervalId = setInterval(tick, 250); // 4 раза/сек — секунда не проскакивает
  }

  function stopInterval() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function tick() {
    // FIX 11: верхний clamp на durationSec — защита от перевода системных
    // часов назад (endAt - Date.now() иначе «подрастёт»). Подход на основе
    // timestamp принципиально не спасает от перевода часов вперёд/сна
    // системы (там время истечёт мгновенно) — это ограничение сохраняется.
    const left = Math.min(
      durationSec,
      Math.max(0, Math.round((endAt - Date.now()) / 1000))
    );

    // Обновляем UI только когда сменилась секунда
    if (left !== remainingSec) {
      remainingSec = left;
      persist();
      onTick(remainingSec, durationSec);
    }

    if (left <= 0) {
      // FIX 4: сначала пользователь видит «00:00» и заполненное кольцо,
      // экран завершения появляется с небольшой задержкой
      stopInterval();
      finishTimeoutId = setTimeout(finish, 400);
    }
  }

  // FIX 4: отменяем отложенное завершение (при сбросе/рестарте)
  function cancelPendingFinish() {
    if (finishTimeoutId !== null) {
      clearTimeout(finishTimeoutId);
      finishTimeoutId = null;
    }
  }

  function finish() {
    finishTimeoutId = null;
    stopInterval();
    running = false;
    AppStorage.clearTimerState();
    onComplete(durationSec);
  }

  /* --- Публичные методы --- */

  function start(seconds) {
    cancelPendingFinish(); // FIX 4
    sessionId = generateSessionId(); // FIX 5: новый id на каждую сессию
    durationSec = seconds;
    remainingSec = seconds;
    endAt = Date.now() + seconds * 1000;
    running = true;
    persist();
    onTick(remainingSec, durationSec);
    startInterval();
  }

  function pause() {
    if (!running) return;
    // FIX 15: время уже вышло и ждём отложенное finish() (окно показа 00:00) —
    // пауза здесь создала бы рассинхронизированное состояние, сессия всё
    // равно вот-вот завершится сама, поэтому просто игнорируем клик
    if (finishTimeoutId !== null) return;
    running = false;
    // Фиксируем точный остаток на момент паузы
    remainingSec = Math.max(0, Math.round((endAt - Date.now()) / 1000));
    endAt = null;
    stopInterval();
    persist();
  }

  function resume() {
    if (running || remainingSec <= 0) return;
    running = true;
    endAt = Date.now() + remainingSec * 1000;
    persist();
    startInterval();
  }

  function reset() {
    cancelPendingFinish(); // FIX 4
    stopInterval();
    running = false;
    remainingSec = 0;
    endAt = null;
    sessionId = null; // FIX 5
    AppStorage.clearTimerState();
  }

  function isRunning() {
    return running;
  }

  // FIX 5: id текущей сессии — app.js использует его для идемпотентной записи
  function getSessionId() {
    return sessionId;
  }

  /**
   * Восстановление после перезагрузки страницы.
   * Возвращает: 'running' | 'paused' | 'completed' | null (сессии не было)
   */
  function restore() {
    const state = AppStorage.loadTimerState();
    if (!state) return null;

    durationSec = state.durationSec;
    sessionId = state.sessionId || null; // FIX 5: тот же id сессии, что и в других вкладках

    if (state.isRunning) {
      // Таймер шёл — пересчитываем остаток от сохранённого endAt
      // FIX 11: тот же верхний clamp, что и в tick() — см. комментарий там
      const left = Math.min(
        durationSec,
        Math.max(0, Math.round((state.endAt - Date.now()) / 1000))
      );
      if (left <= 0) {
        // Время вышло, пока страница была закрыта
        running = false;
        AppStorage.clearTimerState();
        return 'completed';
      }
      remainingSec = left;
      endAt = state.endAt;
      running = true;
      onTick(remainingSec, durationSec);
      startInterval();
      return 'running';
    }

    // Была пауза — остаток лежит в сохранённом состоянии
    remainingSec = state.remainingSec;
    running = false;
    onTick(remainingSec, durationSec);
    return 'paused';
  }

  function getDuration() {
    return durationSec;
  }

  return {
    init,
    start,
    pause,
    resume,
    reset,
    restore,
    isRunning,
    getDuration,
    getSessionId,
  };
})();
