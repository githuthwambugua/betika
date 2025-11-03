// server.js
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const sqlite3 = require("sqlite3").verbose();

const app = express();
app.use(cors());
app.use(express.json());

const SECRET = "demo_secret_key";

// Create SQLite database
const db = new sqlite3.Database("./demo.sqlite");
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    balance INTEGER
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS bets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    eventId TEXT,
    selection TEXT,
    stake INTEGER,
    status TEXT,
    FOREIGN KEY(userId) REFERENCES users(id)
  )`);
});

// Demo events
const events = [
  { id: "ev1", name: "Chelsea vs Arsenal", odds: { home: 1.8, draw: 3.0, away: 2.2 } },
  { id: "ev2", name: "Man Utd vs Liverpool", odds: { home: 2.0, draw: 3.1, away: 1.9 } },
];

// Helper: auth middleware
function auth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "No token" });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(403).json({ message: "Invalid token" });
  }
}

// Register
app.post("/api/register", async (req, res) => {
  const { username, password } = req.body;
  const hash = await bcrypt.hash(password, 10);
  db.run("INSERT INTO users (username, password, balance) VALUES (?, ?, ?)", [username, hash, 1000], (err) => {
    if (err) return res.status(400).json({ message: "Username exists" });
    res.json({ message: "Registered successfully" });
  });
});

// Login
app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  db.get("SELECT * FROM users WHERE username = ?", [username], async (err, user) => {
    if (!user) return res.status(400).json({ message: "User not found" });
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ message: "Wrong password" });
    const token = jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: "1h" });
    res.json({ token });
  });
});

// Get events
app.get("/api/events", (req, res) => res.json(events));

// Place bet
app.post("/api/bet", auth, (req, res) => {
  const { eventId, selection, stake } = req.body;
  db.get("SELECT * FROM users WHERE id = ?", [req.user.id], (err, user) => {
    if (user.balance < stake) return res.status(400).json({ message: "Not enough balance" });
    db.run("UPDATE users SET balance = balance - ? WHERE id = ?", [stake, req.user.id]);
    db.run("INSERT INTO bets (userId, eventId, selection, stake, status) VALUES (?, ?, ?, ?, 'pending')",
      [req.user.id, eventId, selection, stake]);
    res.json({ message: "Bet placed!" });
  });
});

// Get wallet
app.get("/api/wallet", auth, (req, res) => {
  db.get("SELECT balance FROM users WHERE id = ?", [req.user.id], (err, row) => {
    res.json({ balance: row.balance });
  });
});

// Admin: settle event manually
app.post("/api/admin/settle", (req, res) => {
  const { eventId, winningSelection } = req.body;
  db.all("SELECT * FROM bets WHERE eventId = ? AND status = 'pending'", [eventId], (err, bets) => {
    bets.forEach(bet => {
      if (bet.selection === winningSelection) {
        const ev = events.find(e => e.id === eventId);
        const odd = ev.odds[winningSelection];
        const winAmount = bet.stake * odd;
        db.run("UPDATE users SET balance = balance + ? WHERE id = ?", [winAmount, bet.userId]);
      }
      db.run("UPDATE bets SET status = 'settled' WHERE id = ?", [bet.id]);
    });
    res.json({ message: "Event settled" });
  });
});

app.listen(4000, () => console.log("✅ Backend running on http://localhost:4000"));
