document.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);

  let dashboardData = { keys: [], scripts: [], blacklist: [], whitelist: [] };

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

  function escapeHTML(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  function formatTime(ms) {
    if (ms <= 0) return "Expired";
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400),
          h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}min`;
    return `${m}min`;
  }

  function getKeyStatus(key) {
    const r = key.expires_at ? Number(key.expires_at) - Date.now() : null;
    if (key.frozen) return "Frozen";
    if (r !== null && r <= 0) return "Expired";
    return "Active";
  }

  function getKeyTime(key) {
    return key.expires_at ? formatTime(Number(key.expires_at) - Date.now()) : "Lifetime";
  }

  function statusClass(s) {
    if (s === "Active") return "key-active";
    if (s === "Frozen") return "key-frozen";
    return "key-expired";
  }

  function renderKeys(keys) {
    if (!keys.length) return '<div class="entry">No keys registered yet.</div>';
    const sorted = [...keys].sort((a, b) => {
      const o = { Active: 0, Frozen: 1, Expired: 2 };
      return o[getKeyStatus(a)] - o[getKeyStatus(b)];
    });
    return sorted.map(k => {
      const st = getKeyStatus(k);
      return `<div class="entry">
        <strong>${escapeHTML(k.key)}</strong><br>
        User: ${escapeHTML(k.discord_id || "Not redeemed")}<br>
        Remaining: ${escapeHTML(getKeyTime(k))}<br>
        Status: <span class="${statusClass(st)}">${escapeHTML(st)}</span>
      </div>`;
    }).join("");
  }

  function renderScripts(scripts) {
    if (!scripts.length) return '<div class="entry">No scripts registered yet.</div>';
    return scripts.map(s => `<div class="entry"><strong>${escapeHTML(s.name)}</strong></div>`).join("");
  }

  function renderUsersList(items, empty) {
    if (!items.length) return `<div class="entry">${escapeHTML(empty)}</div>`;
    return items.map(i => `<div class="entry">
      <strong>${escapeHTML(i.discord_id || i.user_id || "Unknown user")}</strong>
      ${i.reason ? `<br>Reason: ${escapeHTML(i.reason)}` : ""}
    </div>`).join("");
  }

  function showLogin() { $("login").hidden = false; $("dashboard").hidden = true; }
  function showDashboard() { $("login").hidden = true; $("dashboard").hidden = false; }

  function showSection(section) {
    const sections = ["overview", "keys", "scripts", "users", "blacklist", "whitelist"];
    if (!sections.includes(section)) return;
    sections.forEach(n => {
      const el = $(`${n}Section`);
      if (el) el.hidden = n !== section;
    });
    document.querySelectorAll(".nav-item").forEach(b => {
      b.classList.toggle("active", b.dataset.section === section);
    });
    const titles = {
      overview: "Overview", keys: "Key Management", scripts: "Script Management",
      users: "User Management", blacklist: "Blacklist", whitelist: "Whitelist"
    };
    const pt = $("pageTitle");
    if (pt) pt.textContent = titles[section];
  }

  async function login() {
    const pw = $("password");
    const btn = $("loginButton");
    const msg = $("message");
    if (!pw || !btn || !msg) return;

    const password = pw.value;
    if (!password) { msg.textContent = "Please enter your password."; return; }

    btn.disabled = true;
    btn.textContent = "CONNECTING...";
    msg.textContent = "";

    try {
      const { response } = await api("/admin/login", {
        method: "POST",
        body: JSON.stringify({ password })
      });

      if (!response.ok) {
        msg.textContent = response.status === 429
          ? "Too many attempts. Please wait before trying again."
          : "Incorrect password.";
        return;
      }

      const loaded = await loadData();
      if (!loaded) {
        msg.textContent = "Login succeeded, but the session could not be verified. Please try again.";
        return;
      }

      pw.value = "";
      showDashboard();
      showSection("overview");
    } catch {
      msg.textContent = "Connection error. Please try again.";
    } finally {
      btn.disabled = false;
      btn.textContent = "ACCESS DASHBOARD";
    }
  }

  async function logout() {
    try { await api("/admin/logout", { method: "POST" }); } catch (e) { console.error(e); }
    showLogin();
    if ($("password")) $("password").value = "";
    if ($("message")) $("message").textContent = "";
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
    if ($("keyCount")) $("keyCount").textContent = keys.length;
    if ($("scriptCount")) $("scriptCount").textContent = scripts.length;
    if ($("blacklistCount")) $("blacklistCount").textContent = blacklist.length;
    if ($("whitelistCount")) $("whitelistCount").textContent = whitelist.length;
    if ($("keys")) $("keys").innerHTML = renderKeys(keys);
    if ($("scripts")) $("scripts").innerHTML = renderScripts(scripts);
    if ($("blacklist")) $("blacklist").innerHTML = renderUsersList(blacklist, "No blacklisted users.");
    if ($("whitelist")) $("whitelist").innerHTML = renderUsersList(whitelist, "No whitelisted users.");
    if ($("recentKeys")) $("recentKeys").innerHTML = renderKeys(keys.slice(0, 5));
    if ($("users")) $("users").innerHTML = '<div class="entry">User records are not available from the current API yet.</div>';
  }

  async function refreshData() {
    const b = document.querySelector(".refresh-btn");
    if (b) { b.disabled = true; b.textContent = "Refreshing..."; }
    await loadData();
    if (b) { b.disabled = false; b.textContent = "Refresh"; }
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

  // Attache les événements
  document.querySelectorAll(".nav-item").forEach(b => {
    b.addEventListener("click", () => showSection(b.dataset.section));
  });

  const pwInput = $("password");
  if (pwInput) {
    pwInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); login(); }
    });
    // Force le focus au clic pour éviter tout souci
    pwInput.addEventListener("click", () => pwInput.focus());
  }

  const loginBtn = $("loginButton");
  if (loginBtn) {
    loginBtn.addEventListener("click", e => {
      e.preventDefault();
      login();
    });
  }

  const logoutBtn = document.querySelector(".logout-btn");
  if (logoutBtn) logoutBtn.addEventListener("click", logout);

  const refreshBtn = document.querySelector(".refresh-btn");
  if (refreshBtn) refreshBtn.addEventListener("click", refreshData);

  initialize();

  /* ===== FOND INTERACTIF ===== */
  function setupBackground() {
    if (!document.querySelector(".bg-watermark")) {
      const wm = document.createElement("img");
      wm.src = SUGAR_CANDY_IMG;
      wm.alt = "";
      wm.className = "bg-watermark";
      wm.onerror = () => wm.remove();
      document.body.appendChild(wm);
    }

    if (!document.querySelector(".bg-grid")) {
      const g = document.createElement("div");
      g.className = "bg-grid";
      document.body.appendChild(g);
    }

    if (!document.querySelector(".cursor-halo")) {
      const halo = document.createElement("div");
      halo.className = "cursor-halo";
      document.body.appendChild(halo);
      window.addEventListener("mousemove", e => {
        halo.style.left = e.clientX + "px";
        halo.style.top = e.clientY + "px";
      });
    }

    if (!document.querySelector(".bg-symbols")) {
      const container = document.createElement("div");
      container.className = "bg-symbols";
      for (let i = 0; i < 42; i++) {
        const span = document.createElement("span");
        const size = 14 + Math.random() * 32;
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
          span.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg>`;
          span.style.color = Math.random() < 0.35 ? "#e32636" : "rgba(255,255,255,0.85)";
        };
        span.appendChild(img);
        if (Math.random() < 0.35) span.classList.add("red");
        container.appendChild(span);
      }
      document.body.appendChild(container);
    }

    if (!document.querySelector("#bgCanvas")) {
      const canvas = document.createElement("canvas");
      canvas.id = "bgCanvas";
      document.body.appendChild(canvas);
      const ctx = canvas.getContext("2d");
      let W, H, particles;
      const mouse = { x: -9999, y: -9999 };

      const resize = () => {
        W = canvas.width = window.innerWidth;
        H = canvas.height = window.innerHeight;
      };

      const makeParticles = () => {
        const count = Math.min(80, Math.floor((W * H) / 16000));
        particles = Array.from({ length: count }, () => ({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 0.4,
          vy: (Math.random() - 0.5) * 0.4,
          r: Math.random() * 1.6 + 0.4
        }));
      };

      const tick = () => {
        ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += p.vx; p.y += p.vy;
          if (p.x < 0 || p.x > W) p.vx *= -1;
          if (p.y < 0 || p.y > H) p.vy *= -1;

          const dx = mouse.x - p.x, dy = mouse.y - p.y;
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
      };

      window.addEventListener("resize", () => { resize(); makeParticles(); });
      window.addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
      window.addEventListener("mouseout", () => { mouse.x = -9999; mouse.y = -9999; });

      resize(); makeParticles(); tick();
    }

    document.querySelectorAll(".logo, .small-logo").forEach(el => {
      if (!el.querySelector("img")) {
        const img = document.createElement("img");
        img.src = SUGAR_CANDY_IMG;
        img.alt = "SANTA";
        img.onerror = () => img.remove();
        el.textContent = "";
        el.appendChild(img);
      }
    });
  }

  setupBackground();
});
