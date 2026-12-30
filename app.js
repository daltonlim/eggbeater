import {
  SOURCES,
  KEYFRAMES,
  FRONT_MOTION_NOTES,
  SIDE_MOTION_NOTES,
  STAGES,
  MISTAKES,
  QUIZ_QUESTIONS
} from './data.js';
import { EggbeaterAnimator } from './animator.js';

const kfById = Object.fromEntries(KEYFRAMES.map((k) => [k.id, k]));
const STORAGE_KEY = 'eggbeater_mastered_stages_v1';

function ytLink(sourceKey, seconds) {
  const src = SOURCES[sourceKey];
  return `${src.url}&t=${seconds}s`;
}

// =========================================================
// 1. Initialize Biomechanical Animator Lab
// =========================================================
const frontCanvas = document.getElementById('frontCanvas');
const topCanvas = document.getElementById('topCanvas');

const playPauseBtn = document.getElementById('simPlayPause');
const stepBackBtn = document.getElementById('simStepBack');
const stepFwdBtn = document.getElementById('simStepFwd');
const phaseSlider = document.getElementById('simPhase');
const phaseVal = document.getElementById('simPhaseVal');
const speedSlider = document.getElementById('simSpeed');
const speedVal = document.getElementById('simSpeedVal');
const scullToggle = document.getElementById('simScullToggle');

const teleRight = document.getElementById('teleRight');
const teleLeft = document.getElementById('teleLeft');
const teleLift = document.getElementById('teleLift');
const teleStab = document.getElementById('teleStab');

const animator = new EggbeaterAnimator({
  frontCanvas,
  topCanvas,
  onPhaseChange(deg) {
    phaseSlider.value = deg;
    phaseVal.textContent = `${deg}°`;
  },
  onTelemetry(t) {
    teleRight.textContent = t.rightPhase;
    teleLeft.textContent = t.leftPhase;
    teleLift.textContent = `${t.liftPct}%`;
    teleStab.textContent = t.stability;
  },
  onCameraChange({ autoOrbit, preset }) {
    camAutoOrbitBtn.classList.toggle('active', Boolean(autoOrbit));
    camPresetButtons.forEach((b) =>
      b.classList.toggle('active', preset !== null && b.dataset.camPreset === preset)
    );
  }
});

const viewButtons = document.querySelectorAll('[data-sim-view]');
const cameraBar = document.getElementById('cameraBar');
const primaryViewTitle = document.getElementById('primaryViewTitle');
const camPresetButtons = document.querySelectorAll('[data-cam-preset]');
const camAutoOrbitBtn = document.getElementById('camAutoOrbit');
const camZoomInBtn = document.getElementById('camZoomIn');
const camZoomOutBtn = document.getElementById('camZoomOut');

viewButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.simView;
    animator.setViewMode(view);
    viewButtons.forEach((b) => b.classList.toggle('active', b.dataset.simView === view));
    cameraBar.classList.toggle('hidden', view !== '3d');
    primaryViewTitle.textContent =
      view === '3d'
        ? 'INTERACTIVE 3D MODEL (DRAG TO ROTATE)'
        : 'FRONT UNDERWATER VIEW (2D SCHEMATIC)';
  });
});

camPresetButtons.forEach((btn) => {
  btn.addEventListener('click', () => animator.setCameraPreset(btn.dataset.camPreset));
});

camAutoOrbitBtn.addEventListener('click', () => {
  animator.setAutoOrbit(!animator.autoOrbit);
});

camZoomInBtn.addEventListener('click', () => animator.zoom(-55));
camZoomOutBtn.addEventListener('click', () => animator.zoom(55));

playPauseBtn.addEventListener('click', () => {
  const next = !animator.playing;
  animator.setPlaying(next);
  playPauseBtn.textContent = next ? '⏸ Pause' : '▶ Play';
});

stepBackBtn.addEventListener('click', () => {
  animator.setPlaying(false);
  playPauseBtn.textContent = '▶ Play';
  animator.stepDegrees(-15);
});

stepFwdBtn.addEventListener('click', () => {
  animator.setPlaying(false);
  playPauseBtn.textContent = '▶ Play';
  animator.stepDegrees(15);
});

phaseSlider.addEventListener('input', (e) => {
  animator.setPlaying(false);
  playPauseBtn.textContent = '▶ Play';
  const deg = Number(e.target.value);
  phaseVal.textContent = `${deg}°`;
  animator.setPhaseDegrees(deg);
});

speedSlider.addEventListener('input', (e) => {
  const s = Number(e.target.value);
  speedVal.textContent = `${s.toFixed(2)}×`;
  animator.setSpeed(s * 0.85);
});

scullToggle.addEventListener('click', () => {
  const next = !animator.scull;
  animator.setScull(next);
  scullToggle.textContent = next ? 'Sculling: ON' : 'Hands Up (No Scull)';
  scullToggle.classList.toggle('active', next);
});

const modeButtons = document.querySelectorAll('[data-sim-mode]');
const formButtons = document.querySelectorAll('[data-sim-form]');

function setModeUI(mode) {
  animator.setMode(mode);
  modeButtons.forEach((b) => b.classList.toggle('active', b.dataset.simMode === mode));
}

function setFormUI(form) {
  animator.setForm(form);
  formButtons.forEach((b) => {
    const isMatch = b.dataset.simForm === form;
    b.classList.toggle('active', isMatch && form === 'ideal');
    b.classList.toggle('mistake-active', isMatch && form !== 'ideal');
  });
}

modeButtons.forEach((btn) => btn.addEventListener('click', () => setModeUI(btn.dataset.simMode)));
formButtons.forEach((btn) => btn.addEventListener('click', () => setFormUI(btn.dataset.simForm)));

function triggerSimPreset(preset) {
  if (preset === 'breaststroke') {
    setFormUI('ideal');
    setModeUI('breaststroke');
  } else {
    setModeUI('eggbeater');
    setFormUI(preset);
  }
  animator.setPlaying(true);
  playPauseBtn.textContent = '⏸ Pause';
  document.getElementById('animator').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// =========================================================
// 2. Real Underwater Footage Frame-by-Frame Motion Study
// =========================================================
const motionImg = document.getElementById('motionFrameImg');
const motionBadge = document.getElementById('motionFrameBadge');
const motionNote = document.getElementById('motionFrameNote');
const motionSlider = document.getElementById('motionSlider');
const motionPlayBtn = document.getElementById('motionPlayBtn');
const motionPrevBtn = document.getElementById('motionPrevBtn');
const motionNextBtn = document.getElementById('motionNextBtn');
const motionFilmstrip = document.getElementById('motionFilmstrip');
const motionViewBtns = document.querySelectorAll('[data-motion-view]');
const motionSpeedBtns = document.querySelectorAll('[data-motion-fps]');

const TOTAL_FRAMES = 24;
let motionView = 'front';
let motionFrame = 1;
let motionPlaying = true;
let motionFps = 5;
let motionTimer = null;

function frameUrl(view, idx) {
  const num = String(idx).padStart(2, '0');
  return `assets/frames-${view}/frame_${num}.jpg`;
}

// Preload current view frames for instant scrubbing
function preloadView(view) {
  for (let i = 1; i <= TOTAL_FRAMES; i++) {
    const img = new Image();
    img.src = frameUrl(view, i);
  }
}

function renderMotionFilmstrip() {
  motionFilmstrip.innerHTML = '';
  for (let i = 1; i <= TOTAL_FRAMES; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'film-thumb' + (i === motionFrame ? ' active' : '');
    btn.title = `Frame ${i} of ${TOTAL_FRAMES}`;
    btn.innerHTML = `<img src="${frameUrl(motionView, i)}" alt="Underwater eggbeater frame ${i}" loading="lazy">`;
    btn.addEventListener('click', () => {
      setMotionPlaying(false);
      showMotionFrame(i);
    });
    motionFilmstrip.appendChild(btn);
  }
}

function showMotionFrame(idx) {
  motionFrame = ((idx - 1 + TOTAL_FRAMES) % TOTAL_FRAMES) + 1;
  motionImg.src = frameUrl(motionView, motionFrame);
  motionSlider.value = motionFrame;
  motionBadge.textContent = `${motionView === 'front' ? 'FRONT HD' : 'SIDE HD'} · FRAME ${String(motionFrame).padStart(2, '0')} / ${TOTAL_FRAMES}`;
  const notes = motionView === 'front' ? FRONT_MOTION_NOTES : SIDE_MOTION_NOTES;
  const noteIdx = Math.floor(((motionFrame - 1) / TOTAL_FRAMES) * notes.length);
  motionNote.textContent = notes[noteIdx];

  const thumbs = motionFilmstrip.querySelectorAll('.film-thumb');
  thumbs.forEach((el, i) => el.classList.toggle('active', i + 1 === motionFrame));
}

function restartMotionTimer() {
  if (motionTimer) clearInterval(motionTimer);
  if (motionPlaying) {
    motionTimer = setInterval(() => showMotionFrame(motionFrame + 1), Math.round(1000 / motionFps));
  }
}

function setMotionPlaying(playing) {
  motionPlaying = playing;
  motionPlayBtn.textContent = playing ? '⏸ Pause Footage' : '▶ Play Footage';
  restartMotionTimer();
}

motionPlayBtn.addEventListener('click', () => setMotionPlaying(!motionPlaying));
motionPrevBtn.addEventListener('click', () => {
  setMotionPlaying(false);
  showMotionFrame(motionFrame - 1);
});
motionNextBtn.addEventListener('click', () => {
  setMotionPlaying(false);
  showMotionFrame(motionFrame + 1);
});
motionSlider.addEventListener('input', (e) => {
  setMotionPlaying(false);
  showMotionFrame(Number(e.target.value));
});

motionViewBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    motionView = btn.dataset.motionView;
    motionViewBtns.forEach((b) => b.classList.toggle('active', b.dataset.motionView === motionView));
    preloadView(motionView);
    renderMotionFilmstrip();
    showMotionFrame(1);
  });
});

motionSpeedBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    motionFps = Number(btn.dataset.motionFps);
    motionSpeedBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.motionFps) === motionFps));
    restartMotionTimer();
  });
});

preloadView('front');
renderMotionFilmstrip();
showMotionFrame(1);
restartMotionTimer();

// =========================================================
// 3. 6-Stage Progression with Persistent Mastery Tracker
// =========================================================
let mastered = new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));

const stagesContainer = document.getElementById('stagesList');
const progressFill = document.getElementById('progressFill');
const progressLabel = document.getElementById('progressLabel');

function updateProgressUI() {
  const count = mastered.size;
  const pct = Math.round((count / STAGES.length) * 100);
  progressFill.style.width = `${pct}%`;
  progressLabel.textContent = `${count} / ${STAGES.length} Stages Mastered (${pct}%)`;
}

function renderStages() {
  stagesContainer.innerHTML = '';
  STAGES.forEach((stage) => {
    const isDone = mastered.has(stage.id);
    const src = SOURCES[stage.source];
    const card = document.createElement('article');
    card.className = 'stage-card' + (isDone ? ' mastered' : '');

    const kfHtml = stage.keyframes
      .map((kfId) => {
        const kf = kfById[kfId];
        return `
          <button type="button" class="mini-kf" data-open-kf="${kf.id}">
            <img src="${kf.file}" alt="${kf.title}" loading="lazy">
            <div class="mini-kf-cap">
              <span>${kf.title}</span>
              <span>${kf.ts}</span>
            </div>
          </button>
        `;
      })
      .join('');

    card.innerHTML = `
      <div class="stage-top">
        <div class="stage-title-group">
          <div class="stage-num">${isDone ? '✓' : stage.number}</div>
          <div>
            <h3>${stage.title}</h3>
            <div class="stage-env">${stage.environment} · <span class="badge ${src.badgeClass}">${src.shortName}</span></div>
          </div>
        </div>
        <label class="master-toggle">
          <input type="checkbox" ${isDone ? 'checked' : ''} data-stage-toggle="${stage.id}">
          <span>${isDone ? 'Stage Mastered' : 'Mark Mastered'}</span>
        </label>
      </div>
      <div class="stage-body">
        <div>
          <p style="margin-top:0;color:var(--text-muted)">${stage.summary}</p>
          <ol class="stage-steps">
            ${stage.steps.map((s) => `<li>${s}</li>`).join('')}
          </ol>
          <div class="cue-box"><strong>Coach’s Cue:</strong> ${stage.cue}</div>
        </div>
        <div class="stage-kf-grid ${stage.keyframes.length === 1 ? 'single' : ''}">
          ${kfHtml}
        </div>
      </div>
    `;

    stagesContainer.appendChild(card);
  });

  stagesContainer.querySelectorAll('[data-stage-toggle]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.stageToggle;
      if (e.target.checked) mastered.add(id);
      else mastered.delete(id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...mastered]));
      renderStages();
      updateProgressUI();
    });
  });

  stagesContainer.querySelectorAll('[data-open-kf]').forEach((btn) => {
    btn.addEventListener('click', () => openLightboxById(btn.dataset.openKf));
  });
}

renderStages();
updateProgressUI();

// =========================================================
// 4. Filterable 20-Keyframe Library + Lightbox Modal
// =========================================================
const kfGallery = document.getElementById('kfGallery');
const filterBtns = document.querySelectorAll('[data-kf-filter]');
let currentFilter = 'all';

function filteredKeyframes() {
  if (currentFilter === 'all') return KEYFRAMES;
  if (currentFilter === 'v1' || currentFilter === 'v2') {
    return KEYFRAMES.filter((k) => k.source === currentFilter);
  }
  return KEYFRAMES.filter((k) => k.category === currentFilter);
}

function renderGallery() {
  const list = filteredKeyframes();
  kfGallery.innerHTML = '';
  list.forEach((kf) => {
    const src = SOURCES[kf.source];
    const card = document.createElement('article');
    card.className = 'kf-card';
    card.innerHTML = `
      <div class="kf-thumb-wrap" data-open-kf="${kf.id}">
        <img src="${kf.file}" alt="${kf.title}" loading="lazy">
        <span class="kf-ts">${kf.ts}</span>
      </div>
      <div class="kf-card-body">
        <div class="kf-card-top">
          <span class="badge ${src.badgeClass}">${src.shortName}</span>
          <span style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-muted);text-transform:uppercase">${kf.category}</span>
        </div>
        <h4>${kf.title}</h4>
        <p>${kf.caption}</p>
        <div class="kf-card-foot">
          <button type="button" class="btn btn-outline" style="padding:5px 10px;font-size:0.78rem" data-open-kf="${kf.id}">Inspect Frame</button>
          <a href="${ytLink(kf.source, kf.seconds)}" target="_blank" rel="noopener">Watch @ ${kf.ts} ↗</a>
        </div>
      </div>
    `;
    kfGallery.appendChild(card);
  });

  kfGallery.querySelectorAll('[data-open-kf]').forEach((el) => {
    el.addEventListener('click', () => openLightboxById(el.dataset.openKf));
  });
}

filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    currentFilter = btn.dataset.kfFilter;
    filterBtns.forEach((b) => b.classList.toggle('active', b.dataset.kfFilter === currentFilter));
    renderGallery();
  });
});

renderGallery();

// Lightbox
const lightbox = document.getElementById('lightbox');
const lbImg = document.getElementById('lbImg');
const lbTitle = document.getElementById('lbTitle');
const lbCaption = document.getElementById('lbCaption');
const lbBadge = document.getElementById('lbBadge');
const lbYt = document.getElementById('lbYt');
let lbIndex = 0;

function showLightboxAt(idx) {
  lbIndex = ((idx % KEYFRAMES.length) + KEYFRAMES.length) % KEYFRAMES.length;
  const kf = KEYFRAMES[lbIndex];
  const src = SOURCES[kf.source];
  lbImg.src = kf.file;
  lbImg.alt = kf.title;
  lbTitle.textContent = `${kf.title} (${kf.ts})`;
  lbCaption.textContent = kf.caption;
  lbBadge.className = `badge ${src.badgeClass}`;
  lbBadge.textContent = `${src.shortName} · Frame ${lbIndex + 1} / ${KEYFRAMES.length}`;
  lbYt.href = ytLink(kf.source, kf.seconds);
  lbYt.textContent = `Open Video at ${kf.ts} ↗`;
  lightbox.classList.add('open');
  lightbox.setAttribute('aria-hidden', 'false');
}

function openLightboxById(id) {
  const idx = KEYFRAMES.findIndex((k) => k.id === id);
  showLightboxAt(idx >= 0 ? idx : 0);
}

function closeLightbox() {
  lightbox.classList.remove('open');
  lightbox.setAttribute('aria-hidden', 'true');
}

document.getElementById('lbClose').addEventListener('click', closeLightbox);
document.getElementById('lbPrev').addEventListener('click', () => showLightboxAt(lbIndex - 1));
document.getElementById('lbNext').addEventListener('click', () => showLightboxAt(lbIndex + 1));
lightbox.addEventListener('click', (e) => {
  if (e.target === lightbox) closeLightbox();
});
document.addEventListener('keydown', (e) => {
  if (!lightbox.classList.contains('open')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') showLightboxAt(lbIndex - 1);
  if (e.key === 'ArrowRight') showLightboxAt(lbIndex + 1);
});

// =========================================================
// 5. Common Mistakes Matrix
// =========================================================
const mistakesGrid = document.getElementById('mistakesGrid');

MISTAKES.forEach((m) => {
  const wrong = kfById[m.wrongKf];
  const right = kfById[m.rightKf];
  const card = document.createElement('article');
  card.className = 'mistake-card';
  card.innerHTML = `
    <h3>${m.title}</h3>
    <div class="compare-pair">
      <div class="compare-box wrong" data-open-kf="${wrong.id}">
        <div class="compare-label">✕ Avoid · ${wrong.ts}</div>
        <img src="${wrong.file}" alt="${wrong.title}" loading="lazy">
      </div>
      <div class="compare-box right" data-open-kf="${right.id}">
        <div class="compare-label">✓ Target · ${right.ts}</div>
        <img src="${right.file}" alt="${right.title}" loading="lazy">
      </div>
    </div>
    <div class="mistake-details">
      <p><strong>What you feel:</strong> ${m.symptom}</p>
      <p><strong>Why it happens:</strong> ${m.cause}</p>
      <p><strong>How to fix it:</strong> ${m.fix}</p>
    </div>
    <div>
      <button type="button" class="btn btn-outline" data-sim-preset="${m.simPreset}">
        Simulate This Mistake in Lab ↑
      </button>
    </div>
  `;
  mistakesGrid.appendChild(card);
});

mistakesGrid.querySelectorAll('[data-open-kf]').forEach((el) => {
  el.addEventListener('click', () => openLightboxById(el.dataset.openKf));
});

mistakesGrid.querySelectorAll('[data-sim-preset]').forEach((btn) => {
  btn.addEventListener('click', () => triggerSimPreset(btn.dataset.simPreset));
});

// =========================================================
// 6. Self-Check Biomechanics Quiz
// =========================================================
const quizContainer = document.getElementById('quizContainer');
const quizScoreEl = document.getElementById('quizScore');
const quizResetBtn = document.getElementById('quizReset');
let quizAnswered = new Map();

function renderQuiz() {
  quizAnswered = new Map();
  quizScoreEl.textContent = `Score: 0 / ${QUIZ_QUESTIONS.length}`;
  quizContainer.innerHTML = '';

  QUIZ_QUESTIONS.forEach((item, qIdx) => {
    const div = document.createElement('div');
    div.className = 'quiz-item';
    div.innerHTML = `
      <p class="quiz-q">${qIdx + 1}. ${item.q}</p>
      <div class="quiz-options">
        ${item.options
          .map(
            (opt, oIdx) =>
              `<button type="button" class="quiz-opt" data-q="${qIdx}" data-o="${oIdx}">${opt}</button>`
          )
          .join('')}
      </div>
      <div class="quiz-explain" id="qExplain-${qIdx}">${item.explanation}</div>
    `;
    quizContainer.appendChild(div);
  });

  quizContainer.querySelectorAll('.quiz-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qIdx = Number(btn.dataset.q);
      const oIdx = Number(btn.dataset.o);
      if (quizAnswered.has(qIdx)) return;

      const correctIdx = QUIZ_QUESTIONS[qIdx].answer;
      quizAnswered.set(qIdx, oIdx === correctIdx);

      const siblings = quizContainer.querySelectorAll(`.quiz-opt[data-q="${qIdx}"]`);
      siblings.forEach((s) => {
        s.disabled = true;
        const idx = Number(s.dataset.o);
        if (idx === correctIdx) s.classList.add('correct');
        else if (idx === oIdx) s.classList.add('wrong');
      });

      document.getElementById(`qExplain-${qIdx}`).classList.add('show');

      const correctCount = [...quizAnswered.values()].filter(Boolean).length;
      quizScoreEl.textContent = `Score: ${correctCount} / ${QUIZ_QUESTIONS.length}`;
    });
  });
}

quizResetBtn.addEventListener('click', renderQuiz);
renderQuiz();
