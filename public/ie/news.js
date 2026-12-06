import { esc } from "./power.js";

const fmt = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "long", year: "numeric" });
const list = document.getElementById("news");

// Original illustrations, one per story topic (no publisher photos).
const ART = {
  prices: `<rect x="22" y="78" width="16" height="22" class="a2"/><rect x="46" y="66" width="16" height="34" class="a2"/><rect x="70" y="56" width="16" height="44" class="a1"/><rect x="94" y="40" width="16" height="60" class="a1"/><rect x="118" y="22" width="16" height="78" class="a3"/><path d="M24 70 L54 58 L78 48 L102 32 L128 14" class="ln"/><path d="M118 14 h10 v10" class="ln"/>`,
  grid: `<path d="M80 12 L60 104 M80 12 L100 104 M66 44 h28 M62 68 h36 M70 32 l20 24 M90 32 l-20 24 M64 60 l32 24 M96 60 l-32 24" class="ln"/><path d="M58 30 h44 M54 50 h52" class="ln a3s"/><path d="M8 34 Q 34 46 58 30 M102 30 Q 128 46 152 34" class="ln thin"/>`,
  battery: `<rect x="34" y="34" width="84" height="52" rx="4" class="box"/><rect x="118" y="50" width="8" height="20" class="a2"/><rect x="42" y="42" width="16" height="36" class="a1"/><rect x="62" y="42" width="16" height="36" class="a1"/><rect x="82" y="42" width="16" height="36" class="a1"/><path d="M106 42 L98 62 h8 l-6 16" class="ln a3s"/>`,
  meter: `<rect x="44" y="18" width="72" height="86" rx="6" class="box"/><rect x="54" y="30" width="52" height="24" class="a2"/><text x="80" y="47" class="num">04:30</text><circle cx="62" cy="72" r="5" class="a1"/><circle cx="80" cy="72" r="5" class="a2"/><circle cx="98" cy="72" r="5" class="a3"/><rect x="58" y="86" width="44" height="6" class="a2"/>`,
  bill: `<path d="M48 14 h64 v92 l-8 -6 l-8 6 l-8 -6 l-8 6 l-8 -6 l-8 6 l-8 -6 l-8 6 Z" class="box"/><rect x="58" y="28" width="30" height="6" class="a1"/><rect x="58" y="44" width="44" height="4" class="a2"/><rect x="58" y="54" width="44" height="4" class="a2"/><rect x="58" y="64" width="36" height="4" class="a2"/><path d="M84 82 l8 -8 l8 8 M92 74 v16" class="ln a3s"/>`,
  tariff: `${Array.from({ length: 16 }, (_, k) => { const h = [30,24,18,14,16,26,44,60,52,40,34,38,58,76,64,42][k]; return `<rect x="${12 + k * 9}" y="${104 - h}" width="7" height="${h}" class="${h > 55 ? "a3" : h < 22 ? "a1" : "a2"}"/>`; }).join("")}<path d="M10 104 h142" class="ln thin"/>`,
};
const art = (topic) => `<svg class="nw-art" viewBox="0 0 160 120" aria-hidden="true" focusable="false">${ART[topic] || ART.prices}</svg>`;

fetch("news.json", { cache: "no-cache" })
  .then((r) => r.json())
  .then((items) => {
    items.sort((a, b) => b.date.localeCompare(a.date));
    list.innerHTML = items.map((n) => `
      <li class="nw-item">
        <a class="nw-thumb" href="${esc(n.url)}" target="_blank" rel="noopener" tabindex="-1">${art(n.topic)}</a>
        <div class="nw-body">
          <time datetime="${esc(n.date)}">${fmt.format(new Date(n.date + "T12:00:00"))}</time>
          <h2>${esc(n.title)}</h2>
          <p>${esc(n.summary)}</p>
          <a href="${esc(n.url)}" target="_blank" rel="noopener">Read the full story at ${esc(n.source)}</a>
        </div>
      </li>`).join("");
  })
  .catch(() => { list.innerHTML = `<li class="empty">News couldn't load. Refresh to try again.</li>`; });
