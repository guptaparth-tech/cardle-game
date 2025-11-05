// public/main.js — polished UI: board, keyboard, reveal, key memory, modals
(() => {
  const CARDS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const ROWS = 6, COLS = 5;

  // --- small helpers ---
  const $ = (sel, root=document) => root.querySelector(sel);
  const create = (tag, props={}) => { const el=document.createElement(tag); Object.assign(el, props); return el; };

  // websocket convenience
  function createWS(onopen,onmessage){
    const ws = new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/ws');
    ws.onopen = onopen;
    ws.onmessage = ev => { try { onmessage(JSON.parse(ev.data)); } catch(e){ console.warn('ws bad msg', e); } };
    return ws;
  }

  // --- modal builder (returns promise resolved with values) ---
  function showModal(title, inputs){
    return new Promise(resolve => {
      const modal = create('div',{className:'modal show'});
      const box = create('div',{className:'modal-box'});
      const h = create('h3'); h.textContent = title;
      box.appendChild(h);

      const row = create('div',{className:'modal-row'});
      const inputEls = [];
      inputs.forEach(inp=>{
        const i = create('input'); i.type='number'; i.min=0; i.max=4; i.placeholder = inp;
        inputEls.push(i); row.appendChild(i);
      });
      box.appendChild(row);

      const ok = create('button',{className:'key wide'}); ok.textContent='Confirm';
      ok.onclick = () => {
        const vals = inputEls.map(i => i.value === '' ? null : parseInt(i.value,10));
        document.body.removeChild(modal);
        resolve(vals);
      };
      box.appendChild(ok);

      modal.appendChild(box);
      document.body.appendChild(modal);
    });
  }

  // --- board builder ---
  function buildBoard(container){
    container.innerHTML = '';
    const rows = [];
    for(let r=0;r<ROWS;r++){
      const row = create('div',{className:'board-row'});
      for(let c=0;c<COLS;c++){
        const tile = create('div',{className:'tile'});
        const inner = create('div',{className:'tile-inner'});
        tile.appendChild(inner);
        row.appendChild(tile);
      }
      container.appendChild(row);
      rows.push(row);
    }
    return rows;
  }

  // --- keyboard builder (3 rows) ---
  function buildKeyboard(container, onKey){
    container.innerHTML = '';
    // layout: Row1 [A 2 3 4 5], Row2 [6 7 8 9 10], Row3 [J Q K  ⌫ ⏎]
    const r1 = ['A','2','3','4','5'];
    const r2 = ['6','7','8','9','10'];
    const r3 = ['J','Q','K','⌫','⏎'];

    [r1,r2,r3].forEach(arr=>{
      const row = create('div',{className:'k-row'});
      arr.forEach(k=>{
        const btn = create('button',{className:'key'});
        if(k==='⌫' || k==='⏎') btn.classList.add('wide');
        btn.textContent = k;
        btn.onclick = () => onKey(k);
        row.appendChild(btn);
      });
      container.appendChild(row);
    });
  }

  // tile reveal animation (sequential flip)
  function revealRow(rowEl, colors){
    const tiles = Array.from(rowEl.querySelectorAll('.tile'));
    tiles.forEach((tile, i) => {
      setTimeout(()=>{
        tile.classList.add('flipping');
        // half-rotation then set color on inner
        setTimeout(()=>{
          const inner = tile.querySelector('.tile-inner');
          // apply color classes: correct -> green, present -> yellow, absent -> gray
          if(colors[i] === 'green') { tile.classList.remove('absent','present'); tile.classList.add('correct'); }
          else if(colors[i] === 'yellow'){ tile.classList.remove('absent','correct'); tile.classList.add('present'); }
          else { tile.classList.remove('correct','present'); tile.classList.add('absent'); }
          tile.classList.remove('flipping');
          tile.classList.add('revealed');
        }, 170);
      }, i * 220);
    });
  }

  // set keyboard key class priority: correct > present > absent
  function updateKeyColors(keyboardRoot, keyStates){
    const btns = keyboardRoot.querySelectorAll('.key');
    btns.forEach(btn=>{
      const k = btn.textContent;
      // skip Enter/Backspace
      if(k==='⌫' || k==='⏎') return;
      const state = keyStates[k];
      btn.classList.remove('correct','present','absent');
      if(state === 'green') btn.classList.add('correct');
      else if(state === 'yellow') btn.classList.add('present');
      else if(state === 'gray') btn.classList.add('absent');
    });
  }

  // --- main team logic ---
  window.__cardle_init = function({ team }){
    // locate or build DOM pieces
    const appRoot = create('div',{className:'app'});
    document.body.innerHTML = ''; // clear body to control layout
    document.body.appendChild(appRoot);

    // header
    const header = create('div',{className:'header'});
    const left = create('div',{className:'header-left'});
    const title = create('div',{className:'title'}); title.textContent = `Cardle — Team ${team}`;
    const subtitle = create('div',{className:'subtitle'}); subtitle.textContent = 'Card cards: A,2,3,4,5,6,7,8,9,10,J,Q,K';
    left.appendChild(title); left.appendChild(subtitle);
    const status = create('div',{className:'status-row'});
    const roundChip = create('div',{className:'status-chip'}); roundChip.id = 'roundChip'; roundChip.textContent = 'Round: —';
    const phaseChip = create('div',{className:'status-chip'}); phaseChip.id = 'phaseChip'; phaseChip.textContent = 'Phase: idle';
    status.appendChild(roundChip); status.appendChild(phaseChip);
    header.appendChild(left); header.appendChild(status);
    appRoot.appendChild(header);

    // board panel
    const boardPanel = create('div',{className:'panel'});
    const boardContainer = create('div',{className:'board', id:'board'});
    boardPanel.appendChild(boardContainer);

    // hint bar
    const hint = create('div',{className:'hint'}); hint.textContent = 'Enter your secret first. Use the on-screen keyboard.';
    boardPanel.appendChild(hint);

    // actions
    const actions = create('div',{className:'actions'});
    const submitSecretBtn = create('button',{className:'key wide'}); submitSecretBtn.textContent = 'Lock Secret';
    const submitGuessBtn = create('button',{className:'key wide'}); submitGuessBtn.textContent = 'Submit Guess';
    submitGuessBtn.disabled = true; // not active until secret submitted
    actions.appendChild(submitSecretBtn); actions.appendChild(submitGuessBtn);
    boardPanel.appendChild(actions);

    // log panel
    const logPanel = create('div',{className:'panel'});
    const logTitle = create('div',{className:'title'}); logTitle.textContent = 'Activity';
    const logBox = create('div',{className:'', style:''});
    logBox.id = 'gameLog';
    logPanel.appendChild(logTitle); logPanel.appendChild(logBox);

    // keyboard container
    const kbContainer = create('div',{id:'keyboardContainer', className:'keyboard'});

    // append to app root
    appRoot.appendChild(boardPanel);
    appRoot.appendChild(kbContainer);
    appRoot.appendChild(logPanel);

    // build board and keyboard
    const rows = buildBoard(boardContainer);
    buildKeyboard(kbContainer, onKey);

    // websocket
    const ws = createWS(()=> ws.send(JSON.stringify({type:'join',team})), handleMessage);

    // state
    let secret = null;
    let secretLocked = false;
    let currentEntry = []; // collects keys for secret or guess
    let activeRowIndex = 0; // next row to write into; used for guess rows when feedback arrives
    let keyStates = {}; // map card -> 'green'|'yellow'|'gray' for keyboard

    function log(msg){
      const box = $('#gameLog'); const d = create('div'); d.textContent = msg;
      box.prepend(d);
    }

    // key handler
    function onKey(k){
      if(k === '⌫'){
        currentEntry.pop();
        renderTyping();
        return;
      }
      if(k === '⏎'){
        if(!secretLocked){
          // treat as lock secret attempt
          if(currentEntry.length !== COLS){ alert('Secret must be 5 cards'); return; }
          secret = currentEntry.slice();
          submitSecret();
          return;
        } else {
          if(currentEntry.length !== COLS){ alert('Guess must be 5 cards'); return; }
          submitGuess(currentEntry.slice());
          return;
        }
      }
      // normal card press
      if(currentEntry.length < COLS){
        currentEntry.push(k);
        renderTyping();
      }
    }

    // render current entry to the top empty row (visual cue)
    function renderTyping(){
      // show typed letters in a temporary small row at top (we use the first row index 0 as active writing target)
      // find the first non-used row from top (rows are used by revealed guesses). Simpler: show typing in a transient overlay row.
      // We'll place typing into the last row created (rows[ROWS-1]) while typing. But better UX: place into a dedicated "draft" row above board:
      let draft = $('#draftRow');
      if(!draft){
        draft = create('div',{id:'draftRow', className:'board-row'});
        for(let i=0;i<COLS;i++){
          const t = create('div',{className:'tile'});
          draft.appendChild(t);
        }
        boardContainer.insertBefore(draft, boardContainer.firstChild);
      }
      const tiles = Array.from(draft.querySelectorAll('.tile'));
      for(let i=0;i<COLS;i++){
        tiles[i].textContent = currentEntry[i] || '';
        tiles[i].className = 'tile'; // reset
      }
    }

    // submit secret
    function submitSecret(){
      secretLocked = true;
      submitSecretBtn.disabled = true;
      submitGuessBtn.disabled = false;
      currentEntry = [];
      // hide draft row after lock
      const dr = $('#draftRow'); if(dr) dr.remove();
      ws.send(JSON.stringify({type:'secret', team, secret}));
      log(`Secret submitted (locked).`);
    }

    // submit guess
    function submitGuess(guess){
      ws.send(JSON.stringify({type:'guess', team, guess}));
      log(`Guess submitted: ${guess.join(' ')}`);
      currentEntry = [];
      // clear draft row
      const dr = $('#draftRow'); if(dr) dr.remove();
    }

    // render feedback from server: when this team receives guessFeedback for itself
    function onFeedback(msg){
      // create a new row and reveal with colors
      const rowEl = create('div',{className:'board-row'});
      for(let i=0;i<COLS;i++){
        const tile = create('div',{className:'tile'});
        const inner = create('div',{className:'tile-inner'}); inner.textContent = msg.guess[i];
        tile.appendChild(inner);
        rowEl.appendChild(tile);
      }
      // prepend so newest first (like Wordle)
      boardContainer.insertBefore(rowEl, boardContainer.firstChild);
      revealRow(rowEl, msg.colors);

      // update keyboard states
      msg.guess.forEach((k, idx) => {
        const current = keyStates[k];
        // new state priority: green > yellow > gray
        const incoming = msg.colors[idx] === 'green' ? 'green' : (msg.colors[idx] === 'yellow' ? 'yellow' : 'gray');
        if(!current || (current === 'yellow' && incoming === 'green') || (current === 'gray' && (incoming === 'green' || incoming === 'yellow'))){
          keyStates[k] = incoming;
        }
      });
      updateKeyColors(kbContainer, keyStates);
    }

    // handle lock request (this team must lock opponent index)
    async function onLockRequest(forTeam){
      if(forTeam !== team) return;
      // wait a short moment so user can see feedback (server already delayed too)
      const vals = await showModal('Choose index to LOCK (0-4)', ['index']);
      const idx = vals[0];
      if(idx === null || isNaN(idx) || idx < 0 || idx > 4){ alert('Invalid'); return; }
      ws.send(JSON.stringify({type:'lock', team, lockedIndex: idx}));
      log(`Locked opponent index ${idx}`);
    }

    // handle swap request (this team must swap own secret)
    async function onSwapRequest(forTeam, lockedIndex){
      if(forTeam !== team) return;
      const vals = await showModal(`Opponent locked ${lockedIndex}. Choose two indices to SWAP`, ['i1','i2']);
      const [i1,i2] = vals;
      if([i1,i2].some(v=>v===null||isNaN(v)||v<0||v>4) || i1===i2 || i1===lockedIndex || i2===lockedIndex){
        alert('Invalid swap'); return;
      }
      ws.send(JSON.stringify({type:'swap', team, swap:[i1,i2]}));
      log(`Swapped indices ${i1}↔${i2}`);
    }

    // handle incoming WS messages
    function handleMessage(msg){
      if(msg.type === 'broadcast') log(msg.payload);
      if(msg.type === 'start'){ $('#roundChip').textContent = 'Round: 1'; $('#phaseChip').textContent='Phase: guessing'; }
      if(msg.type === 'turn'){ $('#roundChip').textContent = `Round: ${msg.turn}`; }
      if(msg.type === 'phase'){ $('#phaseChip').textContent = `Phase: ${msg.phase}`; }
      if(msg.type === 'guessFeedback' && msg.for === team) onFeedback(msg);
      if(msg.type === 'lockRequest') onLockRequest(msg.for);
      if(msg.type === 'swapRequest') onSwapRequest(msg.for, msg.lockedIndex);
      if(msg.type === 'gameEnd'){ log(`Game over. Winner: Team ${msg.winner}`); }
    }

    // wire up buttons too (in addition to keyboard Enter)
    submitSecretBtn.onclick = () => {
      if(!secretLocked){
        // if user typed something currently, use that; otherwise require they type using keyboard first
        if(currentEntry.length === COLS){
          secret = currentEntry.slice(); submitSecret();
        } else {
          alert('Type a full 5-card secret using the keyboard, then press Lock Secret (or press Enter).');
        }
      }
    };
    submitGuessBtn.onclick = () => {
      if(secretLocked){
        if(currentEntry.length === COLS) submitGuess(currentEntry.slice());
        else alert('Type a full 5-card guess using the keyboard.');
      }
    };

    // initial UI
    log('Connected. Waiting for players...');
  };

})();
