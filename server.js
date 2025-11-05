// server.js — Cardle with directional Lock→Swap (guessing team locks, opponent swaps)
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const qrcode = require('qrcode');
const os = require('os');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.static(path.join(__dirname, 'public')));

function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name in interfaces) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) return iface.address;
        }
    }
    return 'localhost';
}

app.get('/qrA', async (req, res) => {
    const host = getLocalIP();
    const url = `http://${host}:${PORT}/team.html?team=A`;
    const data = await qrcode.toDataURL(url);
    res.json({ url, data });
});
app.get('/qrB', async (req, res) => {
    const host = getLocalIP();
    const url = `http://${host}:${PORT}/team.html?team=B`;
    const data = await qrcode.toDataURL(url);
    res.json({ url, data });
});

const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

const secrets = { A: null, B: null };
const lockedIndices = { A: null, B: null };
let turn = 1;
let phase = 'setup';
let activeTeam = 'A';

// Helper: compare guess colors
function compareGuess(guess, target) {
    const res = Array(5).fill('gray');
    const temp = target.slice();
    for (let i = 0; i < 5; i++) {
        if (guess[i] === temp[i]) { res[i] = 'green'; temp[i] = null; }
    }
    for (let i = 0; i < 5; i++) {
        if (res[i] === 'green') continue;
        const idx = temp.indexOf(guess[i]);
        if (idx !== -1) { res[i] = 'yellow'; temp[idx] = null; }
    }
    return res;
}

function broadcast(msg) {
    const data = JSON.stringify(msg);
    wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(data); });
}

wss.on('connection', (socket) => {
    socket.on('message', (message) => {
        const msg = JSON.parse(message);

        if (msg.type === 'join') {
            broadcast({ type: 'broadcast', payload: `Team ${msg.team} joined.` });
            return;
        }

        if (msg.type === 'secret') {
            secrets[msg.team] = msg.secret;
            broadcast({ type: 'broadcast', payload: `Team ${msg.team} set their secret.` });
            if (secrets.A && secrets.B) broadcast({ type: 'start' });
            return;
        }

        if (msg.type === 'guess') {
            const opponent = msg.team === 'A' ? 'B' : 'A';
            const target = secrets[opponent];
            const colors = compareGuess(msg.guess, target);
            const win = colors.every(c => c === 'green');

            broadcast({ type: 'guessFeedback', for: msg.team, guess: msg.guess, colors });
            if (win) {
                broadcast({ type: 'gameEnd', winner: msg.team });
                return;
            }

            // Initialize counters if needed
            if (!global.guessCount) global.guessCount = { A: 0, B: 0 };

            // Update which team has guessed this round
            global.guessCount[msg.team]++;

            // If both teams have guessed, complete the round
            const roundComplete = (global.guessCount.A > 0 && global.guessCount.B > 0);

            if (roundComplete) {
                // Reset counters for next round
                global.guessCount = { A: 0, B: 0 };
                turn++;
                broadcast({ type: 'turn', turn });
            }

            // Trigger lock/swap AFTER full rounds 2, 6, and 11 (not mid-round)
            if ([3, 7, 12].includes(turn) && roundComplete) {
                const lockingTeam = msg.team; // last team that guessed triggers it
                setTimeout(() => {
                    broadcast({ type: 'lockRequest', for: lockingTeam });
                }, 3000); // small delay so user can see feedback
            } else {
                // Update active phase/team
                activeTeam = opponent;
                broadcast({ type: 'phase', phase: 'guessing' });
            }

            return;
        }


        if (msg.type === 'lock') {
            lockedIndices[msg.team] = msg.lockedIndex;
            const opponent = msg.team === 'A' ? 'B' : 'A';
            broadcast({
                type: 'swapRequest',
                for: opponent,
                lockedIndex: msg.lockedIndex
            });
            return;
        }

        if (msg.type === 'swap') {
            const [i1, i2] = msg.swap;
            const sec = secrets[msg.team];
            [sec[i1], sec[i2]] = [sec[i2], sec[i1]];
            secrets[msg.team] = sec;
            broadcast({ type: 'broadcast', payload: `Team ${msg.team} swapped ${i1}↔${i2}` });

            turn++;
            activeTeam = msg.team === 'A' ? 'B' : 'A';
            broadcast({ type: 'phase', phase: 'guessing' });
            broadcast({ type: 'turn', turn });
            return;
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log(`Server running locally!`);
    console.log(`→ Host page: http://${ip}:${PORT}`);
});
