# Quiz (Ukrainian)

This repository contains a simple Node.js quiz web application with a static frontend (HTML/CSS/JS) and a small Express backend that stores results and can send email notifications.

Overview
- Frontend: quiz/wwwroot (index.html, styles.css, app.js, audio files)
- Backend: quiz/server.js (Express API: /api/question, /api/answer, /api/check-decrypt, /api/submit)
- Data: quiz/submissions.json (saved submissions)

Quick start (local)
1. Install Node.js (LTS) and npm.
2. Open PowerShell and go to the server folder:
   cd C:\Users\dorof\source\repos\quiz\quiz
3. Install dependencies:
   npm install
4. Start server:
   npm start
5. Open browser: http://localhost:3000

Environment variables (for email delivery)
- SMTP_HOST (e.g., smtp.gmail.com)
- SMTP_PORT (e.g., 587)
- SMTP_USER (email username)
- SMTP_PASS (password or app password)
- RECEIVER_EMAIL (destination email, default: dorofeevn568@gmail.com)

Audio files
- Place audio files into quiz/wwwroot/audio with names:
  - ezio_family.mp3 (questions 6–7, module 4)
  - rogue_theme.mp3 (questions 8–9, module 4)
  - revelations_theme.mp3 (question 10 and final page)

Notes
- submissions.json is appended on each submission. For production use a database.
- Do not publish real SMTP credentials in source. Use repository secrets or environment settings on your host.

---

# Вікторина (Українською)

Цей репозиторій містить простий веб-сайт вікторини на Node.js з фронтендом (HTML/CSS/JS) та невеликим Express-сервером, що зберігає результати та може відправляти листи.

Структура
- Фронтенд: quiz/wwwroot (index.html, styles.css, app.js, audio файли)
- Сервер: quiz/server.js (API: /api/question, /api/answer, /api/check-decrypt, /api/submit)
- Дані: quiz/submissions.json (збережені відповіді)

Швидкий запуск локально
1. Встановіть Node.js (LTS) та npm.
2. У PowerShell перейдіть у папку сервера:
   cd C:\Users\dorof\source\repos\quiz\quiz
3. Встановіть залежності:
   npm install
4. Запустіть сервер:
   npm start
5. Відкрийте браузер: http://localhost:3000

Змінні середовища для відправки пошти
- SMTP_HOST (наприклад smtp.gmail.com)
- SMTP_PORT (наприклад 587)
- SMTP_USER (логін електронної пошти)
- SMTP_PASS (пароль або app password)
- RECEIVER_EMAIL (пошта отримувача, за замовчуванням dorofeevn568@gmail.com)

Аудіо файли
- Помістіть файли у quiz/wwwroot/audio з іменами:
  - ezio_family.mp3 (питання 6–7, модуль 4)
  - rogue_theme.mp3 (питання 8–9, модуль 4)
  - revelations_theme.mp3 (питання 10 та фінал)

Примітки
- submissions.json зберігає відповіді у файл. Для продакшену краще використовувати базу даних.
- Не публікуйте SMTP-облікові дані у відкритому вигляді. Використовуйте secrets на хості.

---

# Deployment (Suggested)

Option A — Render / similar (quick)
- In service settings:
  - Build Command: npm --prefix quiz ci
  - Start Command: npm --prefix quiz start
  - Root directory: / (repository root)
  - Set environment variables: PORT, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, RECEIVER_EMAIL

Option B — Heroku
- Add a Procfile in repository root (already present):
  web: npm start
- Set config vars via dashboard: PORT, SMTP_* and RECEIVER_EMAIL
- Push to Heroku remote

Option C — Docker
- Dockerfile included. Build and run:
  docker build -t quiz-app .
  docker run -e PORT=3000 -e SMTP_USER=... -e SMTP_PASS=... -p 3000:3000 quiz-app

Notes
- If your host deploys from repo root, the root package.json and Procfile ensure the quiz subfolder is installed and started automatically (postinstall runs npm --prefix quiz ci and start runs npm --prefix quiz start).
