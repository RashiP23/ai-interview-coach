// ============================================================
//  APP.JS — Ace Your Interview
//  Changes: Siri-like voice, 3-page flow, white theme,
//           colorful unique stats (donut + lollipop + timeline + radar)
// ============================================================

// ---- state ----
let currentDomain   = null;
let currentQList    = [];
let currentQIdx     = 0;
let recognition     = null;
let synth           = window.speechSynthesis;
let isRecording     = false;
let liveTxt         = "";
let sessionResults  = [];
let resumeQuestions = [];
let resumeText      = "";

// ---- colors for charts ----
const CHART_COLORS = ['#5b5ef4','#ff6b6b','#0dcfb4','#ffb300','#9b59f4'];

// ---- dom shorthand ----
let $ = null;

// ============================================================
//  BOOT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  $ = id => document.getElementById(id);
  buildDomainGrid();
  initSpeechRec();

  $('btn-back').addEventListener('click', goHome);
  $('mic-btn').addEventListener('click', toggleMic);
  $('btn-submit').addEventListener('click', submitAnswer);
  $('btn-skip').addEventListener('click', skipQ);
  $('btn-next').addEventListener('click', nextQ);
});

// ============================================================
//  PAGE NAVIGATION
// ============================================================
function showPage(id) {
  document.querySelectorAll('.page').forEach(p => {
    p.classList.remove('active');
    p.style.display = 'none';
  });
  const target = document.getElementById(id);
  target.style.display = 'block';
  void target.offsetWidth;
  target.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function goToHero()    { showPage('page-hero'); }
function goToDomains() { showPage('page-domains'); }
function goHome() {
  synth.cancel();
  stopRec();
  currentDomain   = null;
  resumeText      = "";
  resumeQuestions = [];
  document.querySelectorAll('.domain-card').forEach(c => c.classList.remove('selected'));
  showPage('page-hero');
}

// ============================================================
//  DOMAIN GRID
// ============================================================
function buildDomainGrid() {
  const grid = document.getElementById('domain-grid');
  grid.innerHTML = '';

  Object.entries(DOMAINS).forEach(([key, d], i) => {
    if (d.isResumeBased) return;
    const card = document.createElement('div');
    card.className  = 'domain-card';
    card.style.cssText = `--cc:${d.color}; animation-delay:${i * 0.03}s`;
    card.innerHTML  = `
      <span class="domain-icon">${d.icon}</span>
      <div class="domain-name">${d.label}</div>
      <div class="domain-count">${d.questions.length}+ questions</div>
    `;
    card.addEventListener('click', () => pickDomain(key, card));
    grid.appendChild(card);
  });

  // Resume upload zone
  const rz = document.getElementById('resume-zone');
  rz.addEventListener('dragover', e => { e.preventDefault(); rz.classList.add('dragging'); });
  rz.addEventListener('dragleave', () => rz.classList.remove('dragging'));
  rz.addEventListener('drop', e => {
    e.preventDefault(); rz.classList.remove('dragging');
    if (e.dataTransfer.files[0]) handleResumeFile(e.dataTransfer.files[0]);
  });
  document.getElementById('resume-input').addEventListener('change', e => {
    if (e.target.files[0]) handleResumeFile(e.target.files[0]);
  });
}

function pickDomain(key, card) {
  document.querySelectorAll('.domain-card').forEach(c => c.classList.remove('selected'));
  card.classList.add('selected');
  currentDomain = key;
  setTimeout(() => launchInterview(), 260);
}

// ============================================================
//  RESUME
// ============================================================
async function handleResumeFile(file) {
  const fnEl = document.getElementById('resume-fname');
  const ftEl = document.getElementById('resume-fname-text');
  fnEl.style.display = 'inline-flex';
  ftEl.textContent   = file.name;

  let text = file.type === 'text/plain' ? await file.text() : await readFileAsText(file);
  if (!text || text.length < 30) {
    text = prompt('We could not auto-read this file.\nPlease paste your resume text:') || '';
  }
  resumeText = text.trim();
  if (resumeText.length < 20) {
    showToast('⚠️ Resume text too short. Try a .txt file.');
    return;
  }
  showToast('✅ Resume loaded! Generating questions…');
  await generateResumeQuestions(resumeText);
  currentDomain = 'resume';
  setTimeout(() => launchInterview(), 300);
}

function readFileAsText(file) {
  return new Promise(res => {
    const r = new FileReader();
    r.onload  = e => res(e.target.result || '');
    r.onerror = () => res('');
    r.readAsText(file);
  });
}

async function generateResumeQuestions(text) {
  showToast('🤖 AI is reading your resume…');
  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        messages: [{ role: 'user', content:
          `You are an expert technical interviewer. Based on the following resume, generate exactly 8 highly specific conversational interview questions that probe the candidate's actual experience, projects and skills. Return ONLY a valid JSON array of 8 question strings, no markdown, no extra text.\n\nRESUME:\n${text.substring(0,3000)}`
        }]
      })
    });
    const data  = await resp.json();
    const raw   = (data.content || []).map(c => c.text || '').join('');
    const clean = raw.replace(/```json|```/g, '').trim();
    resumeQuestions = JSON.parse(clean);
    DOMAINS.resume.questions = resumeQuestions;
    showToast(`✅ ${resumeQuestions.length} personalised questions ready!`);
  } catch (err) {
    resumeQuestions = [
      'Walk me through your most significant project mentioned in your resume.',
      'What technical skills from your resume do you feel strongest in?',
      'Tell me about a challenging problem you solved in your most recent role.',
      'How did you grow professionally in your last position?',
      'What tools and technologies have you worked with most extensively?',
      'Describe the impact of your work at your previous company.',
      'What achievement on your resume are you most proud of?',
      'How do your past experiences prepare you for this new role?'
    ];
    DOMAINS.resume.questions = resumeQuestions;
    showToast('✅ 8 resume questions ready!');
  }
}

// ============================================================
//  LAUNCH INTERVIEW
// ============================================================
function launchInterview() {
  const d    = DOMAINS[currentDomain];
  const pool = [...d.questions];
  shuffle(pool);
  currentQList   = pool.slice(0, 8);
  currentQIdx    = 0;
  sessionResults = [];

  $('room-icon').textContent  = d.icon;
  $('room-title').textContent = d.label;
  $('room-sub').textContent   = `${currentQList.length} questions · AI voice interview`;

  $('results-pane').classList.remove('active');
  $('results-pane').innerHTML = '';

  showPage('page-interview');
  loadQ();
}

// ============================================================
//  QUESTION FLOW
// ============================================================
function loadQ() {
  resetMic();
  liveTxt = '';

  const q     = currentQList[currentQIdx];
  const total = currentQList.length;

  $('q-num').textContent = `Q ${currentQIdx + 1} / ${total}`;
  $('q-text').textContent = q;
  $('progress-fill').style.width = `${(currentQIdx / total) * 100}%`;

  // progress dots
  const dotsEl = $('q-dots');
  if (dotsEl) {
    dotsEl.innerHTML = currentQList.map((_, i) =>
      `<div class="q-dot ${i < currentQIdx ? 'done' : i === currentQIdx ? 'current' : ''}"></div>`
    ).join('');
  }

  $('transcript-box').innerHTML = '<span class="t-ph">Your answer will appear here as you speak…</span>';
  $('transcript-box').classList.remove('live');
  $('btn-next').style.display   = 'none';
  $('btn-submit').style.display = 'inline-block';
  $('btn-skip').style.display   = 'inline-block';
  $('btn-submit').disabled      = true;

  setAiLabel('Getting ready…', false, false);
  setTimeout(() => speakQ(q), 500);
}

// ============================================================
//  SIRI-LIKE VOICE (female, clear, natural English)
// ============================================================
function speakQ(text) {
  if (!synth) { setAiLabel('Ready — tap mic to answer', false, false); return; }
  synth.cancel();

  const utt    = new SpeechSynthesisUtterance(text);
  utt.lang     = 'en-US';
  utt.rate     = 0.88;   // slightly slower = clearer
  utt.pitch    = 1.1;    // slightly higher = more feminine/Siri-like
  utt.volume   = 1;

  // Voice selection — prefer Google/Natural female English voices
  function pickVoice() {
    const voices = synth.getVoices();
    // Priority order: female natural voices first
    const priority = [
      v => /Samantha/i.test(v.name),              // macOS Siri
      v => /Google US English/i.test(v.name),      // Chrome US
      v => /Karen/i.test(v.name),                   // macOS AU female
      v => /Moira/i.test(v.name),                   // macOS IR female
      v => /Fiona/i.test(v.name),                   // macOS SC female
      v => /Victoria/i.test(v.name),                // macOS female
      v => /Google UK English Female/i.test(v.name),// Chrome UK female
      v => /Microsoft Zira/i.test(v.name),          // Windows Cortana female
      v => /Microsoft Aria/i.test(v.name),          // Windows Neural female
      v => /en-US/i.test(v.lang) && /female/i.test(v.name),
      v => /en-US/i.test(v.lang),
      v => /en/i.test(v.lang),
    ];
    for (const test of priority) {
      const v = voices.find(test);
      if (v) return v;
    }
    return null;
  }

  const chosen = pickVoice();
  if (chosen) utt.voice = chosen;

  setAvatarSpeaking(true);
  setAiLabel('Asking your question…', true, false);
  $('mic-btn').disabled = true;

  utt.onend = utt.onerror = () => {
    setAvatarSpeaking(false);
    setAiLabel('Listening — tap mic & speak your answer', false, true);
    $('mic-btn').disabled = false;
  };

  // Chrome lazily loads voices — retry if empty
  if (synth.getVoices().length === 0) {
    synth.onvoiceschanged = () => {
      const v2 = pickVoice();
      if (v2) utt.voice = v2;
      synth.speak(utt);
    };
  } else {
    synth.speak(utt);
  }
}

// ============================================================
//  SPEECH RECOGNITION
// ============================================================
function initSpeechRec() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { showToast('⚠️ Speech recognition requires Chrome or Edge.'); return; }

  recognition = new SR();
  recognition.continuous     = true;
  recognition.interimResults = true;
  recognition.lang           = 'en-US';

  recognition.onresult = e => {
    let interim = '', final = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) final   += r[0].transcript + ' ';
      else           interim += r[0].transcript;
    }
    if (final) liveTxt += final;

    const box = $('transcript-box');
    box.classList.add('live');
    box.innerHTML = `${escHtml(liveTxt)}<span style="color:#a9b2c8">${escHtml(interim)}</span><span class="t-cursor"></span>`;
    if (liveTxt.trim()) $('btn-submit').disabled = false;
  };

  recognition.onerror = e => {
    if (e.error === 'not-allowed') showToast('🎤 Microphone access denied.');
    else if (e.error !== 'no-speech') showToast(`Mic error: ${e.error}`);
    stopRec();
  };

  recognition.onend = () => { if (isRecording) recognition.start(); };
}

function toggleMic() { isRecording ? stopRec() : startRec(); }

function startRec() {
  if (!recognition) { showToast('Speech API unavailable.'); return; }
  isRecording = true;
  recognition.start();
  $('mic-btn').classList.add('recording');
  $('mic-btn').querySelector('.mic-icon').textContent = '🔴';
  $('mic-hint').textContent = 'Recording… tap to stop';
  $('mic-hint').className   = 'mic-label on';
  setAiLabel('Recording your answer…', false, true);
  document.getElementById('soundwave').classList.add('active');
}

function stopRec() {
  isRecording = false;
  if (recognition) { try { recognition.stop(); } catch(e){} }
  $('mic-btn').classList.remove('recording');
  $('mic-btn').querySelector('.mic-icon').textContent = '🎤';
  $('mic-hint').textContent = 'Answer recorded — submit when ready';
  $('mic-hint').className   = 'mic-label done';
  setAiLabel('Done — submit or re-record', false, false);
  document.getElementById('soundwave').classList.remove('active');
}

function resetMic() {
  isRecording = false;
  if (recognition) { try { recognition.stop(); } catch(e){} }
  const btn = $('mic-btn');
  if (btn) { btn.classList.remove('recording'); btn.querySelector('.mic-icon').textContent = '🎤'; btn.disabled = false; }
  const hint = $('mic-hint');
  if (hint) { hint.textContent = 'Tap to record your answer'; hint.className = 'mic-label'; }
  document.getElementById('soundwave').classList.remove('active');
  liveTxt = '';
}

// ============================================================
//  SUBMIT / SKIP / NEXT
// ============================================================
function submitAnswer() {
  stopRec();
  const ans = liveTxt.trim();
  if (!ans) { showToast('⚠️ No answer recorded. Please use the mic.'); return; }
  const result = analyzeAnswer(ans, currentDomain);
  sessionResults.push({ question: currentQList[currentQIdx], result });
  renderResults(result);
}

function skipQ() {
  stopRec();
  sessionResults.push({ question: currentQList[currentQIdx], result: null });
  advanceQ();
}

function nextQ() { advanceQ(); }

function advanceQ() {
  currentQIdx++;
  if (currentQIdx >= currentQList.length) {
    finalReport();
  } else {
    $('results-pane').classList.remove('active');
    $('results-pane').innerHTML = '';
    loadQ();
  }
}

// ============================================================
//  PER-QUESTION RESULTS — colorful donuts + lollipop bars
// ============================================================
function renderResults(r) {
  $('progress-fill').style.width = `${((currentQIdx + 1) / currentQList.length) * 100}%`;
  $('btn-submit').style.display  = 'none';
  $('btn-skip').style.display    = 'none';
  $('btn-next').style.display    = 'inline-block';
  $('btn-next').textContent      = currentQIdx + 1 < currentQList.length ? 'Next →' : '🏁 Final Report';

  const metrics = [
    { label:'Selection %',  val:r.selectionChance,    color:'#5b5ef4', suffix:'%' },
    { label:'Vocabulary',   val:r.vocabulary.score,   color:'#0dcfb4', suffix:''  },
    { label:'Fluency',      val:r.fluency.score,      color:'#ff6b6b', suffix:''  },
    { label:'Tech Match',   val:r.technical.score,    color:'#ffb300', suffix:''  },
  ];

  $('results-pane').innerHTML = `
    <div class="results-heading">📊 Your Answer Analysis</div>

    <!-- Donut scorecards -->
    <div class="scorecard-row">
      ${metrics.map(m => donutCard(m.label, m.val, m.color, m.suffix)).join('')}
      ${boolCard('Confident?', r.confidence.isConfident)}
      ${plainCard('Words', r.wordCount, '#9b59f4', 'spoken')}
    </div>

    <!-- Lollipop bar chart -->
    <div class="chart-box">
      <div class="chart-heading"><div class="ch-dot" style="background:#5b5ef4"></div>Performance Breakdown</div>
      <div class="lollipop-chart">
        ${[
          {label:'Selection %', val:r.selectionChance,  color:'#5b5ef4'},
          {label:'Vocabulary',  val:r.vocabulary.score, color:'#0dcfb4'},
          {label:'Fluency',     val:r.fluency.score,    color:'#ff6b6b'},
          {label:'Tech Match',  val:r.technical.score,  color:'#ffb300'},
          {label:'Confidence',  val:r.confidence.score, color:'#9b59f4'},
        ].map(lollipopRow).join('')}
      </div>
    </div>

    <!-- Filler words -->
    <div class="filler-box">
      <div class="filler-hrow">
        <div class="filler-title">🗣️ Filler Word Analysis</div>
        <div class="filler-count ${r.fillers.count === 0 ? 'good' : 'bad'}">
          ${r.fillers.count === 0 ? '0 fillers ✓' : `${r.fillers.count} filler${r.fillers.count>1?'s':''} · ${r.fillers.percentage}%`}
        </div>
      </div>
      ${r.fillers.count === 0
        ? `<div class="filler-ok">✅ No filler words detected — excellent fluency!</div>`
        : `<div class="filler-chips">${r.fillers.found.map(f =>
            `<span class="filler-chip">"${f.word}" × ${f.count}</span>`).join('')}</div>`
      }
    </div>

    <!-- Transcript -->
    <div class="t-result">
      <div class="t-result-lbl">📝 Your Transcript</div>
      <div class="t-result-txt">${escHtml(r.transcript)}</div>
    </div>
  `;

  $('results-pane').classList.add('active');
  animateCharts();
  $('results-pane').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ============================================================
//  FINAL REPORT
// ============================================================
function finalReport() {
  const answered = sessionResults.filter(r => r.result);
  if (!answered.length) { goHome(); return; }

  const avg = fn => answered.reduce((s, r) => s + fn(r.result), 0) / answered.length;
  const avgSel  = Math.round(avg(r => r.selectionChance));
  const avgVoc  = Math.round(avg(r => r.vocabulary.score));
  const avgFlu  = Math.round(avg(r => r.fluency.score));
  const avgTech = Math.round(avg(r => r.technical.score));
  const avgConf = Math.round(avg(r => r.confidence.score));
  const avgFill = avg(r => r.fillers.count).toFixed(1);
  const confYes = answered.filter(r => r.result.confidence.isConfident).length;

  const verdict = avgSel >= 70 ? 'Strong Candidate 🚀' : avgSel >= 50 ? 'Moderate Performance 💪' : 'Keep Practicing 📚';
  const vCls    = avgSel >= 70 ? 'v-strong' : avgSel >= 50 ? 'v-moderate' : 'v-weak';

  $('q-num').textContent  = 'Session Complete';
  $('q-text').textContent = `You answered ${answered.length} of ${currentQList.length} questions.`;
  $('progress-fill').style.width = '100%';
  $('btn-submit').style.display  = 'none';
  $('btn-skip').style.display    = 'none';
  $('btn-next').style.display    = 'none';
  $('transcript-box').innerHTML  = '<span class="t-ph">🎉 Interview complete! See your full report below.</span>';

  // update progress dots — all done
  const dotsEl = $('q-dots');
  if (dotsEl) dotsEl.innerHTML = currentQList.map(() => '<div class="q-dot done"></div>').join('');

  $('results-pane').innerHTML = `
    <!-- Final banner -->
    <div class="final-hero-card">
      <div class="final-emoji">🏆</div>
      <h2>Final Interview Report</h2>
      <p>${DOMAINS[currentDomain].label} · ${answered.length} questions answered</p>
      <div class="verdict ${vCls}">${verdict}</div>
    </div>

    <div class="results-heading">📊 Overall Scores</div>
    <!-- Donut row -->
    <div class="scorecard-row">
      ${donutCard('Selection %',  avgSel,  '#5b5ef4', '%')}
      ${donutCard('Vocabulary',   avgVoc,  '#0dcfb4', '')}
      ${donutCard('Fluency',      avgFlu,  '#ff6b6b', '')}
      ${donutCard('Tech Match',   avgTech, '#ffb300', '')}
      ${boolCard('Confident', confYes > answered.length / 2)}
      ${plainCard('Avg Fillers', avgFill, parseFloat(avgFill) > 5 ? '#ff6b6b' : '#22c55e', 'per Q')}
    </div>

    <!-- Lollipop avg breakdown -->
    <div class="chart-box">
      <div class="chart-heading"><div class="ch-dot" style="background:#0dcfb4"></div>Average Performance</div>
      <div class="lollipop-chart">
        ${[
          {label:'Selection %', val:avgSel,  color:'#5b5ef4'},
          {label:'Vocabulary',  val:avgVoc,  color:'#0dcfb4'},
          {label:'Fluency',     val:avgFlu,  color:'#ff6b6b'},
          {label:'Tech Match',  val:avgTech, color:'#ffb300'},
          {label:'Confidence',  val:avgConf, color:'#9b59f4'},
        ].map(lollipopRow).join('')}
      </div>
    </div>

    <!-- Radar chart -->
    <div class="radar-card">
      <div class="chart-heading" style="justify-content:center"><div class="ch-dot" style="background:#9b59f4"></div>Skill Radar</div>
      <canvas class="radar-cvs" id="radar-cvs" width="280" height="280"></canvas>
    </div>

    <!-- Per-question timeline -->
    <div class="chart-box">
      <div class="chart-heading"><div class="ch-dot" style="background:#ff6b6b"></div>Selection % Per Question</div>
      <div class="timeline-chart" id="timeline-chart">
        ${answered.map((r, i) => {
          const v = r.result.selectionChance;
          const c = v >= 70 ? '#22c55e' : v >= 50 ? '#ffb300' : '#ff6b6b';
          return `<div class="tcol">
            <div class="tcol-bar-wrap">
              <div class="tcol-bar" data-h="${v}" data-val="${v}" style="background:linear-gradient(180deg,${c},${c}88)"></div>
            </div>
            <div class="tcol-lbl">Q${i+1}</div>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="final-actions">
      <button class="btn-retry-final" onclick="retryDomain()">🔁 Retry Domain</button>
      <button class="btn-home-final"  onclick="goHome()">🏠 Back to Home</button>
    </div>
  `;

  $('results-pane').classList.add('active');

  requestAnimationFrame(() => setTimeout(() => {
    animateCharts();
    animateTimeline();
    drawRadar('radar-cvs', {
      Selection: avgSel,
      Vocabulary: avgVoc,
      Fluency: avgFlu,
      Tech: avgTech,
      Confidence: avgConf
    });
  }, 80));

  $('results-pane').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ============================================================
//  CHART COMPONENT HELPERS
// ============================================================
function donutCard(label, val, color, suffix) {
  const r    = 34;
  const circ = 2 * Math.PI * r;
  const arc  = (val / 100) * circ;
  return `
    <div class="scorecard" style="--sc-color:${color}">
      <div class="scorecard-lbl">${label}</div>
      <div class="donut-wrap">
        <svg class="donut-svg" viewBox="0 0 80 80">
          <circle class="donut-bg"  cx="40" cy="40" r="${r}"/>
          <circle class="donut-arc" cx="40" cy="40" r="${r}"
            stroke="${color}"
            stroke-dasharray="${circ}"
            stroke-dashoffset="${circ}"
            data-target="${arc}"
          />
        </svg>
        <div class="donut-label" style="color:${color}">${val}${suffix}</div>
      </div>
    </div>`;
}

function boolCard(label, yes) {
  const col  = yes ? '#22c55e' : '#ff6b6b';
  const icon = yes ? '✅' : '❌';
  return `
    <div class="scorecard scorecard-bool" style="--sc-color:${col}">
      <div class="scorecard-lbl">${label}</div>
      <div class="bool-icon">${icon}</div>
      <div class="bool-text" style="color:${col}">${yes ? 'YES' : 'NO'}</div>
    </div>`;
}

function plainCard(label, val, color, sub) {
  return `
    <div class="scorecard" style="--sc-color:${color}">
      <div class="scorecard-lbl">${label}</div>
      <div style="font-family:'Sora',sans-serif;font-size:1.8rem;font-weight:800;color:${color};margin:16px 0 6px">${val}</div>
      <div style="font-size:.72rem;color:var(--text-dim)">${sub}</div>
    </div>`;
}

function lollipopRow(b) {
  return `
    <div class="lollipop-row">
      <div class="lollipop-label">${b.label}</div>
      <div class="lollipop-track">
        <div class="lollipop-fill" data-width="${b.val}"
          style="background:linear-gradient(90deg,${b.color}88,${b.color})"></div>
      </div>
      <div class="lollipop-val" style="color:${b.color}">${b.val}</div>
    </div>`;
}

// ============================================================
//  CHART ANIMATIONS
// ============================================================
function animateCharts() {
  requestAnimationFrame(() => {
    document.querySelectorAll('.donut-arc').forEach(el => {
      const t    = parseFloat(el.dataset.target) || 0;
      const circ = 2 * Math.PI * 34;
      el.style.strokeDashoffset = circ - t;
    });
    document.querySelectorAll('.lollipop-fill').forEach(el => {
      el.style.width = (el.dataset.width || 0) + '%';
    });
  });
}

function animateTimeline() {
  document.querySelectorAll('.tcol-bar').forEach(el => {
    const h = parseFloat(el.dataset.h) || 0;
    el.style.height = h + '%';
  });
}

// ============================================================
//  RADAR CHART — pure canvas, vivid colors, white bg
// ============================================================
function drawRadar(canvasId, data) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx  = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2;
  const R  = Math.min(W, H) * 0.33;

  const keys  = Object.keys(data);
  const vals  = Object.values(data);
  const n     = keys.length;
  const step  = (Math.PI * 2) / n;
  const ringColors = ['#eeeeff','#dddeff','#cccdff','#bbbcff','#aaaaff'];

  let prog = 0;
  const DUR = 90;

  function draw() {
    prog = Math.min(prog + 1, DUR);
    const t = prog / DUR;
    ctx.clearRect(0, 0, W, H);

    // rings
    [1,.8,.6,.4,.2].forEach((frac, idx) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = step * i - Math.PI / 2;
        const x = cx + Math.cos(a) * R * frac;
        const y = cy + Math.sin(a) * R * frac;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = '#e0e3f5';
      ctx.lineWidth   = 1;
      ctx.stroke();
      ctx.fillStyle   = ringColors[idx] || 'transparent';
      ctx.fill();
    });

    // spokes
    for (let i = 0; i < n; i++) {
      const a = step * i - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.strokeStyle = '#d0d4ee';
      ctx.lineWidth   = 1;
      ctx.stroke();
    }

    // data polygon
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = step * i - Math.PI / 2;
      const v = (vals[i] / 100) * t;
      const x = cx + Math.cos(a) * R * v;
      const y = cy + Math.sin(a) * R * v;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();

    // vivid gradient fill
    const grd = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    grd.addColorStop(0,   'rgba(91,94,244,0.3)');
    grd.addColorStop(0.5, 'rgba(13,207,180,0.3)');
    grd.addColorStop(1,   'rgba(255,107,107,0.3)');
    ctx.fillStyle   = grd;
    ctx.fill();
    ctx.strokeStyle = '#5b5ef4';
    ctx.lineWidth   = 2.5;
    ctx.stroke();

    // data points — colored dots
    const ptColors = ['#5b5ef4','#0dcfb4','#ff6b6b','#ffb300','#9b59f4'];
    for (let i = 0; i < n; i++) {
      const a = step * i - Math.PI / 2;
      const v = (vals[i] / 100) * t;
      const x = cx + Math.cos(a) * R * v;
      const y = cy + Math.sin(a) * R * v;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle   = ptColors[i % ptColors.length];
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth   = 2;
      ctx.stroke();
    }

    // labels with colored backgrounds
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a  = step * i - Math.PI / 2;
      const lx = cx + Math.cos(a) * (R + 26);
      const ly = cy + Math.sin(a) * (R + 26);

      // pill background
      const lbl   = keys[i];
      ctx.font     = 'bold 12px Sora, sans-serif';
      const tw     = ctx.measureText(lbl).width;
      const pw     = tw + 14; const ph = 20;
      ctx.fillStyle = ptColors[i % ptColors.length] + '22';
      ctx.beginPath();
      ctx.roundRect(lx - pw/2, ly - ph/2, pw, ph, 5);
      ctx.fill();

      ctx.fillStyle = ptColors[i % ptColors.length];
      ctx.fillText(lbl, lx, ly);
    }

    if (prog < DUR) requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}

// ============================================================
//  UI HELPERS
// ============================================================
function setAvatarSpeaking(yes) {
  const el = document.getElementById('ai-avatar');
  if (el) el.classList.toggle('speaking', yes);
  document.getElementById('soundwave').classList.toggle('active', yes);
}

function setAiLabel(text, speaking, listening) {
  const el = $('ai-label');
  if (!el) return;
  el.textContent = text;
  el.className   = 'ai-status-label' +
    (speaking  ? ' speaking'  : '') +
    (listening ? ' listening' : '');
}

function showToast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3500);
}

function escHtml(s) {
  return (s || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ============================================================
//  NAV HELPERS
// ============================================================
function retryDomain() {
  if (currentDomain) launchInterview();
  else goHome();
}

// ============================================================
//  UTILS
// ============================================================
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}