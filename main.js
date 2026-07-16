/* ============================================================
   main.js — процесс Electron (обёртка десктоп-приложения)
   Загружает статический PWA «Фокус» (index.html) в нативное окно.
   Код самого приложения (js/, styles/, index.html) не меняется.
   ============================================================ */

const { app, BrowserWindow } = require('electron');
const path = require('path');
// Авто-обновления: проверяет релизы на GitHub, качает и ставит при перезапуске
const { autoUpdater } = require('electron-updater');

// Нужно, чтобы браузерные уведомления Notification показывались на Windows
app.setAppUserModelId('com.focusdetox.app');

function createWindow() {
  const win = new BrowserWindow({
    width: 480,
    height: 820,
    minWidth: 360,
    minHeight: 600,
    backgroundColor: '#0c0c0e', // как theme_color — чтобы не мигало белым при старте
    icon: path.join(__dirname, 'icons', 'icon-512.png'),
    webPreferences: {
      // Приложению не нужен доступ к Node — держим песочницу закрытой
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Прячем стандартное меню (File/Edit/...) — приложению оно не нужно
  win.setMenuBarVisibility(false);

  // Грузим локальный index.html (file://). localStorage/звук/уведомления
  // работают; service worker в file:// не регистрируется — и не нужен,
  // файлы и так локальные (в app.js регистрация обёрнута в catch).
  win.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();

  // Проверяем обновления только в собранном приложении (в dev-режиме
  // конфига обновлений нет — вызов бы просто ругался в консоль).
  // checkForUpdatesAndNotify сам скачает новую версию и покажет системное
  // уведомление; установка произойдёт при следующем перезапуске.
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {
      // Нет сети / GitHub недоступен — тихо продолжаем работать на текущей версии
    });
  }

  // macOS: пересоздать окно по клику на иконку в доке, если все закрыты
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Windows/Linux: выходим, когда закрыто последнее окно
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
