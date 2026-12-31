require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const path = require("path");

const { apiAuth, adminAuth } = require("./middleware/auth");

const app = express();

if (!process.env.API_SECRET || !process.env.ADMIN_PASSWORD || !process.env.SESSION_SECRET) {
  throw new Error("Missing required environment variables.");
}

app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.use(session({
  name: "santa_admin",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 1000 * 60 * 60 * 4
  }
}));

app.use("/api", apiAuth);

app.use("/api/keys", require("./routes/keys"));
app.use("/api/scripts", require("./routes/scripts"));
app.use("/api/users", require("./routes/users"));
app.use("/api/tickets", require("./routes/ticket"));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5
});

app.post("/admin/login", loginLimiter, (req, res) => {
  if (req.body.password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({
      message: "INVALID_PASSWORD"
    });
  }

  req.session.admin = true;

  res.json({ success: true });
});

app.post("/admin/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("santa_admin");
    res.json({ success: true });
  });
});

app.get("/admin/data", adminAuth, (req, res) => {
  const db = require("./database");

  res.json({
    keys: db.prepare(
      "SELECT * FROM keys ORDER BY created_at DESC"
    ).all(),
    scripts: db.prepare(
      "SELECT name, created_at FROM scripts"
    ).all(),
    blacklist: db.prepare(
      "SELECT * FROM blacklist"
    ).all(),
    whitelist: db.prepare(
      "SELECT * FROM whitelist"
    ).all()
  });
});

app.use(express.static(path.join(__dirname, "../public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "SANTA BOT WEBSITE"
  });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`SANTA BOT WEBSITE running on port ${PORT}`);
});
