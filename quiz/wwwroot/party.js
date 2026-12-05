(() => {
  const guide = document.getElementById('mascotGuide');
  const trigger = document.getElementById('mascotTrigger');
  const image = document.getElementById('mascotImage');
  const line = document.getElementById('mascotLine');
  const hint = document.getElementById('mascotHint');
  const closeButton = document.getElementById('mascotClose');
  const reopenButton = document.getElementById('mascotReopen');

  if (!guide || !trigger || !image || !line || !hint || !closeButton || !reopenButton) return;

  const tour = [
    {
      target: 'raffle',
      text: 'На першому місці — два квитки, а на другому й третьому — по одному! А тепер покажу тобі наших суддів.',
      image: '/images/megumin-explosion.png',
      alt: 'Мегумін чаклує вибухову магію'
    },
    {
      target: 'judges',
      text: 'Ось судді косплей-дефіле та K-pop Cover Dance! Переходь до дефіле — раптом сцена кличе саме тебе?',
      image: '/images/megumin-surprised.png',
      alt: 'Мегумін здивовано дивиться на тебе'
    },
    {
      target: 'defile',
      text: 'Тут реєстрація на косплей-дефіле. Заявки приймають до 14 грудня! А тепер — до танців.',
      image: '/images/megumin-friendly.png',
      alt: 'Мегумін усміхається'
    },
    {
      target: 'kpop-cover-dance',
      text: 'А ось K-pop Cover Dance: до 10 учасників і номер до 5 хвилин. Погляньмо на квитки!',
      image: '/images/megumin-silly.png',
      alt: 'Мегумін весело позує'
    },
    {
      target: 'activities',
      text: 'На вечірці ще будуть квести, майстер-класи, дискотека й гік-ярмарок. Далі — відеоновини!',
      image: '/images/megumin-explosion.png',
      alt: 'Мегумін чаклує вибухову магію'
    },
    {
      target: 'video-news',
      text: 'Тут зібрані відеоновини вечірки. Вони запускаються без звуку — наведи курсор або натисни кнопку, щоб увімкнути аудіо. А тепер — до квитків!',
      image: '/images/megumin-friendly.png',
      alt: 'Мегумін усміхається'
    },
    {
      target: 'tickets',
      text: 'Обирай квиток і натискай «Придбати квитки». Ще покажу, де позмагатися за призи!',
      image: '/images/megumin-sitting.png',
      alt: 'Мегумін присіла відпочити'
    },
    {
      target: 'quiz-info',
      text: 'Вікторина чекає на тебе! Натисни кнопку, щоб перейти до запитань і позмагатися за квитки.',
      image: '/images/megumin-primary.png',
      alt: 'Мегумін запрошує пройти вікторину'
    },
    {
      target: 'details',
      text: 'Пати відбудеться 19 грудня в Одесі. Екскурсію завершено! Натисни ще раз — і почнемо з розіграшу.',
      image: '/images/megumin-friendly.png',
      alt: 'Мегумін усміхається після екскурсії'
    }
  ];

  tour.forEach((step) => {
    const preload = new Image();
    preload.src = step.image;
  });

  let stepIndex = 0;
  const scrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  trigger.addEventListener('click', () => {
    const step = tour[stepIndex];
    const target = document.getElementById(step.target);

    if (!target) {
      console.error(`Mascot tour target not found: #${step.target}`);
      return;
    }

    target.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
    line.textContent = step.text;
    image.src = step.image;
    image.alt = step.alt;
    hint.textContent = stepIndex === tour.length - 1
      ? 'Натисни на мене, щоб почати знову'
      : 'Натисни на мене, щоб продовжити';
    stepIndex = (stepIndex + 1) % tour.length;
  });

  closeButton.addEventListener('click', () => {
    guide.hidden = true;
    reopenButton.hidden = false;
  });

  reopenButton.addEventListener('click', () => {
    guide.hidden = false;
    reopenButton.hidden = true;
    trigger.focus();
  });

  const videos = Array.from(document.querySelectorAll('[data-news-video]'));

  videos.forEach((video) => {
    const card = video.closest('.video-news-card');
    const frame = video.closest('.video-frame');
    const soundButton = card && card.querySelector('[data-video-sound]');
    const status = card && card.querySelector('[data-video-status]');

    if (!frame || !soundButton || !status) return;

    const updateSoundButton = () => {
      soundButton.textContent = video.muted ? '🔊 Увімкнути звук' : '🔇 Вимкнути звук';
      soundButton.setAttribute('aria-label', video.muted ? 'Увімкнути звук відео' : 'Вимкнути звук відео');
      status.textContent = video.paused
        ? 'Відео на паузі'
        : video.muted
          ? 'Відтворюється без звуку'
          : 'Відтворюється зі звуком';
    };

    const playVideo = () => {
      const playback = video.play();
      if (playback && typeof playback.catch === 'function') {
        playback.catch((error) => {
          if (error.name === 'NotAllowedError') {
            status.textContent = 'Натисни відтворення, щоб запустити відео';
            return;
          }

          status.textContent = 'Не вдалося відтворити відео';
          console.error('Video playback failed:', error);
        });
      }
    };

    video.addEventListener('play', updateSoundButton);
    video.addEventListener('pause', updateSoundButton);
    video.addEventListener('volumechange', updateSoundButton);

    frame.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      video.muted = false;
      playVideo();
      updateSoundButton();
    });

    frame.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'mouse') return;
      video.muted = true;
      updateSoundButton();
    });

    soundButton.addEventListener('click', () => {
      video.muted = !video.muted;
      if (!video.muted) playVideo();
      updateSoundButton();
    });

    video.addEventListener('error', () => {
      status.textContent = 'Не вдалося завантажити відео';
      console.error('Video failed to load:', video.currentSrc || 'unknown source');
    });

    updateSoundButton();
  });

  if ('IntersectionObserver' in window) {
    const videoObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const video = entry.target;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
          video.muted = true;
          video.play().catch((error) => {
            if (error.name !== 'NotAllowedError') {
              const status = video.closest('.video-news-card').querySelector('[data-video-status]');
              status.textContent = 'Не вдалося відтворити відео';
              console.error('Video playback failed:', error);
            }
          });
        } else {
          video.pause();
          video.muted = true;
        }
      });
    }, { threshold: [0, 0.35] });

    videos.forEach((video) => videoObserver.observe(video));
  } else {
    videos.forEach((video) => {
      video.muted = true;
      const playback = video.play();
      if (playback && typeof playback.catch === 'function') {
        playback.catch((error) => {
          const status = video.closest('.video-news-card').querySelector('[data-video-status]');
          status.textContent = error.name === 'NotAllowedError'
            ? 'Натисни відтворення, щоб запустити відео'
            : 'Не вдалося відтворити відео';
          if (error.name !== 'NotAllowedError') console.error('Video playback failed:', error);
        });
      }
    });
  }
})();
