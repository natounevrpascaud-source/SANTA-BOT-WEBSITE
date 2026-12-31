const $ = id => document.getElementById(id);

let dashboardData = {
  keys: [],
  scripts: [],
  blacklist: [],
  whitelist: []
};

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
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function formatTime(ms) {
  if (ms <= 0) return "Expired";
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}min`;
  return `${minutes}min`;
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
      </div>
    `;
  }).join("");
}

function renderScripts(scripts) {
  if (!scripts.length) return '<div class="entry">No scripts registered yet.</div>';
  return scripts.map(script => `
    <div class="entry">
      <strong>${escapeHTML(script.name)}</strong>
    </div>
  `).join("");
}

function renderUsersList(items, emptyMessage) {
  if (!items.length) return `<div class="entry">${escapeHTML(emptyMessage)}</div>`;
  return items.map(item => `
    <div class="entry">
      <strong>${escapeHTML(item.discord_id || item.user_id || "Unknown user")}</strong>
      ${item.reason ? `<br>Reason: ${escapeHTML(item.reason)}` : ""}
    </div>
  `).join("");
}

function showLogin() {
  $("login").hidden = false;
  $("dashboard").hidden = true;
}

function showDashboard() {
  $("login").hidden = true;
  $("dashboard").hidden = false;
}

function showSection(section) {
  const sections = ["overview", "keys", "scripts", "users", "blacklist", "whitelist"];
  if (!sections.includes(section)) return;

  sections.forEach(name => {
    const element = $(`${name}Section`);
    if (element) element.hidden = name !== section;
  });

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.section === section);
  });

  const titles = {
    overview: "Overview",
    keys: "Key Management",
    scripts: "Script Management",
    users: "User Management",
    blacklist: "Blacklist",
    whitelist: "Whitelist"
  };

  $("pageTitle").textContent = titles[section];
}

async function login() {
  const password = $("password").value;
  const button = $("loginButton");
  const message = $("message");

  if (!password) {
    message.textContent = "Please enter your password.";
    return;
  }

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
  } catch (error) {
    message.textContent = "Connection error. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "ACCESS DASHBOARD";
  }
}

async function logout() {
  try {
    await api("/admin/logout", { method: "POST" });
  } catch (error) {
    console.error("Logout error:", error);
  }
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
  } catch (error) {
    console.error(error);
    return false;
  }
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
      if (loaded) {
        showDashboard();
        showSection("overview");
      }
    }
  } catch (error) {
    console.log("No active admin session.");
  }
}

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => showSection(button.dataset.section));
});

$("password").addEventListener("keydown", event => {
  if (event.key === "Enter") login();
});

const refreshBtn = document.querySelector(".refresh-btn");
if (refreshBtn) refreshBtn.addEventListener("click", refreshData);

/* ==========================================================
   FOND INTERACTIF : SYMBOLES + CANVAS + HALO + WATERMARK
   ========================================================== */

function setupBackground() {
  // 1) Watermark du logo S
  if (!document.querySelector(".bg-watermark")) {
    const wm = document.createElement("img");
    wm.src = "santa-s.png";
    wm.alt = "";
    wm.className = "bg-watermark";
    wm.onerror = () => wm.remove();
    document.body.appendChild(wm);
  }

  // 2) Grille
  if (!document.querySelector(".bg-grid")) {
    const grid = document.createElement("div");
    grid.className = "bg-grid";
    document.body.appendChild(grid);
  }

  // 3) Halo curseur
  if (!document.querySelector(".cursor-halo")) {
    const halo = document.createElement("div");
    halo.className = "cursor-halo";
    document.body.appendChild(halo);

    window.addEventListener("mousemove", e => {
      halo.style.left = `${e.clientX}px`;
      halo.style.top = `${e.clientY}px`;
    });
  }

  // 4) Symboles flottants (vrais glyphes)
  if (!document.querySelector(".bg-symbols")) {
    const container = document.createElement("div");
    container.className = "bg-symbols";

    const glyphs = [
      "✦", "✧", "❖", "◆", "◇", "◈", "◉", "◎",
      "▲", "△", "✶", "✷", "✸", "✹", "✺", "❋",
      "⟡", "⟢", "⟣", "⊹", "⊹", "✩", "✪", "✫",
      "❉", "❊", "❋", "※", "⁂", "❂", "❁", "❀"
    ];

    for (let i = 0; i < 42; i++) {
      const span = document.createElement("span");
      span.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
      span.style.left = Math.random() * 100 + "vw";
      span.style.bottom = -Math.random() * 40 + "vh";
      span.style.fontSize = (14 + Math.random() * 34) + "px";
      span.style.animationDuration = (14 + Math.random() * 20) + "s";
      span.style.animationDelay = (-Math.random() * 20) + "s";
      if (Math.random() < 0.3) span.classList.add("red");
      container.appendChild(span);
    }

    document.body.appendChild(container);
  }

  // 5) Canvas avec particules connectées
  if (!document.querySelector("#bgCanvas")) {
    const canvas = document.createElement("canvas");
    canvas.id = "bgCanvas";
    document.body.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    let width, height, particles;
    const mouse = { x: -9999, y: -9999 };

    function resize() {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }

    function makeParticles() {
      const count = Math.min(80, Math.floor((width * height) / 16000));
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
        p.x += p.vx;
        p.y += p.vy;

        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        // Attraction légère vers la souris
        const dx = mouse.x - p.x;
        const dy = mouse.y - p.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 140) {
          p.x += dx / dist * 0.25;
          p.y += dy / dist * 0.25;
        }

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
            ctx.strokeStyle = `rgba(227, 38, 54, ${0.12 * (1 - d / 120)})`;
            ctx.lineWidth = 0.6;
            ctx.stroke();
          }
        }
      }

      requestAnimationFrame(tick);
    }

    window.addEventListener("resize", () => { resize(); makeParticles(); });
    window.addEventListener("mousemove", e => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    });
    window.addEventListener("mouseout", () => {
      mouse.x = -9999;
      mouse.y = -9999;
    });

    resize();
    makeParticles();
    tick();
  }

  // 6) Injecte le logo S dans .logo et .small-logo s'ils n'ont pas déjà une image
  document.querySelectorAll(".logo, .small-logo").forEach(el => {
    if (!el.querySelector("img")) {
      const img = document.createElement("img");
      img.src = "santa-s.png";
      img.alt = "SANTA";
      img.onerror = () => {
        // Fallback texte si l'image n'est pas trouvée
        img.remove();
        el.textContent = "S";
        el.style.fontSize = "32px";
        el.style.fontWeight = "900";
        el.style.color = "#fff";
      };
      el.textContent = "";
      el.appendChild(img);
    }
  });
}

initialize();
setupBackground();
