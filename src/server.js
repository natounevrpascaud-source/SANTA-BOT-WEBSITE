require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");

const { apiAuth, adminAuth } = require("./middleware/auth");

const app = express();

if (
  !process.env.API_SECRET ||
  !process.env.ADMIN_PASSWORD ||
  !process.env.SESSION_SECRET
) {
  throw new Error("Missing required environment variables.");
}

app.set("trust proxy", 1);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.use(session({
  name: "santa_admin",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 4
  }
}));

app.use("/api", apiAuth);

app.use("/api/keys", require("./routes/keys"));
app.use("/api/scripts", require("./routes/scripts"));
app.use("/api/users", require("./routes/users"));
app.use("/api/tickets", require("./routes/ticket"));

// ============ WEBHOOK ============
const SCRIPT_WEBHOOK_URL =
  "https://discord.com/api/webhooks/1588035487959097354/iykaGTWfkE62MPubEhpapKQQIZHoOEVJ9hFllatjMBFjyXhtsj9jC0sFuI7qsxP6z0po";

// ============ RAW PRIVATE LINKS ============
const rawLinks = new Map(); // token -> { discordId, scriptName, key, createdAt }

app.post("/api/scripts/raw-link", apiAuth, (req, res) => {
  const { discordId, scriptName } = req.body;
  if (!discordId || !scriptName) {
    return res.status(400).json({ message: "MISSING_FIELDS" });
  }

  const db = require("./database");

  const blacklistRow = db.prepare(
    "SELECT * FROM blacklist WHERE discord_id = ? AND (script_name IS NULL OR script_name = ?)"
  ).get(discordId, scriptName);

  if (blacklistRow) return res.status(403).json({ message: "BLACKLISTED" });

  const keyRow = db.prepare(
    "SELECT * FROM keys WHERE discord_id = ? AND (script_name IS NULL OR script_name = ?)"
  ).get(discordId, scriptName);

  const keyValid =
    keyRow &&
    !keyRow.frozen &&
    (!keyRow.expires_at || Date.now() < keyRow.expires_at);

  const whitelistRow = db.prepare(
    "SELECT * FROM whitelist WHERE discord_id = ? AND (script_name IS NULL OR script_name = ?)"
  ).get(discordId, scriptName);

  if (!keyValid && !whitelistRow) {
    return res.status(403).json({ message: "ACCESS_DENIED" });
  }

  const scriptRow = db.prepare("SELECT name, code FROM scripts WHERE name = ?").get(scriptName);
  if (!scriptRow) return res.status(404).json({ message: "SCRIPT_NOT_FOUND" });

  const token = crypto
    .createHash("sha256")
    .update(`${discordId}:${scriptName}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 40);

  rawLinks.set(token, {
    discordId,
    scriptName,
    key: keyValid ? keyRow.key : null,
    isWhitelist: !keyValid && Boolean(whitelistRow),
    createdAt: Date.now(),
  });

  const base =
    process.env.PUBLIC_BASE_URL ||
    `${req.protocol}://${req.get("host")}`;

  res.json({ url: `${base.replace(/\/$/, "")}/raw/${token}` });
});

// Sert le code source + webhook + vérifs
app.get("/raw/:token", (req, res) => {
  const link = rawLinks.get(req.params.token);
  if (!link) return res.status(404).type("text/plain").send("-- invalid raw link");

  const db = require("./database");

  const blacklistRow = db.prepare(
    "SELECT * FROM blacklist WHERE discord_id = ? AND (script_name IS NULL OR script_name = ?)"
  ).get(link.discordId, link.scriptName);

  if (blacklistRow) {
    return res.status(403).type("text/plain").send(
      `-- SANTA: You are blacklisted from ${link.scriptName}`
    );
  }

  // Vérifie key frozen / expired au moment de la requête
  if (link.key) {
    const keyRow = db.prepare("SELECT * FROM keys WHERE key = ?").get(link.key);
    if (!keyRow) {
      return res.status(403).type("text/plain").send(
        `-- SANTA: Key invalid or expired`
      );
    }
    if (keyRow.frozen) {
      return res.status(403).type("text/plain").send(
        `-- SANTA: keyshare detected - key freezed`
      );
    }
    if (keyRow.expires_at && Date.now() >= keyRow.expires_at) {
      return res.status(403).type("text/plain").send(
        `-- SANTA: Key invalid or expired`
      );
    }
  }

  const scriptRow = db.prepare("SELECT code FROM scripts WHERE name = ?").get(link.scriptName);
  if (!scriptRow || !scriptRow.code) {
    return res.status(404).type("text/plain").send("-- script not found");
  }

  const apiBase = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`;
  const verifyUrl = `${apiBase.replace(/\/$/, "")}/api/keys/verify-device`;
  const keyForLoader = link.key || "";
  const isWhitelist = !link.key;

  // Si whitelist : juste webhook + exécution normale (pas de vérif HWID)
  if (isWhitelist) {
    const whitelistBlock = `
-- ============================================
-- SANTA LOADER (whitelist)
-- ============================================
task.defer(function()
  pcall(function()
    local http = game:GetService("HttpService")
    local HWID = tostring(game:GetService("RbxAnalyticsService"):GetClientId())
    local data = http:JSONEncode({
      username = "SANTA BOT",
      embeds = {{
        title = "Whitelist Execution",
        color = 3447003,
        fields = {
          { name = "Script", value = "${link.scriptName}" },
          { name = "Discord ID", value = "${link.discordId}" },
          { name = "HWID", value = HWID }
        },
        timestamp = os.date("!%Y-%m-%dT%H:%M:%SZ")
      }}
    })
    http:PostAsync("${SCRIPT_WEBHOOK_URL}", data)
  end)
end)
`;
    return res.type("text/plain").send(scriptRow.code + whitelistBlock);
  }

  // Mode key : vérif HWID + webhook. Si invalid/expired/keyshare -> remplace tout par Kick.
  const keyLoader = `
-- ============================================
-- SANTA LOADER (key mode)
-- ============================================
task.spawn(function()
  local HWID = tostring(game:GetService("RbxAnalyticsService"):GetClientId())
  local ok, res = pcall(function()
    return game:HttpGet("${verifyUrl}?key=${encodeURIComponent(keyForLoader)}&hwid=" .. HWID)
  end)

  local text = tostring(res or "")
  local player = game:GetService("Players").LocalPlayer

  -- Keyshare détecté -> freeze + kick
  if ok and string.find(text, "FROZEN", 1, true) then
    -- Envoie une alerte webhook
    pcall(function()
      local http = game:GetService("HttpService")
      local data = http:JSONEncode({
        username = "SANTA BOT",
        embeds = {{
          title = "Keyshare detected - Key freezed",
          color = 15158332,
          fields = {
            { name = "Script", value = "${link.scriptName}" },
            { name = "Discord ID", value = "${link.discordId}" },
            { name = "Key", value = "${keyForLoader}" },
            { name = "HWID", value = HWID }
          },
          timestamp = os.date("!%Y-%m-%dT%H:%M:%SZ")
        }}
      })
      http:PostAsync("${SCRIPT_WEBHOOK_URL}", data)
    end)
    player:Kick("Keyshare detected - Key freezed")
    return
  end

  -- Key invalid ou expirée -> Kick avec toute la source remplacée
  if not ok or not string.find(text, "OK", 1, true) then
    pcall(function()
      local http = game:GetService("HttpService")
      local data = http:JSONEncode({
        username = "SANTA BOT",
        embeds = {{
          title = "Key invalid or expired",
          color = 15158332,
          fields = {
            { name = "Script", value = "${link.scriptName}" },
            { name = "Discord ID", value = "${link.discordId}" },
            { name = "Key", value = "${keyForLoader}" },
            { name = "HWID", value = HWID }
          },
          timestamp = os.date("!%Y-%m-%dT%H:%M:%SZ")
        }}
      })
      http:PostAsync("${SCRIPT_WEBHOOK_URL}", data)
    end)
    player:Kick("Key invalid or expired")
    return
  end

  -- OK -> envoie le webhook d'exécution normale
  pcall(function()
    local http = game:GetService("HttpService")
    local data = http:JSONEncode({
      username = "SANTA BOT",
      embeds = {{
        title = "Script Executed",
        color = 15158332,
        fields = {
          { name = "Script", value = "${link.scriptName}" },
          { name = "Discord ID", value = "${link.discordId}" },
          { name = "Key", value = "${keyForLoader}" },
          { name = "HWID", value = HWID }
        },
        timestamp = os.date("!%Y-%m-%dT%H:%M:%SZ")
      }}
    })
    http:PostAsync("${SCRIPT_WEBHOOK_URL}", data)
  end)
end)
`;

  res.type("text/plain").send(scriptRow.code + keyLoader);
});

// ============ ADMIN ============
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false
});

app.post("/admin/login", loginLimiter, (req, res, next) => {
  if (req.body.password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ message: "INVALID_PASSWORD" });
  }

  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.admin = true;
    req.session.save(err => {
      if (err) return next(err);
      res.json({ success: true });
    });
  });
});

app.post("/admin/logout", (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie("santa_admin", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/"
    });
    res.json({ success: true });
  });
});

app.get("/admin/check", adminAuth, (req, res) => {
  res.json({ authenticated: true });
});

app.get("/admin/data", adminAuth, (req, res) => {
  const db = require("./database");
  res.json({
    keys: db.prepare("SELECT * FROM keys ORDER BY created_at DESC").all(),
    scripts: db.prepare("SELECT name, created_at FROM scripts").all(),
    blacklist: db.prepare("SELECT * FROM blacklist").all(),
    whitelist: db.prepare("SELECT * FROM whitelist").all()
  });
});

// ============ STATIC FILES ============
app.use(express.static(path.join(__dirname, "../public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

app.get("/health", (req, res) => {
  res.json({ ok: true, service: "SANTA BOT WEBSITE" });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`SANTA BOT WEBSITE running on port ${PORT}`);
});
