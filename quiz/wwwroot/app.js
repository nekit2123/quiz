// Вся логика на клієнті. Потрібен backend /submit для збереження та відправки пошти.
(() => {
  // Конфіг: питання зберігаються на сервері; тут лише структура для рендеру (без правильних відповідей)
  const modules = {
    1: { title: 'Модуль 1 — Аніме (легко)', count: 10 },
    2: { title: 'Модуль 2 — Гік-культура (середній)', count: 10 },
    3: { title: 'Модуль 3 — Косплей (складний)', count: 10 },
    4: { title: 'Модуль 4 — Ігри та Assassin’s Creed (адська)', count: 10 }
  };

  // Збереження стану в localStorage: ключ per telegram id
  function keyFor(tg){ return `quiz:${location.pathname}:${tg || 'anon'}` }

  const startSection = document.getElementById('start');
  const quizSection = document.getElementById('quiz');
  const finishedSection = document.getElementById('finished');
  const tgInput = document.getElementById('tgId');
  const startBtn = document.getElementById('startTest');
  const moduleBtns = document.querySelectorAll('.module-btn');
  const moduleTitle = document.getElementById('moduleTitle');
  const timerEl = document.getElementById('timer');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const questionBody = document.getElementById('questionBody');
  const qCard = document.getElementById('questionCard');
  const moduleComplete = document.getElementById('moduleComplete');
  const goNextModuleBtn = document.getElementById('goNextModule');
  const finalSummary = document.getElementById('finalSummary');

  let state = {
    tgId: '',
    module: 1,
    qIndex: 1,
    answers: {}, // {module: {q: 'A'}}
    completedModules: [],
    startTime: null,
    attemptId: null,
    attemptActive: false
  };
  let finishing = false;
  let beginning = false;
  const pendingEventRequests = new Set();

  function loadState(){
    const raw = localStorage.getItem(keyFor(tgInput.value));
    if(raw){ try{ state = JSON.parse(raw); }catch(e){} }
  }
  function saveState(){
    if(!tgInput.value) return;
    localStorage.setItem(keyFor(tgInput.value), JSON.stringify(state));
  }

  function recordQuizEvent(eventType){
    if(!state.attemptId || !state.attemptActive) return Promise.resolve();
    const request = fetch('/api/events', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      keepalive:true,
      body:JSON.stringify({
        attemptId:state.attemptId,
        eventType,
        module:state.module,
        index:state.qIndex
      })
    }).then(response=>{
      if(!response.ok) throw new Error('Не вдалося записати подію тесту');
    }).catch(error=>{
      console.error(error);
    }).finally(()=>pendingEventRequests.delete(request));
    pendingEventRequests.add(request);
    return request;
  }

  document.addEventListener('fullscreenchange', ()=>{
    if(!document.fullscreenElement) recordQuizEvent('fullscreen_exit');
  });
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState === 'hidden') recordQuizEvent('tab_hidden');
  });

  async function beginQuiz(module){
    const tg = tgInput.value.trim();
    if(!tg){ alert('Введіть будь ласка Telegram айді перед початком модуля.'); return; }
    if(beginning) return;
    beginning = true;
    let fullscreenRequest = Promise.resolve(false);
    if(document.documentElement.requestFullscreen){
      try{
        fullscreenRequest = document.documentElement.requestFullscreen().then(()=>true).catch(()=>false);
      }catch(error){
        console.warn('Fullscreen mode could not be requested', error);
      }
    }

    try{
      const response = await fetch('/api/attempts', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({tgId:tg})
      });
      if(!response.ok) throw new Error('Не вдалося розпочати тест');
      const result = await response.json();
      const enteredFullscreen = await fullscreenRequest;
      state = {
        tgId:tg,
        module,
        qIndex:1,
        answers:{},
        completedModules:[],
        startTime:Date.now(),
        attemptId:result.attemptId,
        attemptActive:true
      };
      saveState();
      startSection.classList.add('hidden');
      quizSection.classList.remove('hidden');
      renderQuestion();
      if(enteredFullscreen && !document.fullscreenElement) recordQuizEvent('fullscreen_exit');
    }catch(error){
      console.error(error);
      if(document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
      alert('Не вдалося розпочати тест. Перевірте з\'єднання та спробуйте ще раз.');
    }finally{
      beginning = false;
    }
  }

  moduleBtns.forEach(button=>button.addEventListener('click', ()=>{
    beginQuiz(Number(button.dataset.module));
  }));
  startBtn.addEventListener('click', ()=>beginQuiz(1));

  prevBtn.addEventListener('click', ()=>{
    if(state.qIndex>1){ state.qIndex--; renderQuestion(); saveState(); }
  });
  nextBtn.addEventListener('click', ()=>{
    const modCount = modules[state.module].count;
    if(state.qIndex < modCount){ state.qIndex++; renderQuestion(); saveState(); }
  });

  goNextModuleBtn.addEventListener('click', ()=>{
    // блокируем текущий модуль навсегда
    if(!state.completedModules.includes(state.module)) state.completedModules.push(state.module);
    if(state.module < 4){ state.module++; state.qIndex=1; renderQuestion(); }
    else { finishTest(); }
    saveState();
  });

  async function renderQuestion(){
    moduleTitle.textContent = modules[state.module].title + ` — Питання ${state.qIndex}/${modules[state.module].count}`;
    // Перевірка тайм-аута: тест триває 1 годину (3600000 ms)
    if(state.startTime){
      const elapsed = Date.now() - Number(state.startTime);
      const remaining = 3600000 - elapsed;
      if(remaining <= 0){ alert('Час тесту вичерпано — тест автоматично завершено.'); finishTest(); return; }
      // update visible timer
      if(timerEl) timerEl.textContent = 'Час: ' + formatMs(remaining);
    } else {
      if(timerEl) timerEl.textContent = 'Час: 01:00:00';
    }
    questionBody.innerHTML = '<div class="loader">Завантаження...</div>';
    moduleComplete.classList.add('hidden');
    qCard.classList.add('animated');

    // Завантажити питання з сервера (без відповідей)
    try{
      const res = await fetch(`/api/question?module=${state.module}&index=${state.qIndex}`);
      if(!res.ok) throw new Error('Не вдалося завантажити питання');
      const q = await res.json();
      renderQuestionBody(q);
      // если мы в модуле 4 — попытаться запустить/переключить музыку для текущего вопроса
      if(state.module === 4){
        try{ if(window.playModule4ForIndex) window.playModule4ForIndex(state.qIndex); }catch(e){}
      } else {
        // остановить аудио модуля 4 если покинули модуль
        try{ if(window.stopModule4Audio) window.stopModule4Audio(); }catch(e){}
      }
    }catch(e){ questionBody.innerHTML = '<p>Помилка завантаження питання.</p>'; }
  }

  function normalizeText(s){ return (s||'').toString().toLowerCase().replace(/[^a-zа-яіїєґ0-9]/gi,''); }

  function renderQuestionBody(q){
    // q: {text, choices:[{id:'A',text}], module,index, hasDecrypt}
    const answered = (state.answers[state.module]||{})[state.qIndex];
    const parts = [];
    parts.push(`<p class="qtext">${escapeHtml(q.text)}</p>`);

    if(q.hasDecrypt){
      parts.push(`<div class="decrypt-input"><input id="decryptInput" placeholder="Введіть розшифрований текст" /><button id="checkDecrypt">Перевірити</button></div>`);
      parts.push('<div id="decryptHelp" style="margin-top:8px"></div>');
    }

    q.choices.forEach(ch => {
      const locked = answered ? 'locked' : '';
      parts.push(`<div class="choice ${locked}" data-id="${ch.id}">${escapeHtml(ch.id)}. ${escapeHtml(ch.text)}</div>`);
    });

    questionBody.innerHTML = parts.join('\n');

    // Если это модуль 4 — изменить текст кнопки и стиль
    if(state.module === 4){
      try{ goNextModuleBtn.textContent = 'Завершити тест'; goNextModuleBtn.classList.add('big-primary'); }catch(e){}
    } else {
      try{ goNextModuleBtn.textContent = 'Перейти до наступного модуля'; goNextModuleBtn.classList.remove('big-primary'); }catch(e){}
    }

    // аудіо для модуля 4: востаннє 5 питань -> автоматично відтворити (при взаємодії)
    if(state.module===4){ tryPlayModule4Music(); }

    document.querySelectorAll('.choice').forEach(el=>{
      el.addEventListener('click', async ()=>{
        if(el.classList.contains('locked')) return;
        const choiceId = el.dataset.id;
        // зберегти відповідь локально
        state.answers[state.module] = state.answers[state.module] || {};
        state.answers[state.module][state.qIndex] = choiceId;
        // заблокувати всі варіанти
        document.querySelectorAll('.choice').forEach(c=>c.classList.add('locked'));
        el.classList.add('selected');

        try{
          const response = await fetch('/api/answer', {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
              attemptId:state.attemptId,
              module:state.module,
              index:state.qIndex,
              choice:choiceId
            })
          });
          if(!response.ok) throw new Error('Не вдалося зберегти відповідь');
          saveState();
        }catch(error){
          console.error(error);
          delete state.answers[state.module][state.qIndex];
          document.querySelectorAll('.choice').forEach(choice=>choice.classList.remove('locked','selected'));
          alert('Не вдалося зберегти відповідь. Перевірте з\'єднання та спробуйте ще раз.');
          return;
        }

        // автоматично переходити на наступне питання після короткої паузи, якщо це не останнє
        const modCount = modules[state.module].count;
        if(state.qIndex < modCount){ setTimeout(()=>{ state.qIndex++; renderQuestion(); saveState(); }, 600); }
        else {
          // показать завершение модуля
          moduleComplete.classList.remove('hidden');
          saveState();
        }
      });
    });

    // Декримбловка
    const checkBtn = document.getElementById('checkDecrypt');
    if(checkBtn){
      checkBtn.addEventListener('click', async ()=>{
        const input = document.getElementById('decryptInput').value || '';
        const norm = normalizeText(input);
        // отправка на сервер на проверку
        try{
          const res = await fetch('/api/check-decrypt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({module:state.module,index:state.qIndex,text:input})});
          const rj = await res.json();
          const help = document.getElementById('decryptHelp');
          if(rj.ok){ help.innerHTML = '<span style="color:#0bf;">Розшифровано вірно — з\'являються варіанти відповідей</span>'; help.classList.add('decrypt-ok');
            // показати варіанти відповіді (вони вже є) — дозволити вибір
            document.querySelectorAll('.choice').forEach(c=>c.classList.remove('locked'));
          } else { help.innerHTML = '<span style="color:#f66;">Неправильна розшифровка</span>'; }
        }catch(e){ console.error(e); }
      });
    }

  }

  function tryPlayModule4Music(){
    // Используем 3 аудиофайла: ezio_family.mp3 (вопросы 6-7), rogue_theme.mp3 (8-9), revelations_theme.mp3 (10 и финал)
    if(window.__module4_audio_added) return;
    window.__module4_audio_added = true;
    const audioFolder = '/audio';
    const files = {
      ezio: 'ezio_family.mp3',
      rogue: 'rogue_theme.mp3',
      revelations: 'revelations_theme.mp3'
    };
    const audios = {};
    Object.keys(files).forEach(k=>{
      const a = document.createElement('audio'); a.src = audioFolder + '/' + files[k]; a.id = 'audio_' + k; a.loop = true; a.style.display='none'; document.body.appendChild(a); audios[k]=a;
    });

    const stopAll = ()=>{ Object.values(audios).forEach(a=>{ try{ a.pause(); a.currentTime = 0; }catch(e){} }); };
    const playForIndex = (idx)=>{
      try{ stopAll(); if(idx>=6 && idx<=7) audios.ezio.play().catch(()=>{}); else if(idx>=8 && idx<=9) audios.rogue.play().catch(()=>{}); else if(idx>=10) audios.revelations.play().catch(()=>{}); }catch(e){}
    };

    // Экспортируем помощь для переключения извне
    window.playModule4ForIndex = playForIndex;
    // Остановить аудио извне
    window.stopModule4Audio = stopAll;

    // Play on first user interaction (to satisfy browser autoplay policy)
    const startPlay = ()=>{
      document.removeEventListener('click', startPlay);
      // попытка сразу проиграть для текущего вопроса
      playForIndex(state.qIndex);
    };
    document.addEventListener('click', startPlay);
  }

  async function loadLeaderboard(){
    const list = document.getElementById('leaderboardList');
    if(!list) return;
    try{
      const response = await fetch('/api/leaderboard');
      if(!response.ok) throw new Error('Не вдалося завантажити таблицю лідерів');
      const entries = await response.json();
      list.replaceChildren();
      if(!entries.length){
        const item = document.createElement('li');
        item.textContent = 'Поки що результатів немає.';
        list.appendChild(item);
        return;
      }
      entries.forEach((entry,index)=>{
        const item = document.createElement('li');
        item.textContent = `${index + 1}. ${entry.nickname} — ${entry.total} балів (${formatMs(entry.durationMs)})`;
        list.appendChild(item);
      });
    }catch(error){
      console.error(error);
      list.textContent = 'Не вдалося завантажити таблицю лідерів.';
    }
  }

  async function finishTest(){
    if(finishing || !state.attemptId) return;
    finishing = true;
    try{
      await Promise.all([...pendingEventRequests]);
      const response = await fetch('/api/submit', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({attemptId:state.attemptId,tgId:state.tgId})
      });
      if(!response.ok) throw new Error('Не вдалося надіслати результати');
      const result = await response.json();
      state.attemptActive = false;
      quizSection.classList.add('hidden');
      finishedSection.classList.remove('hidden');
      finalSummary.textContent = `Дякуємо, ${state.tgId}!\nВаші бали: ${result.total}\nДеталі по модулях:\n` +
        Object.entries(result.byModule).map(([module,score])=>`Модуль ${module}: ${score}`).join('\n');
      if(document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
      try{ if(window.playModule4ForIndex) window.playModule4ForIndex(10); }catch(error){ console.error(error); }
      await loadLeaderboard();
    }catch(error){
      console.error(error);
      alert('Не вдалося надіслати результати на сервер. Перевірте з\'єднання та спробуйте ще раз.');
    }finally{
      finishing = false;
    }
  }

  function escapeHtml(s){ return (s||'').replace(/[&<>\"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

  // initial load: listen for hash to open specific module/question
  window.addEventListener('load', ()=>{
    // try to load state for current tg if any
    const tg = document.getElementById('tgId').value.trim();
    if(tg) loadState();
    loadLeaderboard();
    // Periodic timeout check in case user leaves page open
    setInterval(()=>{
      if(state.startTime && (Date.now() - Number(state.startTime) > 3600000)){
        try{ if(!finishedSection.classList.contains('hidden')) return; }catch(e){}
        // automatically finalize
        alert('Час тесту вичерпано — тест автоматично завершено.');
        finishTest();
      }
    }, 10000);
    // Update visible countdown every second while quiz visible
    setInterval(()=>{
      if(!state.startTime) return;
      const elapsed = Date.now() - Number(state.startTime);
      const remaining = 3600000 - elapsed;
      if(timerEl){ if(remaining>0) timerEl.textContent = 'Час: ' + formatMs(remaining); else timerEl.textContent = 'Час: 00:00:00'; }
    }, 1000);
  });

  function pad(n){ return String(n).padStart(2,'0'); }
  function formatMs(ms){
    const total = Math.max(0, Math.floor(ms/1000));
    const hh = Math.floor(total/3600);
    const mm = Math.floor((total%3600)/60);
    const ss = total%60;
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  }
})();
