import { esc } from "./power.js";

const fmt = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "long", year: "numeric" });
const list = document.getElementById("news");

fetch("news.json", { cache: "no-cache" })
  .then((r) => r.json())
  .then((items) => {
    items.sort((a, b) => b.date.localeCompare(a.date));
    list.innerHTML = items.map((n) => `
      <li class="nw-item">
        <time datetime="${esc(n.date)}">${fmt.format(new Date(n.date + "T12:00:00"))}</time>
        <h2>${esc(n.title)}</h2>
        <p>${esc(n.summary)}</p>
        <a href="${esc(n.url)}" target="_blank" rel="noopener">Read the full story at ${esc(n.source)}</a>
      </li>`).join("");
  })
  .catch(() => { list.innerHTML = `<li class="empty">News couldn't load. Refresh to try again.</li>`; });
