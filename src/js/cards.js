/* ── 分類卡牌：情境卡配對類別卡，以 Leitner 盒子安排複習 ── */
const CARD_ROUND = 10;                    // 每局張數
const CARD_INTERVALS = [0, 1, 3, 7, 14];  // 盒子 0–4 的複習間隔（天）
const CARD_MAX_BOX = CARD_INTERVALS.length - 1;
const DAY_MS = 86400000;

const Cards = { deckId: null, queue: [], index: 0, score: 0, combo: 0, maxCombo: 0, results: [], answered: false };

function cardDecks() {
  return window.__CARDS?.decks || [];
}

function findDeck(id) {
  return cardDecks().find(d => d.id === id);
}

// np_cards：{ 卡片 id: { b: 盒子, n: 下次複習時間, s: 作答次數, c: 答對次數 } }
function loadCardProgress() {
  try {
    return JSON.parse(localStorage.getItem('np_cards')) || {};
  } catch {
    return {};
  }
}

function deckStats(deck, prog, now) {
  let boxes = 0, due = 0, seen = 0;
  deck.cards.forEach(c => {
    const r = prog[c.id];
    if (!r) return;
    seen++;
    boxes += r.b;
    if (r.n <= now) due++;
  });
  return { total: deck.cards.length, seen, due, mastery: Math.round(boxes / (deck.cards.length * CARD_MAX_BOX) * 100) };
}

// 優先順序：到期（盒子低的先）→ 沒看過 → 其餘依下次複習時間
function pickCards(items, n, prog, now) {
  const ranked = items.map(item => {
    const r = prog[item.card.id];
    const rank = !r ? [1, Math.random()] : r.n <= now ? [0, r.b + Math.random()] : [2, r.n];
    return { item, rank };
  });
  ranked.sort((x, y) => x.rank[0] - y.rank[0] || x.rank[1] - y.rank[1]);
  const pick = ranked.slice(0, n).map(x => x.item);
  shuffle(pick);
  return pick;
}

function questionLabel(id) {
  const q = State.allQuestions.find(x => x.id === id);
  return q ? `${q.year} 年${q.exam_type}第 ${q.number} 題` : '';
}

// ── 牌組選擇 ──
function renderCardsHome() {
  const prog = loadCardProgress();
  const now = Date.now();
  const decks = cardDecks();
  const totalDue = decks.reduce((n, d) => n + deckStats(d, prog, now).due, 0);
  setEl('cards-due-count', totalDue);
  document.getElementById('cards-review-btn').disabled = !totalDue;

  const groups = [...new Set(decks.map(d => d.group))];
  document.getElementById('cards-deck-list').innerHTML = groups.map(g => `
    <div class="deck-group-title">${g}</div>
    <div class="deck-grid">${decks.filter(d => d.group === g).map(d => {
      const st = deckStats(d, prog, now);
      return `<button class="deck-tile" onclick="startCardDeck('${d.id}')">
        <span class="deck-tile-icon">${d.icon}</span>
        <span class="deck-tile-name">${d.name}</span>
        <span class="deck-tile-meta">${st.total} 張・精熟 ${st.mastery}%${st.due ? `・<span class="deck-tile-due">待複習 ${st.due}</span>` : ''}</span>
        <span class="deck-tile-bar"><span class="deck-tile-fill" style="--pct:${st.mastery}%"></span></span>
      </button>`;
    }).join('')}</div>`).join('');
}

function openCards() {
  showScreen('cards');
  renderCardsHome();
}

// ── 開局 ──
function startCardDeck(deckId) {
  const deck = findDeck(deckId);
  if (!deck) return;
  Cards.deckId = deckId;
  const items = deck.cards.map(card => ({ card, deck }));
  beginCardRound(pickCards(items, CARD_ROUND, loadCardProgress(), Date.now()));
}

function startCardReview() {
  const prog = loadCardProgress();
  const now = Date.now();
  const due = cardDecks().flatMap(deck => deck.cards.filter(c => prog[c.id]?.n <= now).map(card => ({ card, deck })));
  if (!due.length) { showToast('目前沒有待複習的卡片'); return; }
  Cards.deckId = null;
  beginCardRound(pickCards(due, CARD_ROUND, prog, now));
}

function beginCardRound(queue) {
  Object.assign(Cards, { queue, index: 0, score: 0, combo: 0, maxCombo: 0, results: [], answered: false });
  showScreen('cards-play');
  document.getElementById('cards-result').classList.add('hidden');
  document.getElementById('cards-table').classList.remove('hidden');
  renderCardTurn();
}

// ── 出牌 ──
function renderCardTurn() {
  const { card, deck } = Cards.queue[Cards.index];
  Cards.answered = false;
  setEl('cards-progress', `${Cards.index + 1} / ${Cards.queue.length}`);
  setEl('cards-score', Cards.score);
  setEl('cards-combo', Cards.combo > 1 ? `🔥 ×${Cards.combo}` : '');
  document.getElementById('cards-situation').className = 'situation-card deal';
  document.getElementById('cards-situation').innerHTML = `
    <div class="situation-deck">${deck.icon} ${deck.name}</div>
    <div class="situation-text">${card.text}</div>
    <div class="situation-ask">${deck.intro}</div>`;
  document.getElementById('cards-hand').innerHTML = deck.categories.map((c, i) => `
    <button class="cat-card" data-key="${c.key}" onclick="playCategory('${c.key}')">
      <span class="cat-card-num">${i + 1}</span>
      <span class="cat-card-name">${c.name}</span>
      <span class="cat-card-hint">${c.hint}</span>
    </button>`).join('');
  document.getElementById('cards-feedback').classList.add('hidden');
}

function playCategory(key) {
  if (Cards.answered) return;
  Cards.answered = true;
  const { card, deck } = Cards.queue[Cards.index];
  const correct = key === card.answer;
  const now = Date.now();

  const prog = loadCardProgress();
  const r = prog[card.id] || { b: 0, n: 0, s: 0, c: 0 };
  r.s++;
  if (correct) { r.c++; r.b = Math.min(r.b + 1, CARD_MAX_BOX); } else r.b = 0;
  r.n = now + CARD_INTERVALS[r.b] * DAY_MS;
  prog[card.id] = r;
  safeSet('np_cards', JSON.stringify(prog));

  if (correct) {
    Cards.combo++;
    Cards.maxCombo = Math.max(Cards.maxCombo, Cards.combo);
    Cards.score += 100 + 20 * Math.min(Cards.combo - 1, 10);
  } else Cards.combo = 0;
  Cards.results.push({ card, deck, chosen: key, correct });

  document.querySelectorAll('#cards-hand .cat-card').forEach(b => {
    b.disabled = true;
    if (b.dataset.key === card.answer) b.classList.add('is-right');
    else if (b.dataset.key === key) b.classList.add('is-wrong');
    else b.classList.add('is-dim');
  });
  document.getElementById('cards-situation').className = `situation-card ${correct ? 'win' : 'miss'}`;
  setEl('cards-score', Cards.score);
  setEl('cards-combo', Cards.combo > 1 ? `🔥 ×${Cards.combo}` : '');

  const answer = deck.categories.find(c => c.key === card.answer);
  const sources = (card.qids || []).map(questionLabel).filter(Boolean);
  const fb = document.getElementById('cards-feedback');
  fb.className = `cards-feedback ${correct ? 'is-right' : 'is-wrong'}`;
  fb.innerHTML = `
    <div class="cards-feedback-title">${correct ? '✓ 正確！' : `✗ 應為「${answer.name}」`}</div>
    <div class="cards-feedback-why">${card.why}</div>
    ${sources.length ? `<div class="cards-feedback-src">出處：${sources.join('、')}</div>` : ''}
    <button class="btn btn-primary btn-sm cards-next" onclick="nextCard()">${Cards.index + 1 < Cards.queue.length ? '下一張 →' : '看結果 →'}</button>`;
}

function nextCard() {
  if (!Cards.answered) return;
  Cards.index++;
  if (Cards.index >= Cards.queue.length) showCardResult();
  else renderCardTurn();
}

// ── 結算 ──
function showCardResult() {
  const total = Cards.results.length;
  const right = Cards.results.filter(x => x.correct).length;
  const pct = Math.round(right / total * 100);
  const stars = pct === 100 ? 3 : pct >= 80 ? 2 : pct >= 60 ? 1 : 0;
  const missed = Cards.results.filter(x => !x.correct);
  const prog = loadCardProgress();
  const now = Date.now();
  const decks = [...new Set(Cards.results.map(x => x.deck))];

  document.getElementById('cards-table').classList.add('hidden');
  const box = document.getElementById('cards-result');
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="cards-result-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
    <div class="cards-result-score">${Cards.score} 分</div>
    <div class="cards-result-meta">答對 ${right} / ${total}（${pct}%）・最高連擊 ${Cards.maxCombo}</div>
    <div class="cards-result-decks">${decks.map(d => `${d.icon} ${d.name} 精熟 ${deckStats(d, prog, now).mastery}%`).join('<br>')}</div>
    ${missed.length ? `<div class="cards-missed-title">需要再看的卡片</div>${missed.map(x => `
      <div class="cards-missed">
        <div class="cards-missed-text">${x.card.text}</div>
        <div class="cards-missed-answer">→ ${x.deck.categories.find(c => c.key === x.card.answer).name}</div>
        <div class="cards-missed-why">${x.card.why}</div>
      </div>`).join('')}` : '<div class="cards-perfect">全部答對，這些卡片會延後再出現。</div>'}
    <div class="cards-result-actions">
      <button class="btn btn-primary" onclick="${Cards.deckId ? `startCardDeck('${Cards.deckId}')` : 'startCardReview()'}">🃏 再來一局</button>
      ${roundQuestionIds().length ? `<button class="btn btn-secondary" onclick="practiceCardQuestions()">⚔️ 練習相關考題（${roundQuestionIds().length} 題）</button>` : ''}
      <button class="btn btn-secondary" onclick="openCards()">← 牌組</button>
    </div>`;

  unlockCardAchievement('card_first');
  if (decks.some(d => d.cards.every(c => prog[c.id]?.b >= CARD_MAX_BOX))) unlockCardAchievement('card_master');
}

// 答錯卡片的出處題目；全對時用本局全部卡片的出處
function roundQuestionIds() {
  const missed = Cards.results.filter(x => !x.correct);
  return [...new Set((missed.length ? missed : Cards.results).flatMap(x => x.card.qids || []))];
}

function practiceCardQuestions() {
  const ids = new Set(roundQuestionIds());
  const pool = State.allQuestions.filter(q => ids.has(q.id));
  if (!pool.length) return;
  shuffle(pool);
  State.mode = 'cards';
  State.selectedCount = pool.length;
  beginSession(pool);
}

function unlockCardAchievement(key) {
  if (State.achievements[key]) return;
  State.achievements[key] = { date: new Date().toISOString() };
  showToast(`${ACHIEVEMENTS[key].icon} 成就解鎖：${ACHIEVEMENTS[key].name}`);
  saveProgress();
}

// ── 鍵盤：1–6 出牌，Enter／→ 下一張 ──
function handleCardKeys(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (!document.getElementById('screen-cards-play')?.classList.contains('active')) return;
  if (!document.getElementById('cards-result').classList.contains('hidden')) return;
  const n = Number(e.key);
  const cats = Cards.queue[Cards.index]?.deck.categories || [];
  if (n >= 1 && n <= cats.length && !Cards.answered) { e.preventDefault(); playCategory(cats[n - 1].key); return; }
  if ((e.key === 'Enter' || e.key === 'ArrowRight') && Cards.answered) { e.preventDefault(); nextCard(); }
}
document.addEventListener('keydown', handleCardKeys);
