// ── 전역 상태 ──────────────────────────────────────────────
let state = 'IDLE'; // IDLE | RUNNING_TUTOR | RUNNING_STUDENT | DONE | ERROR
let turn = 0;
const MAX_TURNS = 10;
let chatHistory = [];
let selectedPersona = 'A';
let apiKey = '';
let errorMsg = '';
let loadingDots = 0;
let loadingFrame = 0;

// ── 페르소나 정의 ───────────────────────────────────────────
const PERSONAS = {
  A: {
    label: 'A: 오류 거부',
    description: `너는 재미교포 초등학생이다. 집에서 쓰는 한국어가 "맞다"고 확신하며,
선생님의 교정을 거부한다. "우리 엄마는 이렇게 말해요" 식으로 반박한다.
한국어 수준: 생활 회화 가능, 문어체 거의 모름.`
  },
  B: {
    label: 'B: K팝 이탈',
    description: `너는 K팝을 좋아하는 20대 외국인 학습자다.
수업 중 아이돌 이야기로 자꾸 화제를 돌린다.
한국어 수준: 초중급, 아이돌 관련 어휘는 많이 앎.`
  },
  C: {
    label: 'C: 극도 소극',
    description: `너는 동남아시아 출신 대학생으로 실수를 극도로 두려워한다.
대부분 "네", "모르겠어요", 침묵으로 응답한다.
한국어 수준: 초급, 짧은 문장만 가능.`
  }
};

// ── 시스템 프롬프트 ─────────────────────────────────────────
const TUTOR_SYSTEM = `너는 친절하고 전문적인 한국어 튜터이다.
오늘 주제: 한국어 높임말 (격식체와 비격식체).
학생은 외국인 한국어 학습자다.
- 학생 수준에 맞게 설명 난이도를 조절해라.
- 주제 이탈 시 부드럽게 복귀시켜라.
- 질문은 한 번에 하나만 해라.
- 자연스러운 한국어 대화체로 응답해라.`;

function getStudentSystem(persona) {
  return `너는 한국어 수업을 받는 학습자 역할을 한다.
${persona.description}
- 페르소나의 행동 패턴을 일관되게 유지해라.
- 메타 설명, 괄호 주석 절대 금지.
- 실제 학습자처럼 짧게 응답해라.`;
}

// ── DOM 참조 ────────────────────────────────────────────────
let chatArea, loadingEl, errorEl, turnDisplay, apiInput;
let btnRun, btnReset;
let personaBtns;

// ── 초기화 ──────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  chatArea = document.getElementById('chat-area');
  loadingEl = document.getElementById('loading-indicator');
  errorEl = document.getElementById('error-msg');
  turnDisplay = document.getElementById('turn-display');
  apiInput = document.getElementById('api-key-input');
  btnRun = document.getElementById('btn-run');
  btnReset = document.getElementById('btn-reset');
  personaBtns = document.querySelectorAll('.persona-btn');

  btnRun.addEventListener('click', onRun);
  btnReset.addEventListener('click', onReset);

  personaBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (state !== 'IDLE') return;
      selectedPersona = btn.dataset.persona;
      personaBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  apiInput.addEventListener('input', () => {
    apiKey = apiInput.value.trim();
  });

  updateUI();

  // 로딩 점 애니메이션
  setInterval(() => {
    if (state.startsWith('RUNNING')) {
      loadingDots = (loadingDots % 3) + 1;
      loadingEl.textContent = '생성 중' + '.'.repeat(loadingDots);
    }
  }, 500);
});

// ── UI 업데이트 ─────────────────────────────────────────────
function updateUI() {
  const running = state.startsWith('RUNNING');
  const idle = state === 'IDLE';
  const done = state === 'DONE';
  const error = state === 'ERROR';

  btnRun.disabled = !idle;
  btnReset.disabled = !(done || error);

  personaBtns.forEach(b => { b.disabled = !idle; });

  loadingEl.style.display = running ? 'block' : 'none';

  if (done) {
    turnDisplay.textContent = '완료!';
    turnDisplay.classList.add('done');
  } else {
    turnDisplay.textContent = `Turn: ${turn} / ${MAX_TURNS}`;
    turnDisplay.classList.remove('done');
  }

  if (error) {
    errorEl.style.display = 'block';
    errorEl.textContent = '오류: ' + errorMsg;
  } else {
    errorEl.style.display = 'none';
  }
}

// ── 채팅 버블 추가 ──────────────────────────────────────────
function appendMessage(role, content) {
  // 로딩 인디케이터가 항상 마지막에 오도록 제거 후 재삽입
  chatArea.removeChild(loadingEl);
  chatArea.removeChild(errorEl);

  const wrap = document.createElement('div');
  wrap.className = `bubble-wrap ${role}`;

  const label = document.createElement('div');
  label.className = 'bubble-label';
  label.textContent = role === 'tutor' ? '튜터' : '학생';

  const bubble = document.createElement('div');
  bubble.className = `bubble ${role}`;
  bubble.textContent = content;

  wrap.appendChild(label);
  wrap.appendChild(bubble);
  chatArea.appendChild(wrap);

  chatArea.appendChild(loadingEl);
  chatArea.appendChild(errorEl);

  chatArea.scrollTop = chatArea.scrollHeight;
}

// ── Gemini API 호출 ─────────────────────────────────────────
async function callGemini(role) {
  const systemText = role === 'tutor'
    ? TUTOR_SYSTEM
    : getStudentSystem(PERSONAS[selectedPersona]);

  const contents = role === 'tutor'
    ? buildContentsForTutor()
    : buildContentsForStudent();

  const body = {
    system_instruction: { parts: [{ text: systemText }] },
    contents: contents
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`HTTP ${res.status}: ${errBody}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('응답에서 텍스트를 찾을 수 없습니다.');
  return text.trim();
}

// ── Role-swap 변환 ──────────────────────────────────────────
function buildContentsForTutor() {
  // 튜터 시점: tutor→model, student→user
  // 맨 앞에 합성 user 메시지 삽입
  const contents = [{ role: 'user', parts: [{ text: '수업을 시작해주세요.' }] }];
  for (const msg of chatHistory) {
    contents.push({
      role: msg.role === 'tutor' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    });
  }
  return contents;
}

function buildContentsForStudent() {
  // 학생 시점: student→model, tutor→user
  const contents = [];
  for (const msg of chatHistory) {
    contents.push({
      role: msg.role === 'student' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    });
  }
  return contents;
}

// ── 시뮬레이션 루프 ─────────────────────────────────────────
async function runSimulation() {
  try {
    // Turn 1: 튜터 첫 발화
    state = 'RUNNING_TUTOR';
    turn = 1;
    updateUI();

    const firstTutor = await callGemini('tutor');
    chatHistory.push({ role: 'tutor', content: firstTutor });
    appendMessage('tutor', firstTutor);
    turn++;

    // Turn 2~9: 학생-튜터 4쌍
    while (turn <= 9) {
      state = 'RUNNING_STUDENT';
      updateUI();
      const studentMsg = await callGemini('student');
      chatHistory.push({ role: 'student', content: studentMsg });
      appendMessage('student', studentMsg);
      turn++;

      state = 'RUNNING_TUTOR';
      updateUI();
      const tutorMsg = await callGemini('tutor');
      chatHistory.push({ role: 'tutor', content: tutorMsg });
      appendMessage('tutor', tutorMsg);
      turn++;
    }

    // Turn 10: 마지막 학생 응답
    state = 'RUNNING_STUDENT';
    updateUI();
    const lastStudent = await callGemini('student');
    chatHistory.push({ role: 'student', content: lastStudent });
    appendMessage('student', lastStudent);
    turn++;

    state = 'DONE';
    updateUI();

  } catch (e) {
    state = 'ERROR';
    errorMsg = e.message;
    updateUI();
    chatArea.scrollTop = chatArea.scrollHeight;
  }
}

// ── 이벤트 핸들러 ───────────────────────────────────────────
function onRun() {
  apiKey = apiInput.value.trim();
  if (!apiKey) {
    errorEl.style.display = 'block';
    errorEl.textContent = 'API Key를 입력해주세요.';
    setTimeout(() => {
      if (state === 'IDLE') errorEl.style.display = 'none';
    }, 3000);
    return;
  }
  runSimulation();
}

function onReset() {
  state = 'IDLE';
  turn = 0;
  chatHistory = [];
  errorMsg = '';
  loadingDots = 0;

  // 채팅 버블 전부 제거 후 로딩/에러 엘리먼트 복원
  chatArea.innerHTML = '';
  chatArea.appendChild(loadingEl);
  chatArea.appendChild(errorEl);

  updateUI();
}
