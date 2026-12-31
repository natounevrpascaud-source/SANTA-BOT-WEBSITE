async function login() {
  const password = document.getElementById("password").value;

  const response = await fetch("/admin/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ password })
  });

  const data = await response.json();

  if (!response.ok) {
    document.getElementById("message").textContent =
      "Incorrect password.";
    return;
  }

  document.getElementById("login").hidden = true;
  document.getElementById("dashboard").hidden = false;

  await loadData();
}

async function logout() {
  await fetch("/admin/logout", {
    method: "POST"
  });

  location.reload();
}

async function loadData() {
  const response = await fetch("/admin/data");

  if (response.status === 401) {
    location.reload();
    return;
  }

  const data = await response.json();

  document.getElementById("keyCount").textContent =
    data.keys.length;

  document.getElementById("scriptCount").textContent =
    data.scripts.length;

  document.getElementById("keys").innerHTML =
    data.keys.map(k => {
      const remaining = k.expires_at
        ? Math.max(0, k.expires_at - Date.now())
        : null;

      const time = remaining === null
        ? "Lifetime"
        : remaining === 0
          ? "Expired"
          : formatTime(remaining);

      const status = k.frozen
        ? "Frozen"
        : remaining === 0
          ? "Expired"
          : "Active";

      return `
        <div class="entry">
          <strong>${escapeHTML(k.key)}</strong><br>
          User: ${escapeHTML(k.discord_id || "Not redeemed")}<br>
          Remaining: ${time}<br>
          Status: ${status}
        </div>
      `;
    }).join("");

  document.getElementById("scripts").innerHTML =
    data.scripts.map(s => `
      <div class="entry">
        ${escapeHTML(s.name)}
      </div>
    `).join("");
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);

  return `${days}d ${hours}h ${minutes}min`;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}
