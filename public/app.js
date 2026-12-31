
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

  try {
    data = await response.json();
  } catch {
    data = {};
  }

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
  const remaining = key.expires_at
    ? Number(key.expires_at) - Date.now()
    : null;

  if (key.frozen) return "Frozen";
  if (remaining !== null && remaining <= 0) return "Expired";

  return "Active";
}

function getKeyTime(key) {
  if (!key.expires_at) return "Lifetime";

  return formatTime(Number(key.expires_at) - Date.now());
}

function renderKeys(keys) {
  if (!keys.length) {
    return '<div class="entry">No keys registered yet.</div>';
  }

  return keys.map(key => {
    const status = getKeyStatus(key);

    return `
      <div class="entry">
        <strong>${escapeHTML(key.key)}</strong><br>
        User: ${escapeHTML(key.discord_id || "Not redeemed")}<br>
        Remaining: ${escapeHTML(getKeyTime(key))}<br>
        Status: ${escapeHTML(status)}
      </div>
    `;
  }).join("");
}

function renderScripts(scripts) {
  if (!scripts.length) {
    return '<div class="entry">No scripts registered yet.</div>';
  }

  return scripts.map(script => `
    <div class="entry">
      <strong>${escapeHTML(script.name)}</strong>
    </div>
  `).join("");
}

function renderUsersList(items, emptyMessage) {
  if (!items.length) {
    return `<div class="entry">${escapeHTML(emptyMessage)}</div>`;
  }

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
  const sections = [
    "overview",
    "keys",
    "scripts",
    "users",
    "blacklist",
    "whitelist"
  ];

  if (!sections.includes(section)) return;

  sections.forEach(name => {
    const element = $(`${name}Section`);
    if (element) element.hidden = name !== section;
  });

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.section === section
    );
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
    const { response, data } = await api("/admin/login", {
      method: "POST",
      body: JSON.stringify({ password })
    });

    if (!response.ok) {
      message.textContent = response.status === 429
        ? "Too many attempts. Please wait before trying again."
        : "Incorrect password.";
      return;
    }

    // Verify that the session cookie works before opening the dashboard.
    const loaded = await loadData();

    if (!loaded) {
      message.textContent =
        "Login succeeded, but the session could not be verified. Please try again.";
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
    await api("/admin/logout", {
      method: "POST"
    });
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

    if (response.status === 401 || response.status === 403) {
      return false;
    }

    if (!response.ok) {
      throw new Error("Unable to load dashboard data.");
    }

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

  $("blacklist").innerHTML = renderUsersList(
    blacklist,
    "No blacklisted users."
  );

  $("whitelist").innerHTML = renderUsersList(
    whitelist,
    "No whitelisted users."
  );

  $("recentKeys").innerHTML = renderKeys(keys.slice(0, 5));

  $("users").innerHTML =
    '<div class="entry">User records are not available from the current API yet.</div>';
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
  button.addEventListener("click", () => {
    showSection(button.dataset.section);
  });
});

$("password").addEventListener("keydown", event => {
  if (event.key === "Enter") login();
});

initialize();
