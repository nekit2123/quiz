// Express server for the quiz, PostgreSQL persistence, and result notifications.
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const { Resend } = require('resend');

const app = express();
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'wwwroot')));
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? true : undefined
});

// Serve SVG favicon when the browser requests /favicon.ico to avoid 404
app.get('/favicon.ico', (req, res) => {
  res.sendFile(path.join(__dirname, 'wwwroot', 'favicon.svg'));
});

async function initializeDatabase(){
  if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id UUID PRIMARY KEY,
      tg_id TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      total INTEGER,
      by_module JSONB,
      duration_ms BIGINT
    );
    CREATE TABLE IF NOT EXISTS quiz_answers (
      attempt_id UUID NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      module INTEGER NOT NULL,
      question_index INTEGER NOT NULL,
      choice TEXT NOT NULL,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (attempt_id, module, question_index)
    );
    CREATE TABLE IF NOT EXISTS quiz_events (
      id BIGSERIAL PRIMARY KEY,
      attempt_id UUID NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL CHECK (event_type IN ('fullscreen_exit', 'tab_hidden')),
      module INTEGER NOT NULL,
      question_index INTEGER NOT NULL,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS quiz_attempts_leaderboard_idx
      ON quiz_attempts (total DESC, duration_ms ASC, completed_at ASC)
      WHERE completed_at IS NOT NULL;
    CREATE INDEX IF NOT EXISTS quiz_events_attempt_idx
      ON quiz_events (attempt_id, occurred_at);
  `);
}

// Правильні відповіді на сервері (щоб користувачі їх не бачили)
const ANSWERS = {
  1: {1:'B',2:'A',3:'V',4:'B',5:'V',6:'B',7:'A',8:'B',9:'A',10:'A'},
  2: {1:'B',2:'A',3:'A',4:'A',5:'B',6:'B',7:'A',8:'B',9:'B',10:'V'},
  3: {1:'B',2:'A',3:'B',4:'B',5:'B',6:'A',7:'B',8:'B',9:'B',10:'A'},
  4: {1:'A',2:'A',3:'A',4:'A',5:'A',6:'A',7:'A',8:'B',9:'A',10:'A'}
};

// Відправник листа - отримаємо конфіг з env
const RECEIVER = process.env.RECEIVER_EMAIL || 'dorofeevn568@gmail.com';
const RESEND_API_KEY = process.env.RESEND_API_KEY || process.env.SEND_RESEND_API_KEY || null;
const RESEND_FROM = process.env.RESEND_FROM || 'onboarding@resend.dev';
const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = process.env.SMTP_PORT || 587;
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;

let transporter = null;
let resendClient = null;

// Создаём транспортёр динамически и пробуем несколько конфигураций (порт 587 с STARTTLS, затем 465 TLS).
async function getSmtpTransporter(){
  if(transporter) return transporter;
  if(!(SMTP_HOST && SMTP_USER && SMTP_PASS)) return null;

  const tryCreate = async (opts) => {
    try{
      const t = nodemailer.createTransport(opts);
      // verify с таймаутом
      await t.verify();
      return t;
    }catch(err){
      console.error('transporter verify error', err && err.message || err);
      return null;
    }
  };

  // Попытка 1: стандартный 587, STARTTLS
  const portNum = Number(SMTP_PORT) || 587;
  const opts1 = {
    host: SMTP_HOST,
    port: portNum,
    secure: portNum===465, // если порт 465 — используем TLS
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    requireTLS: true,
    tls: { rejectUnauthorized: false },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 20000
  };

  transporter = await tryCreate(opts1);
  if(transporter) return transporter;

  // Если первая попытка не прошла и это gmail, попробуем порт 465 с secure=true
  if((SMTP_HOST || '').includes('gmail') && portNum !== 465){
    const opts2 = Object.assign({}, opts1, { port: 465, secure: true });
    transporter = await tryCreate(opts2);
    if(transporter) return transporter;
  }

  // Ничего не получилось
  transporter = null;
  return null;
}

// API: віддає питання (без правильних відповідей)
const QUESTIONS = {
  1: {
    1:{text:'Як зовуть головного героя «Наруто», який мріє стати Хокаге?', choices:[{id:'A',text:'Саске Учиха'},{id:'B',text:'Наруто Узумаки'},{id:'V',text:'Какаші Хатаке'}]},
    2:{text:'В якому аніме головний герой — хлопець на ім\'я Танджиро, що полює на демонів?', choices:[{id:'A',text:'Клинок, що розсікає демонів'},{id:'B',text:'Атака титанів'},{id:'V',text:'Токійський гуль'}]},
    3:{text:'Як називається організація, в якій служить Леві Аккерман в «Атаці титанів»?', choices:[{id:'A',text:'Військова поліція'},{id:'B',text:'Гарнізон'},{id:'V',text:'Розвідувальний корпус'}]},
    4:{text:'Хто є одним з головних ранніх противників Луффі на початку «Ван-Піс»?', choices:[{id:'A',text:'Шанкс'},{id:'B',text:'Баггі Клоун'},{id:'V',text:'Зоро'}]},
    5:{text:'Яка кверк (суперсила) у Мідорії Ідзуку в «Моїй геройській академії»?', choices:[{id:'A',text:'Вибух'},{id:'B',text:'Заморожування'},{id:'V',text:'Один за всіх'}]},
    6:{text:'Як називається робот-хлопчик, створений вченим Тенмою в аніме 1963 року?', choices:[{id:'A',text:'Мазингер'},{id:'B',text:'Атом (Astro Boy)'},{id:'V',text:'Гандам'}]},
    7:{text:'В якому аніме 1967 року головний герой — гонщик Го Мейфен (Speed Racer)?', choices:[{id:'A',text:'Гонщик Спіді'},{id:'B',text:'Гран-прі'},{id:'V',text:'Формула-1'}]},
    8:{text:'Як звуть білого левенятка — головного героя аніме 1965 року від Осаму Тедзукі?', choices:[{id:'A',text:'Сімба'},{id:'B',text:'Кімба'},{id:'V',text:'Муфаса'}]},
    9:{text:'В якому аніме 1974 року розповідається історія швейцарської дівчинки, що живе в Альпах з дідусем?', choices:[{id:'A',text:'Хайді — дівчинка Альп'},{id:'B',text:'Аліса в Країні чудес'},{id:'V',text:'Принцеса-лицар'}]},
    10:{text:'Як називається гігантський робот з аніме 1972 року, яким керує Кодзі Кабуто?', choices:[{id:'A',text:'Мазингер Z'},{id:'B',text:'Евангелион'},{id:'V',text:'Гандам'}]}
  },
  2: {
    1:{text:'Як називається знаменитий світловий меч із всесвіту «Зоряних війн»?', choices:[{id:'A',text:'Енергоклинок'},{id:'B',text:'Світловий меч'},{id:'V',text:'Плазмовий клинок'}]},
    2:{text:'Який персонаж каже фразу «Я твій батько»?', choices:[{id:'A',text:'Дарт Вейдер'},{id:'B',text:'Люк Скайвокер'},{id:'V',text:'Обі-Ван Кенобі'}]},
    3:{text:'Як називається щорічний найбільший фестиваль гік-культури в США?', choices:[{id:'A',text:'Comic-Con'},{id:'B',text:'Anime Expo'},{id:'V',text:'Gamescom'}]},
    4:{text:'Хто створив комікси про Людину-павука?', choices:[{id:'A',text:'Стен Лі'},{id:'B',text:'Френк Міллер'},{id:'V',text:'Алан Мур'}]},
    5:{text:'Як називається вигадана мова із «Володаря перснів»?', choices:[{id:'A',text:'Клінгонська'},{id:'B',text:'Ельфійська'},{id:'V',text:'Дотракійська'}]},
    6:{text:'Який персонаж DC носить костюм кажана?', choices:[{id:'A',text:'Супермен'},{id:'B',text:'Бетмен'},{id:'V',text:'Флеш'}]},
    7:{text:'Що означає абревіатура RPG в іграх?', choices:[{id:'A',text:'Role-Playing Game'},{id:'B',text:'Real Player Game'},{id:'V',text:'Rapid Power Game'}]},
    8:{text:'Як називається знаменитий космічний корабель із «Зоряного шляху»?', choices:[{id:'A',text:'Тисячолітній сокіл'},{id:'B',text:'Ентерпрайз'},{id:'V',text:'Сереніті'}]},
    9:{text:'Хто написав цикл книг «Пісня льоду і полум\'я»?', choices:[{id:'A',text:'Дж. Р. Р. Толкін'},{id:'B',text:'Джордж Р. Р. Мартін'},{id:'V',text:'Патрік Ротфусс'}]},
    10:{text:'Як називається популярний мем з котом, який сидить за столом?', choices:[{id:'A',text:'Nyan Cat'},{id:'B',text:'Grumpy Cat'},{id:'V',text:'Business Cat'}]}
  },
  3: {
    1:{text:'Який матеріал найчастіше використовують для виготовлення жорсткої броні у handmade-косплеї?', choices:[{id:'A',text:'Обычний картон'},{id:'B',text:'EVA-піна (eva foam)'},{id:'V',text:'Пластилін'}]},
    2:{text:'Що таке Worbla в косплеї?', choices:[{id:'A',text:'Спеціальний термопластик'},{id:'B',text:'Вид клею'},{id:'V',text:'Тип тканини'}]},
    3:{text:'Який інструмент найчастіше використовують для нагріву і формування EVA-піни?', choices:[{id:'A',text:'Фен для волосся'},{id:'B',text:'Промисловий фен (heat gun)'},{id:'V',text:'Праска'}]},
    4:{text:'Що означає термін «prop» в косплеї?', choices:[{id:'A',text:'Перука'},{id:'B',text:'Реквізит / зброя / аксесуар'},{id:'V',text:'Взуття'}]},
    5:{text:'Який метод з\'єднання деталей броні з піни вважається одним з найміцніших?', choices:[{id:'A',text:'Тільки суперклей'},{id:'B',text:'Контактний клей + термосварка'},{id:'V',text:'Скотч'}]},
    6:{text:'Що таке "weathering" в handmade-косплеї?', choices:[{id:'A',text:'Фарбування під потертий/застарілий вигляд'},{id:'B',text:'Покриття лаком'},{id:'V',text:'Нанесення блиску'}]},
    7:{text:'Який матеріал частіше використовують для виготовлення гнучких деталей і піддоспешника?', choices:[{id:'A',text:'Метал'},{id:'B',text:'Тканина + неопрен / спандекс'},{id:'V',text:'Дерево'}]},
    8:{text:'Що таке "pattern" в контексті handmade-костюма?', choices:[{id:'A',text:'Готовий костюм'},{id:'B',text:'Викрійка / шаблон'},{id:'V',text:'Фарба'}]},
    9:{text:'Який спосіб частіше застосовують для створення об\'ємних елементів на броні (наприклад, шипи чи рельєф)?', choices:[{id:'A',text:'Тільки малювання маркером'},{id:'B',text:'Шарове нарощування піни + шліфування'},{id:'V',text:'Приклеювання паперу'}]},
    10:{text:'Що таке "sealant" (силер) в роботі з EVA-піною?', choices:[{id:'A',text:'Ґрунтовка / захисне покриття перед фарбуванням'},{id:'B',text:'Клей'},{id:'V',text:'Інструмент для різання'}]}
  },
  4: {
    1:{text:'У якому році та ким була заснована компанія id Software?', choices:[{id:'A',text:'1991, Джон Кармак, Джон Ромеро та Том Холл'},{id:'B',text:'1993, Ґейб Ньюелл та Майк Гаррінгтон'},{id:'V',text:'1989, Сід Мейєр'}]},
    2:{text:'Який прототип гри став основою для створення першої GTA?', choices:[{id:'A',text:'Race ’n’ Chase'},{id:'B',text:'Grand Theft Auto: London'},{id:'V',text:'Vice City Stories'}]},
    3:{text:'Хто був головним дизайнером оригінальної Final Fantasy (1987)?', choices:[{id:'A',text:'Хіронобу Сакаґучі'},{id:'B',text:'Йоко Таро'},{id:'V',text:'Тецуя Номура'}]},
    4:{text:'Яку гру Valve спочатку розробляла під назвою «Quiver»?', choices:[{id:'A',text:'Модифікацію Quake'},{id:'B',text:'Повністю оригінальний шутер'},{id:'V',text:'Стратегію в реальному часі'}]},
    5:{text:'У якому році вийшла перша частина The Elder Scrolls?', choices:[{id:'A',text:'1994, Arena'},{id:'B',text:'1996, Daggerfall'},{id:'V',text:'1992, Tamriel'}]},
    6:{text:"У якому році Еціо Аудиторе вперше одягнув капюшон асасина після страти своєї родини?", choices:[{id:'A',text:'1476'},{id:'B',text:'1488'},{id:'V',text:'1499'}]},
    7:{text:'Розшифруй цитату (шифр Цезаря зміщення 3): «Qlwkq rjh lwlbq, xvh grzprohqr"', choices:[{id:'A',text:'Альтаїр Ібн-Ла’Ахад'},{id:'B',text:'Еціо Аудиторе'},{id:'V',text:'Радунхаґейду'}], hasDecrypt:true},
    8:{text:'Ця фраза написана навпаки: «онезолвод есу ,миннитси є ен ощін"', choices:[{id:'A',text:'Альтаїр'},{id:'B',text:'Еціо'},{id:'V',text:'Коннор'}], hasDecrypt:true},
    9:{text:'Зашифроване послання (атбаш): «Мшщр м є шічмкнл, фіе зрэиркемр"', choices:[{id:'A',text:'Альтаїр Ібн-Ла’Ахад'},{id:'B',text:'Нікколо Макіавеллі'},{id:'V',text:'Шао Юнь'}], hasDecrypt:true},
    10:{text:'У Assassin’s Creed: Revelations Еціо знаходить бібліотеку Альтаїра в Масьяфі. Що саме він там виявляє в кінці?', choices:[{id:'A',text:'Тіло Альтаїра в кріслі з Яблуком Едему'},{id:'B',text:'Карту до наступного Храму'},{id:'V',text:'Меч і броню без записів'}]}
  }
};

app.get('/api/question', (req,res)=>{
  const m = Number(req.query.module);
  const idx = Number(req.query.index);
  const q = (QUESTIONS[m] || {})[idx];
  if(!q) return res.status(404).json({error:'not found'});
  // віддаємо питання без поля hasDecrypt? but include flags
  res.json(q);
});

const isValidAttemptId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

app.post('/api/attempts', async (req,res)=>{
  const tgId = String(req.body && req.body.tgId || '').trim();
  if(!tgId || tgId.length > 64) return res.status(400).json({error:'invalid nickname'});

  const attemptId = crypto.randomUUID();
  try{
    await pool.query('INSERT INTO quiz_attempts (id, tg_id) VALUES ($1, $2)', [attemptId, tgId]);
    res.status(201).json({attemptId});
  }catch(err){
    console.error('Failed to create quiz attempt', err);
    res.status(500).json({error:'failed to start quiz'});
  }
});

app.post('/api/answer', async (req,res)=>{
  const {attemptId,module,index,choice} = req.body || {};
  const m = Number(module);
  const questionIndex = Number(index);
  const question = (QUESTIONS[m] || {})[questionIndex];
  if(!isValidAttemptId(attemptId) || !question || !question.choices.some(item => item.id === choice)){
    return res.status(400).json({error:'invalid answer'});
  }

  try{
    const active = await pool.query(
      'SELECT 1 FROM quiz_attempts WHERE id = $1 AND completed_at IS NULL',
      [attemptId]
    );
    if(!active.rowCount) return res.status(404).json({error:'active attempt not found'});

    await pool.query(`
      INSERT INTO quiz_answers (attempt_id, module, question_index, choice)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (attempt_id, module, question_index)
      DO UPDATE SET choice = EXCLUDED.choice, saved_at = NOW()
    `, [attemptId, m, questionIndex, choice]);
    res.json({ok:true});
  }catch(err){
    console.error('Failed to save quiz answer', err);
    res.status(500).json({error:'failed to save answer'});
  }
});

app.post('/api/events', async (req,res)=>{
  const {attemptId,eventType,module,index} = req.body || {};
  const m = Number(module);
  const questionIndex = Number(index);
  if(!isValidAttemptId(attemptId) ||
    !['fullscreen_exit','tab_hidden'].includes(eventType) ||
    !(QUESTIONS[m] || {})[questionIndex]){
    return res.status(400).json({error:'invalid event'});
  }

  try{
    const saved = await pool.query(`
      INSERT INTO quiz_events (attempt_id, event_type, module, question_index)
      SELECT $1, $2, $3, $4
      WHERE EXISTS (
        SELECT 1 FROM quiz_attempts WHERE id = $1 AND completed_at IS NULL
      )
      RETURNING id
    `, [attemptId, eventType, m, questionIndex]);
    if(!saved.rowCount) return res.status(404).json({error:'active attempt not found'});
    res.status(201).json({ok:true});
  }catch(err){
    console.error('Failed to record quiz event', err);
    res.status(500).json({error:'failed to record event'});
  }
});

app.get('/api/leaderboard', async (req,res)=>{
  try{
    const result = await pool.query(`
      SELECT nickname, total, duration_ms, completed_at
      FROM (
        SELECT DISTINCT ON (tg_id)
          tg_id AS nickname, total, duration_ms, completed_at
        FROM quiz_attempts
        WHERE completed_at IS NOT NULL
        ORDER BY tg_id, total DESC, duration_ms ASC, completed_at ASC
      ) AS best_attempts
      ORDER BY total DESC, duration_ms ASC, completed_at ASC
      LIMIT 10
    `);
    res.json(result.rows.map(row => ({
      nickname: row.nickname,
      total: row.total,
      durationMs: Number(row.duration_ms),
      completedAt: row.completed_at
    })));
  }catch(err){
    console.error('Failed to load leaderboard', err);
    res.status(500).json({error:'failed to load leaderboard'});
  }
});

// Перевірка розшифровки для питань з hasDecrypt
app.post('/api/check-decrypt',(req,res)=>{
  const {module,index,text} = req.body || {};
  // робимо незалежну нормалізацію і перевіряємо проти правильної розшифровки
  const raw = String(text || '').trim();

  // допоміжні нормалізації
  const normalize = s => String(s||'').toLowerCase().replace(/[^a-zа-яіїєґ0-9]/gi,'');

  const containsKeywords = s => {
    const t = normalize(s);
    // англійські ключі
    const engOk = t.includes('nothing') && t.includes('true') && t.includes('everything') && (t.includes('permitted') || t.includes('allowed'));
    // українські / російські ключі (корені)
    const uaOk = (t.includes('ніщ') || t.includes('нич') || t.includes('nechto') || t.includes('ne')) && (t.includes('істин') || t.includes('истин') || t.includes('istin')) && (t.includes('дозвол') || t.includes('дозволено') || t.includes('dozvolen'));
    return engOk || uaOk;
  };

  // Caesar shift (для латиниці) — пробуємо всі зсуви, перевіряємо чи отриманий текст містить ключі
  const caesarCheck = s => {
    const alpha = 'abcdefghijklmnopqrstuvwxyz';
    const low = String(s||'').toLowerCase();
    for(let shift=1; shift<26; shift++){
      let out = '';
      for(const ch of low){
        const i = alpha.indexOf(ch);
        if(i===-1){ out += ch; } else { out += alpha[(i-shift+26)%26]; }
      }
      if(containsKeywords(out)) return true;
    }
    return false;
  };

  // Atbash for Latin and basic Cyrillic (укр/рус) — простий реалізм
  const atbash = s => {
    const A = 'abcdefghijklmnopqrstuvwxyz';
    const Z = A.split('').reverse().join('');
    const cyr = 'абвгдеєжзиіїйклмнопрстуфхцчшщьюя';
    const cyrRev = cyr.split('').reverse().join('');
    const low = String(s||'').toLowerCase();
    let out = '';
    for(const ch of low){
      const li = A.indexOf(ch);
      if(li!==-1){ out += Z[li]; continue; }
      const ci = cyr.indexOf(ch);
      if(ci!==-1){ out += cyrRev[ci]; continue; }
      out += ch;
    }
    return out;
  };

  // reverse
  const reversed = s => String(s||'').split('').reverse().join('');

  let ok = false;
  // прямий збіг ключових слів
  if(containsKeywords(raw)) ok = true;
  // спроба Caesar (якщо латиниця)
  if(!ok && caesarCheck(raw)) ok = true;
  // перевірка реверсу (для питання, зашифрованого переворотом)
  if(!ok && containsKeywords(reversed(raw))) ok = true;
  // перевірка atbash
  if(!ok && containsKeywords(atbash(raw))) ok = true;

  res.json({ok});
});

app.post('/api/submit', async (req,res)=>{
  const {attemptId,tgId} = req.body || {};
  if(!isValidAttemptId(attemptId) || typeof tgId !== 'string'){
    return res.status(400).json({error:'invalid submission'});
  }

  let client;
  let submission;
  let events;
  try{
    client = await pool.connect();
    await client.query('BEGIN');
    const attemptResult = await client.query(
      'SELECT tg_id, started_at, completed_at FROM quiz_attempts WHERE id = $1 FOR UPDATE',
      [attemptId]
    );
    const attempt = attemptResult.rows[0];
    if(!attempt || attempt.tg_id !== tgId.trim()){
      await client.query('ROLLBACK');
      return res.status(404).json({error:'attempt not found'});
    }
    if(attempt.completed_at){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'attempt already submitted'});
    }

    const answerResult = await client.query(
      'SELECT module, question_index, choice FROM quiz_answers WHERE attempt_id = $1',
      [attemptId]
    );
    const answers = new Map(answerResult.rows.map(row => [
      `${row.module}:${row.question_index}`,
      String(row.choice).toUpperCase()
    ]));
    const byModule = {};
    let total = 0;
    for(const [moduleKey, moduleAnswers] of Object.entries(ANSWERS)){
      const module = Number(moduleKey);
      let score = 0;
      for(const [questionKey, rightAnswer] of Object.entries(moduleAnswers)){
        if(answers.get(`${module}:${questionKey}`) === rightAnswer.toUpperCase()) score++;
      }
      byModule[module] = score;
      total += score;
    }

    const durationMs = Math.max(0, Date.now() - new Date(attempt.started_at).getTime());
    const updateResult = await client.query(`
      UPDATE quiz_attempts
      SET completed_at = NOW(), total = $2, by_module = $3, duration_ms = $4
      WHERE id = $1
      RETURNING completed_at
    `, [attemptId, total, JSON.stringify(byModule), durationMs]);
    const eventResult = await client.query(`
      SELECT event_type, module, question_index, occurred_at
      FROM quiz_events
      WHERE attempt_id = $1
      ORDER BY occurred_at
    `, [attemptId]);
    events = eventResult.rows;
    await client.query('COMMIT');

    submission = {
      tgId:attempt.tg_id,
      total,
      byModule,
      durationMs,
      completedAt:updateResult.rows[0].completed_at
    };
  }catch(err){
    if(client){
      try{ await client.query('ROLLBACK'); }catch(rollbackError){ console.error('Failed to roll back quiz submission', rollbackError); }
    }
    console.error('Failed to submit quiz', err);
    return res.status(500).json({error:'failed to submit quiz'});
  }finally{
    if(client) client.release();
  }

  const {total,byModule,durationMs} = submission;
  const eventLabels = {fullscreen_exit:'вихід із повноекранного режиму',tab_hidden:'вкладка прихована'};
  const eventLines = events.length
    ? events.map(event => `${new Date(event.occurred_at).toISOString()} — ${eventLabels[event.event_type]}, модуль ${event.module}, питання ${event.question_index}`)
    : ['Події виходу з тесту не зафіксовані'];
  const resultText = `Нікнейм (Telegram): ${submission.tgId}\nЗагальні бали: ${total}\nДеталі:\n${Object.keys(byModule).map(m=>`Модуль ${m}: ${byModule[m]} балів`).join('\n')}\nПодії під час тесту:\n${eventLines.join('\n')}`;
  const fmtDuration = ms => {
    const seconds = Math.floor(ms/1000);
    const hours = Math.floor(seconds/3600);
    const minutes = Math.floor((seconds%3600)/60);
    return `${hours}ч ${minutes}м ${seconds%60}с`;
  };
  const esc = value => String(value || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  let telegramSent = false;
  let telegramError = null;
  const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || null;
  const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || null;
  const TELEGRAM_GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID || null;
  const telegramTargets = [
    TELEGRAM_CHAT_ID && {label:'personal chat',chatId:TELEGRAM_CHAT_ID},
    TELEGRAM_GROUP_CHAT_ID && {label:'group',chatId:TELEGRAM_GROUP_CHAT_ID}
  ].filter(Boolean);

  if(TELEGRAM_BOT_TOKEN && telegramTargets.length){
    const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(TELEGRAM_BOT_TOKEN)}/sendMessage`;
    const lines = [
      '<b>Результати вікторини</b>',
      `<b>Нікнейм (Telegram):</b> ${esc(submission.tgId)}`,
      `<b>Загальні бали:</b> <b>${total}</b>`,
      '<b>Бали по модулях:</b>',
      '<pre>' + esc(Object.keys(byModule).map(m=>`Модуль ${m}: ${byModule[m]} балів`).join('\n')) + '</pre>',
      `<b>Час проходження:</b> ${esc(fmtDuration(durationMs))}`,
      '<b>Події під час тесту:</b>',
      '<pre>' + esc(eventLines.join('\n')) + '</pre>'
    ].join('\n');

    const sendTelegramMessage = async target => {
      try{
        const resp = await fetch(tgUrl, {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            chat_id:target.chatId,
            text:lines,
            parse_mode:'HTML',
            disable_web_page_preview:true
          })
        });
        if(!resp.ok){
          const text = await resp.text();
          throw new Error(`telegram error ${resp.status}: ${text}`);
        }
        return {ok:true};
      }catch(err){
        const error = String(err && (err.message || err));
        console.error(`Telegram notification to ${target.label} failed`, error);
        return {ok:false,label:target.label,error};
      }
    };

    const telegramResults = await Promise.all(telegramTargets.map(sendTelegramMessage));
    telegramSent = telegramResults.some(result=>result.ok);
    const failedTelegramResults = telegramResults.filter(result=>!result.ok);
    if(failedTelegramResults.length){
      telegramError = failedTelegramResults.map(result=>`${result.label}: ${result.error}`).join('; ');
    }
  }else{
    console.warn('Telegram bot token and at least one chat id are required; results not sent to Telegram.');
  }

  let mailSent = false;
  let mailError = null;
  if(!telegramSent){
    if(!transporter){
      try{
        transporter = await getSmtpTransporter();
        if(!transporter) console.warn('No SMTP transporter configured or verification failed');
      }catch(err){
        console.error('Failed to configure SMTP transporter', err);
      }
    }
    if(transporter){
      try{
        await transporter.sendMail({
          from:SMTP_USER,
          to:RECEIVER,
          subject:`Результат вікторини — ${submission.tgId}`,
          text:resultText
        });
        mailSent = true;
      }catch(err){
        console.error('Mail notification failed', err);
        mailError = String(err.message || err);
      }
    }
    if(!mailSent && RESEND_API_KEY){
      try{
        if(!resendClient) resendClient = new Resend(RESEND_API_KEY);
        const fromAddr = RESEND_FROM || `no-reply@${(SMTP_USER||'example.com').split('@').pop()}`;
        await resendClient.emails.send({
          from:fromAddr,
          to:[RECEIVER],
          subject:`Результат вікторини — ${submission.tgId}`,
          text:resultText,
          html:resultText.replace(/\n/g,'<br/>')
        });
        mailSent = true;
      }catch(err){
        console.error('Resend notification failed', err && (err.response || err));
        mailError = String(err && (err.message || err));
      }
    }
  }

  res.json({ok:true,total,byModule,telegramSent,telegramError,mailSent,mailError});
});

const PORT = process.env.PORT || 3000;
initializeDatabase().then(()=>{
  app.listen(PORT, ()=>console.log('Server running on',PORT));
}).catch(err=>{
  console.error('Failed to initialize quiz database', err);
  process.exit(1);
});
