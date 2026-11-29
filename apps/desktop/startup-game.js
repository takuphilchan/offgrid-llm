'use strict';

// The two startup documents replay the same short round from the player's moves.
(() => {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const words = {
    en: ['Tic-tac-toe','You’re X. Pick a square.','You win.','OffGrid wins.','It’s a draw.','Play again'],
    fr: ['Morpion','Vous jouez X. Choisissez une case.','Vous avez gagné.','OffGrid a gagné.','Match nul.','Rejouer'],
    ar: ['إكس أو','أنت X. اختر مربعًا.','فزت!','فاز OffGrid.','تعادل.','العب مجددًا'],
    sw: ['Tatu mfululizo','Wewe ni X. Chagua kisanduku.','Umeshinda.','OffGrid imeshinda.','Sare.','Cheza tena'],
    zu: ['Okuthathu emgqeni','Ungu-X. Khetha isikwele.','Unqobile.','I-OffGrid inqobile.','Niyalingana.','Dlala futhi'],
    sn: ['Zvitatu mumutsara','Uri X. Sarudza bhokisi.','Wakunda.','OffGrid yakunda.','Mangange.','Tamba zvakare'],
    nd: ['Okuthathu emzileni','Ungu-X. Khetha isikwele.','Unqobile.','I-OffGrid inqobile.','Lilingene.','Dlala njalo'],
    es: ['Tres en raya','Juegas con X. Elige una casilla.','Has ganado.','Gana OffGrid.','Empate.','Volver a jugar'],
    de: ['Tic-Tac-Toe','Du spielst X. Wähle ein Feld.','Du gewinnst.','OffGrid gewinnt.','Unentschieden.','Noch einmal'],
    pt: ['Jogo do galo','Jogas com X. Escolhe uma casa.','Ganhaste.','O OffGrid ganhou.','Empate.','Jogar de novo'],
    it: ['Tris','Sei X. Scegli una casella.','Hai vinto.','Vince OffGrid.','Pareggio.','Rigioca'],
    ru: ['Крестики-нолики','Вы играете крестиками. Выберите клетку.','Вы выиграли.','OffGrid выиграл.','Ничья.','Играть ещё'],
    uk: ['Хрестики-нулики','Ви граєте хрестиками. Виберіть клітинку.','Ви виграли.','OffGrid виграв.','Нічия.','Грати ще'],
    tr: ['XOX','X ile oynuyorsun. Bir kare seç.','Kazandın.','OffGrid kazandı.','Berabere.','Tekrar oyna'],
    'zh-Hans': ['井字棋','你执 X。点一个空格。','你赢了。','OffGrid 赢了。','平局。','再玩一局'],
    'zh-Hant': ['井字棋','你執 X。點一個空格。','你贏了。','OffGrid 贏了。','平局。','再玩一局'],
    ja: ['三目並べ','あなたは X です。マスを選んでください。','あなたの勝ち。','OffGrid の勝ち。','引き分け。','もう一度'],
    ko: ['틱택토','X로 플레이합니다. 칸을 고르세요.','이겼어요.','OffGrid가 이겼어요.','무승부예요.','다시 하기'],
    hi: ['टिक-टैक-टो','आप X हैं। एक खाना चुनें।','आप जीत गए।','OffGrid जीत गया।','खेल बराबरी पर रहा।','फिर खेलें'],
    bn: ['টিক-ট্যাক-টো','আপনি X। একটি ঘর বাছুন।','আপনি জিতেছেন।','OffGrid জিতেছে।','ড্র হয়েছে।','আবার খেলুন'],
    ta: ['டிக் டாக் டோ','நீங்கள் X. ஒரு கட்டத்தைத் தேர்வுசெய்க.','நீங்கள் வென்றீர்கள்.','OffGrid வென்றது.','சமநிலை.','மீண்டும் விளையாடு'],
    ur: ['ٹک ٹیک ٹو','آپ X ہیں۔ ایک خانہ چنیں۔','آپ جیت گئے۔','OffGrid جیت گیا۔','برابری۔','دوبارہ کھیلیں'],
    fa: ['دوز','شما X هستید. یک خانه را انتخاب کنید.','شما بردید.','OffGrid برد.','مساوی.','بازی دوباره'],
    he: ['איקס עיגול','אתם X. בחרו משבצת.','ניצחתם.','OffGrid ניצח.','תיקו.','שחקו שוב'],
    id: ['Tiga segaris','Anda X. Pilih kotak.','Anda menang.','OffGrid menang.','Seri.','Main lagi'],
    vi: ['Cờ ca-rô','Bạn đi X. Chọn một ô.','Bạn thắng.','OffGrid thắng.','Hòa.','Chơi lại'],
    th: ['โอเอกซ์','คุณเล่น X เลือกช่องว่าง','คุณชนะ','OffGrid ชนะ','เสมอ','เล่นอีกครั้ง'],
    fil: ['Tic-tac-toe','Ikaw ang X. Pumili ng kahon.','Panalo ka.','Panalo ang OffGrid.','Tabla.','Maglaro muli']
  };
  function winningLine(board) {
    return lines.find(([a,b,c]) => board[a] && board[a] === board[b] && board[a] === board[c]);
  }
  function reply(board) {
    for (const mark of ['O','X']) {
      for (const line of lines) {
        const empty = line.find(i => !board[i]);
        if (empty !== undefined && line.filter(i => board[i] === mark).length === 2) return empty;
      }
    }
    return [4,0,2,6,8,1,3,5,7].find(i => !board[i]);
  }
  function replay(moves) {
    if (typeof moves !== 'string' || !/^[0-8]{0,5}$/.test(moves)) return null;
    const board = Array(9).fill('');
    for (const digit of moves) {
      const i = Number(digit);
      if (board[i] || winningLine(board)) return null;
      board[i] = 'X';
      if (!winningLine(board)) {
        const next = reply(board);
        if (next !== undefined) board[next] = 'O';
      }
    }
    return board;
  }
  function mount(host, {locale, onCommit} = {}) {
    if (!host) return;
    host.innerHTML = '<div class="game-heading"><div><h2></h2><p class="game-status" role="status"></p></div><button type="button" class="game-replay" hidden><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a8 8 0 1 1 .7 6M4 4v6h6"/></svg></button></div><div class="game-board" role="group"></div>';
    const group = host.querySelector('.game-board'), status = host.querySelector('.game-status');
    const restart = host.querySelector('.game-replay'), events = new AbortController();
    let moves = '', board = replay(''), edited = false;
    const cells = board.map((_, i) => {
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'game-cell';
      cell.addEventListener('click', () => {
        const next = replay(moves + i);
        if (next) commit(moves + i, next);
      }, {signal:events.signal});
      group.append(cell);
      return cell;
    });
    function paint() {
      const language = Object.hasOwn(words, locale) ? locale : locale?.split('-')[0];
      const labels = words[language] || words.en;
      const numbers = new Intl.NumberFormat(labels === words.en ? 'en' : language);
      const line = winningLine(board), finished = !!line || board.every(Boolean);
      host.querySelector('h2').textContent = labels[0];
      group.setAttribute('aria-label', labels[0]);
      cells.forEach((cell, i) => {
        cell.textContent = board[i]; cell.dataset.mark = board[i];
        cell.toggleAttribute('data-win', !!line?.includes(i));
        cell.setAttribute('aria-disabled', String(finished || !!board[i]));
        cell.setAttribute('aria-label', [numbers.format(i+1),board[i]].filter(Boolean).join(' · '));
      });
      status.textContent = labels[line ? (board[line[0]] === 'X' ? 2 : 3) : finished ? 4 : 1];
      restart.title = labels[5]; restart.setAttribute('aria-label', labels[5]); restart.hidden = !finished;
    }
    function commit(value, next) {
      edited = true; moves = value; board = next; paint(); onCommit?.(moves);
    }
    restart.addEventListener('click', () => { commit('', replay('')); cells[0].focus(); }, {signal:events.signal});
    paint();
    return {
      setLocale(value) { if (locale !== value) { locale = value; paint(); } },
      restore(value) { const next = !edited && replay(value); if (next) { moves = value; board = next; paint(); } },
      dispose() { events.abort(); }
    };
  }
  window.OffGridGame = {mount};
})();
