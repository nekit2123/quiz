// Простий сервер для збереження відповідей та відправки листа організатору
// Використовувати: SET SMTP_HOST=... SET SMTP_PORT=587 SET SMTP_USER=... SET SMTP_PASS=... (Windows PowerShell: $env:SMTP_HOST=...)
const express = require('express');
const fs = require('fs');
const path = require('path');
const bodyParser = require('body-parser');
const nodemailer = require('nodemailer');
const { Resend } = require('resend');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'wwwroot')));

// Serve SVG favicon when the browser requests /favicon.ico to avoid 404
app.get('/favicon.ico', (req, res) => {
  res.sendFile(path.join(__dirname, 'wwwroot', 'favicon.svg'));
});

const SUBMISSIONS = path.join(__dirname, 'submissions.json');
function saveSubmission(obj){
  let arr = [];
  try{ arr = JSON.parse(fs.readFileSync(SUBMISSIONS,'utf8')||'[]'); }catch(e){}
  arr.push(obj);
  fs.writeFileSync(SUBMISSIONS, JSON.stringify(arr,null,2));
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

// Збереження окремої відповіді (anon save) — не рахуємо результат тут
app.post('/api/answer', (req,res)=>{
  const {tgId,module,index,choice} = req.body || {};
  // просто логін
  const obj = {time:new Date().toISOString(),tgId,module,index,choice};
  try{ fs.appendFileSync(path.join(__dirname,'answers.log'), JSON.stringify(obj)+"\n"); }catch(e){}
  res.json({ok:true});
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

// Фінальна відправка: сервер підраховує бали і шле лист організатору
app.post('/api/submit', async (req,res)=>{
  const {tgId,answers,startTime,endTime} = req.body || {};
  if(!tgId || !answers) return res.status(400).json({error:'missing'});

  // підрахунок
  const byModule = {};
  let total = 0;
  Object.keys(answers).forEach(mk=>{
    const m = Number(mk);
    const mp = answers[mk];
    let s = 0;
    Object.keys(mp).forEach(qidx=>{
      const got = String(mp[qidx]||'');
      const right = ANSWERS[m] && ANSWERS[m][qidx];
      if(right && got.toUpperCase() === right.toUpperCase()) s++;
    });
    byModule[m] = s; total += s;
  });

  const submission = {time:new Date().toISOString(),tgId,byModule,total,startTime:startTime||null,endTime:endTime||null};
  saveSubmission(submission);

  // Prepare message text (for Telegram and/or logs)
  const resultText = `Нікнейм (Telegram): ${tgId}\nЗагальні бали: ${total}\nДеталі:\n${Object.keys(byModule).map(m=>`Модуль ${m}: ${byModule[m]} балів`).join('\n')}`;

  // compute duration if start/end provided
  let durationMs = null;
  if(startTime && endTime){
    const s = Number(startTime) || 0; const e = Number(endTime) || Date.now();
    durationMs = Math.max(0, e - s);
  }

  // helper to escape HTML for telegram
  const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const fmtDuration = ms => {
    if(ms==null) return 'N/A';
    const total = Math.floor(ms/1000);
    const h = Math.floor(total/3600); const m = Math.floor((total%3600)/60); const s = total%60;
    return `${h}ч ${m}м ${s}с`;
  };

  let telegramSent = false;
  let telegramError = null;
  const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || null;
  const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || process.env.RECEIVER_EMAIL || null;

  // Primary: send results to your Telegram chat if bot credentials provided
  if(TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID){
    try{
      const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(TELEGRAM_BOT_TOKEN)}/sendMessage`;
      // Build HTML message
      const lines = [];
      lines.push('<b>Результати вікторини</b>');
      lines.push(`<b>Нікнейм (Telegram):</b> ${esc(tgId)}`);
      lines.push(`<b>Загальні бали:</b> <b>${total}</b>`);
      lines.push('<b>Бали по модулях:</b>');
      lines.push('<pre>' + esc(Object.keys(byModule).map(m=>`Модуль ${m}: ${byModule[m]} балів`).join('\n')) + '</pre>');
      lines.push(`<b>Час проходження:</b> ${esc(fmtDuration(durationMs))}`);
      lines.push('<i>Увага: на проходження тесту виділено 1 година.</i>');

      const messageHtml = lines.join('\n');
      const resp = await fetch(tgUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: messageHtml, parse_mode: 'HTML', disable_web_page_preview: true })
      });
      if(resp.ok){ telegramSent = true; }
      else { const txt = await resp.text(); telegramError = `telegram error ${resp.status}: ${txt}`; console.error('telegram error', telegramError); }
    }catch(e){ telegramError = String(e && (e.message || e)); console.error('telegram send error', telegramError); }
  } else {
    console.warn('Telegram bot token or chat id not configured; results not sent to Telegram.');
  }

  // keep previous email/resend attempts as fallback (try SMTP then Resend) — attempt only if telegram didn't send
  let mailSent = false; let mailError = null;
  if(!telegramSent){
    if(!transporter){
      try{ transporter = await getSmtpTransporter(); if(transporter) console.log('SMTP transporter ready'); else console.warn('No SMTP transporter configured or verification failed'); }catch(e){ console.error('getSmtpTransporter error',e); }
    }
    if(transporter){
      try{ await transporter.sendMail({from:SMTP_USER, to:RECEIVER, subject:`Результат вікторини — ${tgId}`, text:resultText}); mailSent = true; }
      catch(e){ console.error('mail error',e); mailError = String(e.message || e); }
    }
    if(!mailSent && RESEND_API_KEY){
      try{ if(!resendClient) resendClient = new Resend(RESEND_API_KEY); const fromAddr = RESEND_FROM || `no-reply@${(SMTP_USER||'example.com').split('@').pop()}`; await resendClient.emails.send({ from: fromAddr, to: [RECEIVER], subject: `Результат вікторини — ${tgId}`, text: resultText, html: (String(resultText||'').replace(/\n/g,'<br/>')) }); mailSent = true; }catch(e){ try{ console.error('resend error', e && (e.response || e)); }catch(_){ console.error('resend error', e); } mailError = String(e && (e.message || e)); if(mailError && mailError.includes('domain is not verified')){ console.error('Resend: sending domain not verified. Add and verify your domain on https://resend.com/domains or set RESEND_FROM to a verified address.'); } }
    }
  }

  res.json({ok:true,total,byModule,telegramSent,telegramError,mailSent,mailError});
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=>console.log('Server running on',PORT));
