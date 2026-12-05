# Quiz (Ukrainian)

This repository contains a Node.js quiz web application with a static frontend (HTML/CSS/JS) and an Express backend. Quiz attempts, answers, monitoring events, and scores are stored in PostgreSQL; completed results can be sent to Telegram.

Overview
- Frontend: quiz/wwwroot (index.html, styles.css, app.js, audio files)
- Backend: quiz/server.js (Express API for quiz attempts, answers, monitoring events, submissions, and leaderboard)
- Database: PostgreSQL, configured with `DATABASE_URL`

Quick start (local)
1. Install Node.js (LTS) and npm.
2. Open PowerShell and go to the server folder:
   cd C:\Users\dorof\source\repos\quiz\quiz
3. Configure `DATABASE_URL` with a PostgreSQL connection string, then install dependencies:
   npm install
4. Start server:
   npm start
5. Open browser: http://localhost:3000

Environment variables
- `DATABASE_URL` (required; PostgreSQL connection string)
- `DATABASE_SSL=true` when connecting to PostgreSQL over SSL
- `TELEGRAM_BOT_TOKEN` (Telegram bot token)
- `TELEGRAM_CHAT_ID` (personal chat ID for quiz result notifications)
- `TELEGRAM_GROUP_CHAT_ID` (optional group/supergroup chat ID; results are sent to both configured chat IDs)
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
- The server creates its tables and indexes on startup. Add the Render PostgreSQL internal URL to the web service's `DATABASE_URL` environment variable.
- The leaderboard shows each nickname's best score, ordered by score and then completion time. Fullscreen exits and hidden-tab events are included in the organizer's Telegram report.
- To also send quiz results to a group, add the bot to the group, allow it to send messages, and set `TELEGRAM_GROUP_CHAT_ID`. Keep `TELEGRAM_CHAT_ID` set to continue receiving results personally.
- Keep database and Telegram credentials in environment settings; never commit them.

---

# Вікторина (Українською)

Цей репозиторій містить веб-сайт вікторини на Node.js з фронтендом (HTML/CSS/JS) та Express-сервером. Спроби, відповіді, події тесту й результати зберігаються у PostgreSQL; завершені результати можуть надсилатися в Telegram.

Структура
- Фронтенд: quiz/wwwroot (index.html, styles.css, app.js, audio файли)
- Сервер: quiz/server.js (API: /api/attempts, /api/question, /api/answer, /api/events, /api/check-decrypt, /api/submit, /api/leaderboard)
- База даних: PostgreSQL, налаштовується змінною `DATABASE_URL`

Швидкий запуск локально
1. Встановіть Node.js (LTS) та npm.
2. У PowerShell перейдіть у папку сервера:
   cd C:\Users\dorof\source\repos\quiz\quiz
3. Налаштуйте `DATABASE_URL` із рядком підключення PostgreSQL та встановіть залежності:
   npm install
4. Запустіть сервер:
   npm start
5. Відкрийте браузер: http://localhost:3000

Змінні середовища
- `DATABASE_URL` (обов'язково; рядок підключення PostgreSQL)
- `DATABASE_SSL=true`, якщо підключення до PostgreSQL потребує SSL
- `TELEGRAM_BOT_TOKEN` (токен Telegram-бота)
- `TELEGRAM_CHAT_ID` (ID особистого чату для сповіщень про результати)
- `TELEGRAM_GROUP_CHAT_ID` (необов'язковий ID групи/супергрупи; результати надсилаються в обидва налаштовані чати)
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
- Сервер автоматично створює таблиці та індекси під час запуску. У Render додайте внутрішній URL PostgreSQL до змінної середовища `DATABASE_URL` веб-сервісу.
- Таблиця лідерів показує найкращий результат кожного нікнейму; при однакових балах вище буде швидший результат. Вихід із повноекранного режиму та приховування вкладки додаються до звіту організатора в Telegram.
- Щоб отримувати результати ще й у групі, додайте бота до групи, дозвольте йому надсилати повідомлення та вкажіть `TELEGRAM_GROUP_CHAT_ID`. Залиште налаштованим `TELEGRAM_CHAT_ID`, щоб і далі отримувати повідомлення особисто.
- Зберігайте доступи до бази даних і Telegram у змінних середовища, не додавайте їх у код.

---

# Deployment (Suggested)

Option A — Render / similar (quick)
- In service settings:
  - Build Command: npm --prefix quiz ci
  - Start Command: npm --prefix quiz start
  - Root directory: / (repository root)
  - Set environment variables: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_GROUP_CHAT_ID`, plus any SMTP settings used as fallback.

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
