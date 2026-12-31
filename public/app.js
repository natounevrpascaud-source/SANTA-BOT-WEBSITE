const $ = id => document.getElementById(id);

let dashboardData = { keys: [], scripts: [], blacklist: [], whitelist: [] };

/* ===== TES IMAGES ===== */
const SUGAR_CANDY_IMG =
  "https://instasize.com/api/image/6ac6b2aecee198e03a0ae1bc27a4bb2882a930bc46df518d78c58444e6f0b772.jpeg";

const SYMBOL_URLS = [
  "https://instasize.com/api/image/db4050d60d73ee0ebc4b70183ffc4fb07b744c4d05951f34c531d7481d759d37.png",
  "https://instasize.com/api/image/2c5bac75358f3d83c1bdf93a45ecc65f4c677cccbfa25515aa25d1f2e839768f.png",
  "https://instasize.com/api/image/a41c1f48016cf4379c59ffcf0318753e01df5d6d221c515d5090d0e31dad4b61.png",
  "https://instasize.com/api/image/9014c56d6d1dad441809024fa8f379cc2954224ddcbc04068dd793dfdfacb561.png",
  "https://instasize.com/api/image/4d907e265571beba9d84d4261fe969ac6b5c7a8fb736f73b355eb5a5b519210f.png",
  "https://instasize.com/api/image/e1489c12489f94fd6b2258c581af8f6831810986f6ed6b4607885fdf9a15096b.png",
  "https://instasize.com/api/image/5702465d04a31d6871725e9ee24f31d89176d00f578ecba15ebe089b6a6c507f.png",
  "https://instasize.com/api/image/965c95dcf41a63cccd04765a3ef7e1f7c8ebbf0190b06917784be02481c552dc.png",
  "https://instasize.com/api/image/be60b01e41bdd8ffd5ee32350c2ddf4873322efd659af8f4bba390be80d75073.png",
  "https://instasize.com/api/image/017a109b63533ccfd7f77c7d991725ece58d683014ebc48ba871cde9a8f46f88.png",
  "https://instasize.com/api/image/92fcaad8235df22d4912b37cdfd3e62cd2614623d58fafe46947c4f705306e9f.png",
  "https://instasize.com/api/image/72a716710d08369edf5f9648cc18ca81a0e975d1f5299533915ed05107c4dced.png"
];

/* Fallback SVG si une image externe ne charge pas */
const FALLBACK_SYMBOL_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%">
    <path fill="currentColor" d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/>
  </svg>`;

const FALLBACK_S_DATA_URI =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
    <path d="M148 52 C148 22, 52 22, 52 68 C52 108, 148 96, 148 138 C148 182, 52 182, 52 150"
      fill="none" stroke="#e32636" stroke-width="34" stroke-linecap="round"/>
    <path d="M148 52 C148 22, 52 22, 52 68 C52 108, 148 96, 148 138 C148 182, 52 182, 52 150"
      fill="none" stroke="#ffffff" stroke-width="6" stroke-dasharray="10 18" stroke-linecap="round"/>
  </svg>`);

/* ===== API ===== */

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  return { response, data };
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatTime(ms) {
  if (ms <= 0) return "Expired";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}min`;
  return `${m}min`;
}

function getKeyStatus(key) {
  const remaining = key.expires_at ? Number(key.expires_at) - Date.now() : null;
  if (key.frozen) return "Frozen";
  if (remaining !== null && remaining <= 0) return "Expired";
  return "Active";
}

function getKeyTime(key) {
  if (!key.expires_at) return "Lifetime";
  return formatTime(Number(key.expires_at) - Date.now());
}

function statusClass(status) {
  if (status === "Active") return "key-active";
  if (status === "Frozen") return "key-frozen";
  return "key-expired";
}

function renderKeys(keys) {
  if (!keys.length) return '<div class="entry">No keys registered yet.</div>';
  const sorted = [...keys].sort((a, b) => {
    const order = { Active: 0, Frozen: 1, Expired: 2 };
    return order[getKeyStatus(a)] - order[getKeyStatus(b)];
  });
  return sorted.map(key => {
    const status = getKeyStatus(key);
    return `
      <div class="entry">
        <strong>${escapeHTML(key.key)}</strong><br>
        User: ${escapeHTML(key.discord_id || "Not redeemed")}<br>
        Remaining: ${escapeHTML(getKeyTime(key))}<br>
        Status: <span class="${statusClass(status)}">${escapeHTML(status)}</span>
      </div>`;
  }).join("");
}

function renderScripts(scripts) {
  if (!scripts.length) return '<div class="entry">No scripts registered yet.</div>';
  return scripts.map(s => `<div class="entry"><strong>${escapeHTML(s.name)}</strong></div>`).join("");
}

function renderUsersList(items, emptyMessage) {
  if (!items.length) return `<div class="entry">${escapeHTML(emptyMessage)}</div>`;
  return items.map(item => `
    <div class="entry">
      <strong>${escapeHTML(item.discord_id || item.user_id || "Unknown user")}</strong>
      ${item.reason ? `<br>Reason: ${escapeHTML(item.reason)}` : ""}
    </div>`).join("");
}

function showLogin() { $("login").hidden = false; $("dashboard").hidden = true; }
function showDashboard() { $("login").hidden = true; $("dashboard").hidden = false; }

function showSection(section) {
  const sections = ["overview", "keys", "scripts", "users", "blacklist", "whitelist"];
  if (!sections.includes(section)) return;
  sections.forEach(name => {
    const el = $(`${name}Section`);
    if (el) el.hidden = name !== section;
  });
  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.section === section);
  });
  const titles = {
    overview: "Overview", keys: "Key Management", scripts: "Script Management",
    users: "User Management", blacklist: "Blacklist", whitelist: "Whitelist"
  };
  $("pageTitle").textContent = titles[section];
}

async function login() {
  const password = $("password").value;
  const button = $("loginButton");
  const message = $("message");
  if (!password) { message.textContent = "Please enter your password."; return; }

  button.disabled = true;
  button.textContent = "CONNECTING...";
  message.textContent = "";

  try {
    const { response } = await api("/admin/login", {
      method: "POST",
      body: JSON.stringify({ password })
    });

    if (!response.ok) {
      message.textContent = response.status === 429
        ? "Too many attempts. Please wait before trying again."
        : "Incorrect password.";
      return;
    }

    const loaded = await loadData();
    if (!loaded) {
      message.textContent = "Login succeeded, but the session could not be verified. Please try again.";
      return;
    }

    $("password").value = "";
    showDashboard();
    showSection("overview");
  } catch {
    message.textContent = "Connection error. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "ACCESS DASHBOARD";
  }
}

async function logout() {
  try { await api("/admin/logout", { method: "POST" }); } catch (e) { console.error(e); }
  showLogin();
  $("password").value = "";
  $("message").textContent = "";
}

async function loadData() {
  try {
    const { response, data } = await api("/admin/data");
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok) throw new Error("Unable to load dashboard data.");
    dashboardData = {
      keys: Array.isArray(data.keys) ? data.keys : [],
      scripts: Array.isArray(data.scripts) ? data.scripts : [],
      blacklist: Array.isArray(data.blacklist) ? data.blacklist : [],
      whitelist: Array.isArray(data.whitelist) ? data.whitelist : []
    };
    updateDashboard();
    return true;
  } catch (e) { console.error(e); return false; }
}

function updateDashboard() {
  const { keys, scripts, blacklist, whitelist } = dashboardData;
  $("keyCount").textContent = keys.length;
  $("scriptCount").textContent = scripts.length;
  $("blacklistCount").textContent = blacklist.length;
  $("whitelistCount").textContent = whitelist.length;
  $("keys").innerHTML = renderKeys(keys);
  $("scripts").innerHTML = renderScripts(scripts);
  $("blacklist").innerHTML = renderUsersList(blacklist, "No blacklisted users.");
  $("whitelist").innerHTML = renderUsersList(whitelist, "No whitelisted users.");
  $("recentKeys").innerHTML = renderKeys(keys.slice(0, 5));
  $("users").innerHTML = '<div class="entry">User records are not available from the current API yet.</div>';
}

async function refreshData() {
  const btn = document.querySelector(".refresh-btn");
  if (btn) { btn.disabled = true; btn.textContent = "Refreshing..."; }
  await loadData();
  if (btn) { btn.disabled = false; btn.textContent = "Refresh"; }
}

async function initialize() {
  showLogin();
  try {
    const { response } = await api("/admin/check");
    if (response.ok) {
      const loaded = await loadData();
      if (loaded) { showDashboard(); showSection("overview"); }
    }
  } catch { console.log("No active admin session."); }
}

document.querySelectorAll(".nav-item").forEach(btn => {
  btn.addEventListener("click", () => showSection(btn.dataset.section));
});

$("password").addEventListener("keydown", e => {
  if (e.key === "Enter") login();
});

const refreshBtn = document.querySelector(".refresh-btn");
if (refreshBtn) refreshBtn.addEventListener("click", refreshData);

/* ===== FOND INTERACTIF ===== */

function setupBackground() {
  // Watermark S
  if (!document.querySelector(".bg-watermark")) {
    const wm = document.createElement("img");
    wm.src = SUGAR_CANDY_IMG;
    wm.alt = "";
    wm.className = "bg-watermark";
    wm.style.pointerEvents = "none";
    wm.onerror = () => { wm.src = FALLBACK_S_DATA_URI; };
    document.body.appendChild(wm);
  }

  // Grille
  if (!document.querySelector(".bg-grid")) {
    const grid = document.createElement("div");
    grid.className = "bg-grid";
    grid.style.pointerEvents = "none";
    document.body.appendChild(grid);
  }

  // Halo curseur
  if (!document.querySelector(".cursor-halo")) {
    const halo = document.createElement("div");
    halo.className = "cursor-halo";
    halo.style.pointerEvents = "none";
    halo.style.opacity = "1";
    document.body.appendChild(halo);
    window.addEventListener("mousemove", e => {
      halo.style.left = `${e.clientX}px`;
      halo.style.top = `${e.clientY}px`;
    });
  }

  // Symboles flottants (tes 12 images)
  if (!document.querySelector(".bg-symbols")) {
    const container = document.createElement("div");
    container.className = "bg-symbols";
    container.style.pointerEvents = "none";

    for (let i = 0; i < 48; i++) {
      const span = document.createElement("span");
      const size = 14 + Math.random() * 34;
      span.style.left = Math.random() * 100 + "vw";
      span.style.bottom = -Math.random() * 40 + "vh";
      span.style.width = size + "px";
      span.style.height = size + "px";
      span.style.animationDuration = (14 + Math.random() * 22) + "s";
      span.style.animationDelay = (-Math.random() * 22) + "s";

      const img = document.createElement("img");
      img.src = SYMBOL_URLS[Math.floor(Math.random() * SYMBOL_URLS.length)];
      img.alt = "";
      img.onerror = () => {
        // fallback SVG
        img.remove();
        span.innerHTML = FALLBACK_SYMBOL_SVG;
        span.style.color = Math.random() < 0.35 ? "#e32636" : "rgba(255,255,255,0.85)";
      };
      span.appendChild(img);
      if (Math.random() < 0.35) span.classList.add("red");
      container.appendChild(span);
    }

    document.body.appendChild(container);
  }

  // Canvas particules
  if (!document.querySelector("#bgCanvas")) {
    const canvas = document.createElement("canvas");
    canvas.id = "bgCanvas";
    canvas.style.pointerEvents = "none";
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    let width, height, particles;
    const mouse = { x: -9999, y: -9999 };

    function resize() {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }

    function makeParticles() {
      const count = Math.min(85, Math.floor((width * height) / 15500));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        r: Math.random() * 1.6 + 0.4
      }));
    }

    function tick() {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        const dx = mouse.x - p.x;
        const dy = mouse.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 140) { p.x += dx / dist * 0.25; p.y += dy / dist * 0.25; }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(227, 38, 54, 0.55)";
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const d = Math.hypot(p.x - q.x, p.y - q.y);
          if (d < 120) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(227, 38, 54, ${0.13 * (1 - d / 120)})`;
            ctx.lineWidth = 0.6;
            ctx.stroke();
          }
        }
      }
      requestAnimationFrame(tick);
    }

    window.addEventListener("resize", () => { resize(); makeParticles(); });
    window.addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
    window.addEventListener("mouseout", () => { mouse.x = -9999; mouse.y = -9999; });

    resize(); makeParticles(); tick();
  }

  // Injecte le S sucre d'orge dans .logo et .small-logo
  document.querySelectorAll(".logo, .small-logo").forEach(el => {
    if (!el.querySelector("img")) {
      const img = document.createElement("img");
      img.src = SUGAR_CANDY_IMG;
      img.alt = "SANTA";
      img.onerror = () => { img.src = FALLBACK_S_DATA_URI; };
      el.textContent = "";
      el.appendChild(img);
    }
  });
}

initialize();
setupBackground();
