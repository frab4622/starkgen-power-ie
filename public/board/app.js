import { CONFIG } from "../config.js";

const api = CONFIG.DEMO
  ? (await import("./api-demo.js")).demoApi()
  : (await import("./api-supabase.js")).supabaseApi(CONFIG);

const view = document.getElementById("view");
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- helpers ----------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(iso) {
  const s = (new Date(iso) - Date.now()) / 1000;
  const units = [["year", 31536e3], ["month", 2592e3], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [u, n] of units) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
  return "just now";
}
const longDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-IE", { day: "numeric", month: "short", year: "numeric" });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg; t.className = "show " + kind;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ""), 4200);
}

function modal(html, { label = "Dialog" } = {}) {
  const root = $("#modal-root");
  const prev = document.activeElement;
  root.innerHTML = `<div class="scrim" data-close></div>
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <button class="modal-x" data-close aria-label="Close">${ICON.x}</button>${html}</div>`;
  const box = $(".modal", root);
  const close = () => { root.innerHTML = ""; document.removeEventListener("keydown", onKey); prev?.focus?.(); box.dispatchEvent(new Event("closed")); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  $$("[data-close]", root).forEach(b => b.addEventListener("click", close));
  setTimeout(() => (box.querySelector("input,select,textarea,button:not(.modal-x)") || box).focus(), 30);
  return { box, close };
}

const ICON = {
  up: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 21 15h-5.5v5h-7v-5H3z"/></svg>`,
  down: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20 3 9h5.5V4h7v5H21z"/></svg>`,
  x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" fill="none"/></svg>`,
};

const REASONS = {
  illegal: "Illegal where I live",
  child_safety: "Involves a child",
  real_person: "Fakes a real person without consent",
  sexual: "Sexual or nude content",
  hate: "Hate, harassment or threats",
  violence: "Graphic violence or gore",
  copyright: "Copies someone else's work",
  spam: "Spam or scam",
  off_topic: "Not AI-made or not about the story",
  other: "Something else",
};

// ---------- auth -------------------------------------------------------
let me = null;

async function refreshUser() {
  me = await api.getUser();
  const acc = $("#account");
  acc.innerHTML = me
    ? `<a href="#/me" class="acct">${esc(me.username || (me.isAnon ? "Anonymous" : me.email))}</a>`
    : `<button class="btn-ghost" data-signin>Sign in</button>`;
  $(".nav-admin").hidden = !me?.isAdmin;
  $("[data-signin]", acc)?.addEventListener("click", () => requireUser());
}

let turnstileLoaded;
function loadTurnstile() {
  if (!CONFIG.TURNSTILE_SITE_KEY) return Promise.resolve(null);
  turnstileLoaded ||= new Promise((res) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.onload = () => res(window.turnstile); document.head.appendChild(s);
  });
  return turnstileLoaded;
}

function requireUser(why = "") {
  if (me) return Promise.resolve(me);
  return new Promise((resolve) => {
    const { box, close } = modal(`
      <h2 class="modal-title">Join the board</h2>
      ${why ? `<p class="modal-lede">${esc(why)}</p>` : ""}
      <p class="fine">By continuing you agree to the <a href="terms.html" target="_blank">terms and content rules</a> and confirm you are 16 or older.</p>
      <div class="captcha" id="captcha"></div>
      <button class="btn btn-primary btn-wide" data-anon>Continue anonymously</button>
      <p class="fine">You'll get a random name like anon_3fa21. Anonymous posts are checked by a moderator before they appear.</p>
      <div class="or"><span>or</span></div>
      <form class="stack" data-email>
        <label for="si-email">Email</label>
        <input id="si-email" type="email" required autocomplete="email" placeholder="you@example.com">
        <button class="btn btn-ink btn-wide">Email me a sign-in link</button>
      </form>
      ${CONFIG.GOOGLE_LOGIN ? `<button class="btn btn-line btn-wide" data-google>Continue with Google</button>` : ""}
    `, { label: "Sign in" });

    let token = null, ts = null, wid = null;
    loadTurnstile().then(t => { ts = t; if (ts) wid = ts.render("#captcha", { sitekey: CONFIG.TURNSTILE_SITE_KEY, callback: v => (token = v), "expired-callback": () => (token = null) }); });
    const resetCaptcha = () => { token = null; if (ts && wid !== null) ts.reset(wid); };
    const needToken = () => CONFIG.TURNSTILE_SITE_KEY && !token ? (toast("Complete the check above first.", "err"), true) : false;

    let done = false;
    box.addEventListener("closed", () => { if (!done) resolve(null); });

    $("[data-anon]", box).addEventListener("click", async (e) => {
      if (needToken()) return;
      e.target.disabled = true;
      try { await api.signInAnon(token); await refreshUser(); done = true; close(); resolve(me); }
      catch (err) { toast(err.message, "err"); e.target.disabled = false; resetCaptcha(); }
    });
    $("[data-email]", box).addEventListener("submit", async (e) => {
      e.preventDefault(); if (needToken()) return;
      const email = $("#si-email", box).value.trim();
      try {
        await api.signInEmail(email, token);
        if (api.demo) { await refreshUser(); done = true; close(); return resolve(me); }
        box.innerHTML = `<h2 class="modal-title">Check your inbox</h2><p class="modal-lede">We sent a sign-in link to ${esc(email)}. Open it on this device and you'll land back here, signed in.</p><button class="btn btn-ink" data-close-btn>Done</button>`;
        $("[data-close-btn]", box).onclick = close;
      } catch (err) { toast(err.message, "err"); resetCaptcha(); }
    });
    $("[data-google]", box)?.addEventListener("click", () => api.signInGoogle().catch(err => toast(err.message, "err")));
  });
}

// ---------- shared pieces ---------------------------------------------
function mediaHTML(p, full = false) {
  const src = esc(api.mediaUrl(p.media_path));
  const media = p.media_type === "video"
    ? `<video src="${src}" controls playsinline preload="metadata" ${full ? "" : "muted loop"}></video>`
    : `<img src="${src}" alt="${esc(p.title)}" loading="lazy">`;
  return `<figure class="media">${media}<figcaption class="ai-tag">AI-generated with ${esc(p.ai_tool)}</figcaption></figure>`;
}

function voteHTML(p, mine = 0) {
  return `<div class="vote" data-post="${p.id}" data-mine="${mine}">
    <button class="v-up ${mine === 1 ? "on" : ""}" data-vote="1" aria-label="Upvote" aria-pressed="${mine === 1}">${ICON.up}</button>
    <span class="score" aria-label="Score">${p.score}</span>
    <button class="v-down ${mine === -1 ? "on" : ""}" data-vote="-1" aria-label="Downvote" aria-pressed="${mine === -1}">${ICON.down}</button>
  </div>`;
}

function entryHTML(p, { rank, mine, full } = {}) {
  const head = full ? `<h1 class="entry-title big">${esc(p.title)}</h1>` : `<h3 class="entry-title"><a href="#/p/${p.id}">${esc(p.title)}</a></h3>`;
  return `<article class="entry ${full ? "entry-full" : ""}" id="post-${p.id}">
    ${rank ? `<div class="rank" aria-label="Rank ${rank}">${rank}</div>` : ""}
    ${voteHTML(p, mine)}
    <div class="entry-main">
      ${head}
      ${full ? mediaHTML(p, true) : `<a href="#/p/${p.id}" class="media-link" tabindex="-1">${mediaHTML(p)}</a>`}
      ${p.caption ? `<p class="caption">${esc(p.caption)}</p>` : ""}
      <p class="meta"><span>by <b>${esc(p.author_name)}</b></span><span>${ago(p.created_at)}</span>
        ${full ? "" : `<a href="#/p/${p.id}">${plural(p.comment_count, "comment")}</a>`}
        <button class="link" data-report="post:${p.id}">Report</button>
        ${me && p.user_id === me.id ? `<button class="link" data-delete-post="${p.id}">Delete</button>` : ""}
      </p>
    </div>
  </article>`;
}

function deskFieldsHTML(p) {
  if (!me?.isAdmin) return "";
  return `<fieldset class="desk-fields"><legend>Desk options, only you see these</legend>
    <label for="${p}-as">Post as <span class="opt">blank = your own name</span></label>
    <div class="row"><input id="${p}-as" maxlength="30" placeholder="any pen name"><button type="button" class="btn btn-line btn-sm" data-rand="${p}-as">Random anon</button></div>
    <label for="${p}-at">Date and time <span class="opt">blank = now</span></label>
    <input id="${p}-at" type="datetime-local">
  </fieldset>`;
}
function deskValues(p) {
  const as = document.getElementById(p + "-as"), at = document.getElementById(p + "-at");
  return { authorName: as?.value.trim() || null, createdAt: at?.value ? new Date(at.value).toISOString() : null };
}
const randomAnon = () => "anon_" + Math.random().toString(16).slice(2, 7);
document.addEventListener("click", (e) => {
  const r = e.target.closest("[data-rand]"); if (r) document.getElementById(r.dataset.rand).value = randomAnon();
});

function adSlot(name) {
  return CONFIG.SHOW_AD_SLOTS ? `<div class="ad-slot" data-ad="${name}"><span>Advertisement</span></div>` : "";
}

// ---------- global click handling -------------------------------------
view.addEventListener("click", async (e) => {
  const vb = e.target.closest("[data-vote]");
  if (vb) {
    const box = vb.closest(".vote");
    const postId = Number(box.dataset.post);
    if (!(await requireUser("Sign in, or stay anonymous, to vote."))) return;
    const prev = Number(box.dataset.mine);
    const want = Number(vb.dataset.vote);
    const next = prev === want ? 0 : want;
    const scoreEl = $(".score", box);
    const before = Number(scoreEl.textContent);
    const paint = (v, s) => {
      box.dataset.mine = v; scoreEl.textContent = s;
      $(".v-up", box).classList.toggle("on", v === 1); $(".v-up", box).setAttribute("aria-pressed", v === 1);
      $(".v-down", box).classList.toggle("on", v === -1); $(".v-down", box).setAttribute("aria-pressed", v === -1);
      scoreEl.classList.remove("bump"); void scoreEl.offsetWidth; scoreEl.classList.add("bump");
    };
    paint(next, before + next - prev);
    try { await api.vote(postId, next); } catch (err) { paint(prev, before); toast(err.message, "err"); }
    return;
  }
  const rb = e.target.closest("[data-report]");
  if (rb) { const [type, id] = rb.dataset.report.split(":"); openReport(type, Number(id)); return; }
  const db = e.target.closest("[data-delete-post]");
  if (db) {
    if (!confirm("Delete this post for good?")) return;
    const p = await api.post(Number(db.dataset.deletePost));
    try { await api.deletePost(p); toast("Post deleted"); location.hash = "#/"; route(); } catch (err) { toast(err.message, "err"); }
  }
});

async function openReport(type, id) {
  if (!(await requireUser("Continue anonymously or sign in to send a report. It only takes a second."))) return;
  const { box, close } = modal(`
    <h2 class="modal-title">Report this ${type}</h2>
    <p class="modal-lede">Tell us what's wrong. A moderator reviews every report, usually within 24 hours.</p>
    <form class="stack" data-report-form>
      <fieldset class="reasons"><legend>Reason</legend>
        ${Object.entries(REASONS).map(([k, v], i) => `<label class="radio"><input type="radio" name="reason" value="${k}" ${i === 0 ? "required" : ""}> ${esc(v)}</label>`).join("")}
      </fieldset>
      <label for="r-details">What should we know? <span class="opt">optional</span></label>
      <textarea id="r-details" maxlength="1000" rows="3"></textarea>
      <label for="r-email">Your email, if you want a reply <span class="opt">optional</span></label>
      <input id="r-email" type="email" maxlength="200">
      <p class="fine">If this shows the sexual abuse of a child, also report it to your national hotline (find it at <a href="https://www.inhope.org" target="_blank" rel="noopener">inhope.org</a>) or your local police. Do not download or share it.</p>
      <button class="btn btn-alert">Send report</button>
    </form>`, { label: "Report content" });
  $("[data-report-form]", box).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api.report({ target_type: type, target_id: id, reason: f.reason.value,
        details: $("#r-details", box).value.trim() || null, contact_email: $("#r-email", box).value.trim() || null });
      close(); toast("Report sent. Thank you.");
    } catch (err) { toast(err.message, "err"); }
  });
}

// ---------- views -----------------------------------------------------
async function viewDay(date) {
  const a = date ? await api.articleByDate(date) : await api.latestArticle();
  if (!a) {
    view.innerHTML = `<section class="empty-state"><h1 class="story-headline">No story ${date ? "for that day" : "yet"}.</h1>
      <p>${date ? `<a href="#/">Go to today's board</a>` : "The first story goes up soon. Check back later today."}</p></section>`;
    return;
  }
  const sort = "top"; // top-voted first, every visit
  const isLatest = !date || date === (await api.latestArticle())?.publish_date;

  view.innerHTML = `
    <section class="story">
      <div class="story-inner">
        <p class="story-date">${isLatest ? "Today's story, " : ""}${longDate(a.publish_date)}</p>
        <h1 class="story-headline">${esc(a.headline)}</h1>
        ${a.dek ? `<p class="story-dek">${esc(a.dek)}</p>` : ""}
        <div class="story-body ${a.image_url ? "has-img" : ""}">
          ${a.image_url ? `<figure class="story-fig"><img src="${esc(a.image_url)}" alt="">${a.image_credit ? `<figcaption>${esc(a.image_credit)}</figcaption>` : ""}</figure>` : ""}
          <div>
            ${a.summary ? `<p class="story-summary">${esc(a.summary)}</p>` : ""}
            ${a.source_url ? `<p class="story-source">Full report: <a href="${esc(a.source_url)}" target="_blank" rel="noopener">${esc(a.source_name || "original source")}</a></p>` : ""}
          </div>
        </div>
      </div>
    </section>
    <div class="board">
      <section class="feed" aria-labelledby="feed-h">
        <div class="feed-head">
          <h2 id="feed-h">The board</h2>
          <div class="feed-tools">
            <button class="jump" data-jump>Post a take</button>
            <div class="sort" role="group" aria-label="Sort posts">
              <button data-sort="top" aria-pressed="${sort === "top"}">Top</button>
              <button data-sort="new" aria-pressed="${sort === "new"}">New</button>
            </div>
          </div>
        </div>
        <ol class="entries" id="entries"><li class="loading">Loading the board…</li></ol>
      </section>
      <aside class="side">
        <section class="submit" aria-labelledby="submit-h">
          <h2 id="submit-h">Submit your take</h2>
          <p class="submit-lede">Make a short AI video about this story and put it to the vote.</p>
          <form class="stack" id="submit-form">
            <label for="s-title">Title</label>
            <input id="s-title" required minlength="3" maxlength="140" placeholder="What are we looking at?">
            <label for="s-file">Video <span class="opt">MP4, up to ${CONFIG.MAX_UPLOAD_MB} MB</span></label>
            <input id="s-file" type="file" required accept="video/mp4,.mp4">
            <div class="preview" id="s-preview" hidden></div>
            <label for="s-tool">AI tool used</label>
            <input id="s-tool" required minlength="2" maxlength="60" list="tools" placeholder="e.g. Sora, Veo, Runway">
            <datalist id="tools"><option>Sora</option><option>Veo</option><option>Runway</option><option>Kling</option><option>Pika</option><option>Luma</option><option>Hailuo</option><option>LTX</option><option>StarkGen</option></datalist>
            <label for="s-caption">Caption <span class="opt">optional</span></label>
            <textarea id="s-caption" maxlength="1000" rows="2"></textarea>
            ${deskFieldsHTML("s")}
            <label class="check"><input type="checkbox" id="s-ok" required>
              <span>It's an AI-generated video, I have the right to share it, and it follows the <a href="terms.html#rules" target="_blank">content rules</a>. No real person in a sexual, degrading or misleading scene.</span></label>
            <button class="btn btn-primary btn-wide" id="s-btn">Post to the board</button>
          </form>
        </section>
        ${adSlot("sidebar")}
        <section class="house-rules">
          <h2>House rules</h2>
          <ul>
            <li>Every post is about the day's story.</li>
            <li>AI-made videos only, and say which tool.</li>
            <li>No real people in fake scenes that could fool or hurt them.</li>
            <li>Nothing illegal, sexual, hateful or gory.</li>
            <li>Vote on the work, argue with the idea, not the person.</li>
          </ul>
        </section>
      </aside>
    </div>`;

  $$("[data-sort]", view).forEach(b => b.addEventListener("click", () => {
    $$("[data-sort]", view).forEach(x => x.setAttribute("aria-pressed", x === b));
    loadEntries(a.id, b.dataset.sort);
  }));
  $("[data-jump]", view).addEventListener("click", () => { $("#submit-h").scrollIntoView({ behavior: "smooth" }); setTimeout(() => $("#s-title").focus({ preventScroll: true }), 400); });
  wireSubmit(a);
  loadEntries(a.id, sort);
}

async function loadEntries(articleId, sort) {
  const ol = $("#entries");
  try {
    const list = await api.posts(articleId, sort);
    const mine = await api.myVotes(list.map(p => p.id));
    if (!list.length) { ol.innerHTML = `<li class="empty">No takes yet. Be the first: use the form to post one.</li>`; return; }
    ol.innerHTML = list.map((p, i) => `<li>${entryHTML(p, { rank: sort === "top" ? i + 1 : null, mine: mine[p.id] || 0 })}</li>${i === 2 ? adSlot("infeed") : ""}`).join("");
  } catch (err) { ol.innerHTML = `<li class="empty">Couldn't load the board: ${esc(err.message)}. Refresh to try again.</li>`; }
}

function wireSubmit(article) {
  const form = $("#submit-form"); if (!form) return;
  const file = $("#s-file"), prev = $("#s-preview");
  file.addEventListener("change", () => {
    const f = file.files[0]; prev.hidden = !f; if (!f) return;
    const url = URL.createObjectURL(f);
    prev.innerHTML = f.type.startsWith("video/") ? `<video src="${url}" muted autoplay loop playsinline></video>` : `<img src="${url}" alt="Your upload">`;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = file.files[0];
    if (!f || !(f.type === "video/mp4" || /\.mp4$/i.test(f.name))) return toast("Only MP4 videos can be posted. Export your clip as MP4 and try again.", "err");
    if (f.size > CONFIG.MAX_UPLOAD_MB * 1048576) return toast(`That file is over ${CONFIG.MAX_UPLOAD_MB} MB. Export a smaller version and try again.`, "err");
    if (!(await requireUser("Choose how you'd like to post."))) return;
    const btn = $("#s-btn"); btn.disabled = true; btn.textContent = "Posting…";
    try {
      const p = await api.createPost({ articleId: article.id, title: $("#s-title").value.trim(),
        caption: $("#s-caption").value.trim(), aiTool: $("#s-tool").value.trim(), file: f, ...deskValues("s") });
      form.reset(); prev.hidden = true;
      if (p.status === "pending") toast("Sent for review. It appears on the board once a moderator approves it.");
      else { toast("Posted. Tap New to see it at the top."); loadEntries(article.id, "top"); }
    } catch (err) { toast(err.message, "err"); }
    finally { btn.disabled = false; btn.textContent = "Post to the board"; }
  });
}

async function viewPost(id) {
  const p = await api.post(id);
  if (!p) { view.innerHTML = `<section class="empty-state"><h1 class="story-headline">This post is gone.</h1><p>It may have been deleted or removed. <a href="#/">Back to today's board</a></p></section>`; return; }
  const mine = (await api.myVotes([p.id]))[p.id] || 0;
  const art = p.board_articles;
  view.innerHTML = `
    <div class="post-page">
      <p class="crumb"><a href="#/day/${art.publish_date}">${esc(art.headline)}</a></p>
      ${p.status !== "live" ? `<p class="notice">${p.status === "pending" ? "Waiting for a moderator. Only you can see this for now." : `Removed by moderators${p.removal_reason ? `: ${esc(p.removal_reason)}` : ""}.`}</p>` : ""}
      ${entryHTML(p, { mine, full: true })}
      ${adSlot("post")}
      <section class="comments" aria-labelledby="c-h">
        <h2 id="c-h">${plural(p.comment_count, "comment")}</h2>
        ${p.status === "live" ? commentFormHTML(null) : ""}
        <div id="thread"></div>
      </section>
    </div>`;
  wireCommentForm($(".c-form", view), p.id, null);
  renderThread(p.id);
}

function commentFormHTML(parentId) {
  return `<form class="c-form" data-parent="${parentId ?? ""}">
    <label class="sr" for="c-${parentId ?? "root"}">${parentId ? "Your reply" : "Your comment"}</label>
    <textarea id="c-${parentId ?? "root"}" required maxlength="2000" rows="${parentId ? 2 : 3}" placeholder="${parentId ? "Write a reply" : "Say something about this take"}"></textarea>
    ${deskFieldsHTML("cd-" + (parentId ?? "root"))}
    <div class="c-actions">${parentId ? `<button type="button" class="link" data-cancel>Cancel</button>` : ""}<button class="btn btn-ink">${parentId ? "Reply" : "Comment"}</button></div>
  </form>`;
}

function wireCommentForm(form, postId, parentId) {
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ta = $("textarea", form); const body = ta.value.trim(); if (!body) return;
    if (!(await requireUser("Sign in, or stay anonymous, to comment."))) return;
    try { await api.addComment(postId, parentId, body, deskValues("cd-" + (parentId ?? "root"))); ta.value = ""; toast(parentId ? "Reply posted" : "Comment posted"); renderThread(postId); }
    catch (err) { toast(err.message, "err"); }
  });
  $("[data-cancel]", form)?.addEventListener("click", () => form.remove());
}

async function renderThread(postId) {
  const list = await api.comments(postId);
  const byId = new Map(list.map(c => [c.id, { ...c, kids: [] }]));
  const roots = [];
  for (const c of byId.values()) (c.parent_id && byId.has(c.parent_id) ? byId.get(c.parent_id).kids : roots).push(c);
  const one = (c, depth) => `<li class="comment" id="c${c.id}">
      <p class="c-meta"><b>${esc(c.author_name)}</b><span>${ago(c.created_at)}</span></p>
      <p class="c-body">${c.status === "removed" ? `<i>Removed by moderators.</i>` : esc(c.body)}</p>
      <p class="c-tools"><button class="link" data-reply="${c.id}">Reply</button><button class="link" data-report="comment:${c.id}">Report</button>
        ${me && c.user_id === me.id ? `<button class="link" data-del-c="${c.id}">Delete</button>` : ""}</p>
      ${c.kids.length ? `<ol class="${depth < 5 ? "kids" : "kids flat"}">${c.kids.map(k => one(k, depth + 1)).join("")}</ol>` : ""}
    </li>`;
  const t = $("#thread");
  t.innerHTML = roots.length ? `<ol class="thread">${roots.map(c => one(c, 0)).join("")}</ol>` : `<p class="empty">No comments yet. Start the conversation.</p>`;
  $(".comments h2").textContent = plural(list.length, "comment");
  $$("[data-reply]", t).forEach(b => b.addEventListener("click", () => {
    const li = b.closest(".comment"); if ($(":scope > .c-form", li)) return;
    b.closest(".c-tools").insertAdjacentHTML("afterend", commentFormHTML(b.dataset.reply));
    const f = $(":scope > .c-form", li); wireCommentForm(f, postId, Number(b.dataset.reply)); $("textarea", f).focus();
  }));
  $$("[data-del-c]", t).forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Delete this comment and its replies?")) return;
    try { await api.deleteComment(Number(b.dataset.delC)); renderThread(postId); } catch (err) { toast(err.message, "err"); }
  }));
}

async function viewArchive() {
  const list = await api.archive();
  view.innerHTML = `<div class="page narrow">
    <h1 class="page-title">Past stories</h1>
    <ol class="archive">${list.map(a => `<li><a href="#/day/${a.publish_date}"><time>${shortDate(a.publish_date)}</time><span>${esc(a.headline)}</span></a></li>`).join("")}</ol>
  </div>`;
}

function viewAbout() {
  view.innerHTML = `<article class="page narrow about">
    <h1 class="page-title">About StarkGen</h1>
    <p class="lede">StarkGen is a community board where every day's news gets answered with AI video. One story goes up each day. You make a short AI video about it, everyone votes, and the best rise to the top.</p>

    <h2 class="sub">How it works</h2>
    <ol class="steps">
      <li><div><b>Read today's story</b>A short summary of one news story, with a link to the full report.</div></li>
      <li><div><b>Make your take</b>Use any AI video tool to make a clip of about 10 seconds that says something about the story: funny, sharp, strange or serious. Post it as an MP4 and say which tool you used.</div></li>
      <li><div><b>Vote and comment</b>Upvote the takes you like, downvote the ones that miss, and argue about them in the comments. The most upvoted videos sit at the top of the board.</div></li>
      <li><div><b>Come back tomorrow</b>A new story goes up every day. Older stories and their videos stay in Past stories.</div></li>
    </ol>

    <h2 class="sub">Anonymous or signed in</h2>
    <ul class="facts">
      <li><b>Anonymous:</b> tap "Continue anonymously" and you get a random name like anon_3fa21. You can vote, comment and post. Your videos are checked by a moderator before they appear.</li>
      <li><b>Signed in with email or Google:</b> pick your own display name, your videos go live straight away, and you can climb the leaderboard. Your identity also follows you to other devices.</li>
    </ul>

    <h2 class="sub">The leaderboard</h2>
    <p>The <a href="#/leaderboard">leaderboard</a> ranks signed-in members by the upvotes their videos receive. Check "This week" for the current race or "All time" for the overall standings.</p>
    <ul class="facts">
      <li>Only upvotes count. A downvote doesn't take points away from your leaderboard total.</li>
      <li>Votes on your own videos don't count.</li>
      <li>Anonymous posts and removed posts aren't ranked.</li>
    </ul>

    <h2 class="sub">Keeping it good</h2>
    <p>Everything posted here is AI-generated and labelled with the tool that made it. Most posts come from the community; the StarkGen team also posts to get conversations going. Real people can't be put in fake scenes that could fool or hurt them, and anything illegal, sexual, hateful or gory is removed. Every post and comment has a Report link, and a moderator reviews each report. Read the full <a href="terms.html#rules">content rules</a>.</p>

    <h2 class="sub">Free and non-commercial</h2>
    <p>StarkGen is free to use and isn't run to make money. New to AI video? Start with the <a href="#/tips">prompt tips</a>. Questions or ideas: <a href="mailto:${esc(CONFIG.CONTACT_EMAIL)}">${esc(CONFIG.CONTACT_EMAIL)}</a>.</p>
    <p class="tips-cta"><a class="btn btn-primary" href="#/">See today's story</a></p>
  </article>`;
}

function viewTips() {
  const ex = (label, text) => `<figure class="tip-ex"><figcaption>${label}</figcaption><p>${text}</p></figure>`;
  view.innerHTML = `<article class="page narrow tips">
    <h1 class="page-title">How to write a prompt that lands</h1>
    <p class="lede">A good AI video is mostly a good prompt. These tips work in Sora, Veo, Runway, Kling and most other video tools. Aim for clips around 10 seconds.</p>

    <h2 class="sub">Start with one joke</h2>
    <p>Before you write anything, finish this sentence: <i>"The funny part is…"</i>. If you can't, the video won't be funny either. One clear idea beats five clever ones squeezed into ten seconds.</p>
    <p>Satire usually works by taking the real story and pushing one detail too far, or by showing it somewhere it doesn't belong: a bank outage as a nature documentary, a rocket landing as a sports replay.</p>

    <h2 class="sub">Use the same six parts every time</h2>
    <ol class="tips-list">
      <li><b>Subject:</b> who or what is on screen. Be specific: "a tired office worker in a grey suit", not "a person".</li>
      <li><b>Action:</b> what happens, in order. Video models follow a sequence well.</li>
      <li><b>Setting:</b> where and when. "Empty airport baggage hall at 3am" sets the mood in six words.</li>
      <li><b>Camera:</b> how it's filmed. Static wide shot, slow push-in, handheld, drone, close-up.</li>
      <li><b>Style:</b> the look. Photoreal, documentary, 1990s VHS, glossy TV ad, claymation.</li>
      <li><b>Sound:</b> if your tool makes audio. Music style, background noise, one sound effect at the punchline.</li>
    </ol>

    <h2 class="sub">Time the beats</h2>
    <p>Split the clip into three moments and give each a time. The model paces the video much better.</p>
    ${ex("Template", "10-second video, [style], [setting]. 0–3s: [set the scene]. 3–7s: [the thing happens]. 7–10s: [the punchline or reaction]. [Camera]. [Sound].")}
    ${ex("Example: the bank outage", "10-second video, dry office comedy, dim server room. 0–3s: a huge ancient server labelled \"THE ON-PREMISE HARDWARE\", covered in duct tape. 3–7s: a nervous engineer blows into the cable like an old game cartridge and plugs it back in. 7–10s: every screen flashes \"Please try back later\" and he slowly turns to the camera. Handheld documentary style, server hum, one sad beep.")}

    <h2 class="sub">Small things that make a big difference</h2>
    <ul class="tips-list">
      <li><b>Keep on-screen text short.</b> Two or three words, in quotes. Long sentences come out garbled.</li>
      <li><b>Deadpan is funnier.</b> Ask for serious music, realistic lighting and straight faces. The contrast with the absurd idea is the joke.</li>
      <li><b>One camera move at most.</b> Ten seconds is short; several cuts and moves make the model lose track.</li>
      <li><b>End on a reaction.</b> A look to camera, a sigh, a freeze. It tells viewers where to laugh.</li>
      <li><b>Generate three, post one.</b> The same prompt gives different results each time. Pick the best.</li>
      <li><b>Change one thing at a time.</b> If it's nearly right, adjust one detail and run it again rather than rewriting everything.</li>
    </ul>

    <h2 class="sub">Stay inside the rules</h2>
    <ul class="tips-list">
      <li>Invent your characters. Don't use real people's faces or names, especially in anything that could look like real footage.</li>
      <li>Use made-up brands ("Big Bank", "MegaAir") instead of real logos.</li>
      <li>Punch up, not down. Joke about the situation, the powerful and the absurd, not about victims.</li>
      <li>No gore, nothing sexual, nothing hateful. Read the full <a href="terms.html#rules">content rules</a>.</li>
    </ul>
    <p class="tips-cta"><a class="btn btn-primary" href="#/">Make a take on today's story</a></p>
  </article>`;
}

async function viewLeaderboard(period = "week") {
  view.innerHTML = `<div class="page narrow">
    <h1 class="page-title">Leaderboard</h1>
    <p class="lede">Members ranked by the upvotes their videos receive. Only members signed in with email or Google are ranked; votes on your own posts don't count.</p>
    <div class="sort lb-toggle" role="group" aria-label="Period">
      <button data-period="week" aria-pressed="${period === "week"}">This week</button>
      <button data-period="all" aria-pressed="${period === "all"}">All time</button>
    </div>
    <div id="lb"><p class="empty">Loading…</p></div>
    ${me?.isAnon ? `<p class="notice lb-note">You're posting anonymously, so you're not on the board. Sign out and sign in with email or Google to start counting.</p>`
      : !me ? `<p class="fine">Want a spot? <button class="link" data-lb-join>Sign in with email or Google</button> and post a take.</p>` : ""}
  </div>`;
  $$("[data-period]", view).forEach(b => b.addEventListener("click", () => viewLeaderboard(b.dataset.period)));
  $("[data-lb-join]", view)?.addEventListener("click", () => requireUser());
  try {
    const rows = await api.leaderboard(period);
    const mine = me?.username || null;
    $("#lb").innerHTML = rows.length ? `<ol class="lb">${rows.map(r => `
      <li class="${r.name === mine ? "is-me" : ""}">
        <span class="lb-rank">${r.rank}</span>
        <span class="lb-name">${esc(r.name)}${r.name === mine ? " <small>you</small>" : ""}</span>
        <span class="lb-score"><b>${r.upvotes}</b> ${r.upvotes === 1 ? "upvote" : "upvotes"}</span>
        <span class="lb-posts">${plural(Number(r.posts), "post")}</span>
      </li>`).join("")}</ol>`
      : `<p class="empty">No upvotes ${period === "week" ? "this week" : "yet"}. Post a take and be first on the board.</p>`;
  } catch (err) { $("#lb").innerHTML = `<p class="empty">Couldn't load the leaderboard: ${esc(err.message)}</p>`; }
}

async function viewMe() {
  if (!me) { view.innerHTML = `<div class="page narrow"><h1 class="page-title">Your account</h1><p>You're not signed in.</p><button class="btn btn-primary" id="go-in">Sign in</button></div>`; $("#go-in").onclick = () => requireUser().then(() => route()); return; }
  const mine = await api.myPosts();
  view.innerHTML = `<div class="page narrow">
    <h1 class="page-title">Your account</h1>
    <p class="lede">${me.isAnon ? "You're posting anonymously on this device. If you clear your browser data you lose access to this identity." : `Signed in as ${esc(me.email)}.`}</p>
    <form class="stack inline-form" id="uname">
      <label for="u">Display name</label>
      <div class="row"><input id="u" pattern="[A-Za-z0-9_]{3,20}" title="3 to 20 letters, numbers or underscores" value="${esc(me.username || "")}" placeholder="pick_a_name"><button class="btn btn-ink">Save name</button></div>
    </form>
    <h2 class="sub">Your posts</h2>
    ${mine.length ? `<ul class="mine">${mine.map(p => `<li><a href="#/p/${p.id}">${esc(p.title)}</a><span class="status s-${p.status}">${p.status === "live" ? "Live" : p.status === "pending" ? "Waiting for review" : "Removed"}</span>${p.removal_reason ? `<p class="fine">Reason: ${esc(p.removal_reason)}. If you think this is wrong, email ${esc(CONFIG.CONTACT_EMAIL)}.</p>` : ""}</li>`).join("")}</ul>` : `<p class="empty">You haven't posted yet.</p>`}
    <button class="btn btn-line" id="out">Sign out</button>
  </div>`;
  $("#uname").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await api.setUsername($("#u").value.trim()); await refreshUser(); toast("Name saved. New posts and comments use it."); }
    catch (err) { toast(/duplicate|unique/i.test(err.message) ? "That name is taken. Try another." : err.message, "err"); }
  });
  $("#out").onclick = async () => { await api.signOut(); await refreshUser(); location.hash = "#/"; };
}

async function viewAdmin() {
  if (!me?.isAdmin) { view.innerHTML = `<div class="page narrow"><h1 class="page-title">Desk</h1><p>This page is for moderators.</p></div>`; return; }
  const todayStr = new Date().toISOString().slice(0, 10);
  const [pending, reports, settings, existing, stories] = await Promise.all([api.pendingPosts(), api.openReports(), api.getSettings(), api.articleByDate(todayStr), api.allArticles()]);
  const a = existing || {};
  const reasonSelect = (id) => `<select id="${id}" aria-label="Reason for removal">${Object.values(REASONS).map(r => `<option>${esc(r)}</option>`).join("")}</select>`;

  const reportRows = await Promise.all(reports.map(async r => {
    const t = await api.getTarget(r.target_type, r.target_id);
    const preview = !t ? "<i>Already deleted</i>" : r.target_type === "post"
      ? `<a href="#/p/${t.id}">${esc(t.title)}</a> by ${esc(t.author_name)}` : `“${esc(t.body.slice(0, 160))}” by ${esc(t.author_name)}`;
    return `<li class="desk-item" data-report-id="${r.id}" data-type="${r.target_type}" data-target="${r.target_id}">
      <p><b>${esc(REASONS[r.reason])}</b>, ${ago(r.created_at)}${r.contact_email ? `, reply to ${esc(r.contact_email)}` : ""}</p>
      ${r.details ? `<p class="fine">${esc(r.details)}</p>` : ""}<p>${preview}</p>
      <div class="row">${reasonSelect("rr" + r.id)}<button class="btn btn-alert" data-act="remove">Remove content</button><button class="btn btn-line" data-act="dismiss">Dismiss</button></div></li>`;
  }));

  view.innerHTML = `<div class="page">
    <h1 class="page-title">Desk</h1>
    <div class="desk">
      <section>
        <h2 class="sub">Write or edit a story</h2>
        <p class="fine">Pick any date, past or future. If a story already exists for that date it loads here so you can edit it. Past dates go live straight away; future dates appear on the day.</p>
        <form class="stack" id="art">
          <label for="a-date">Date</label><input id="a-date" type="date" required value="${esc(a.publish_date || todayStr)}">
          <label for="a-head">Headline</label><input id="a-head" required maxlength="200" value="${esc(a.headline || "")}">
          <label for="a-dek">Standfirst <span class="opt">one or two sentences under the headline</span></label><textarea id="a-dek" maxlength="400" rows="2">${esc(a.dek || "")}</textarea>
          <label for="a-sum">Summary in your own words</label><textarea id="a-sum" maxlength="3000" rows="5">${esc(a.summary || "")}</textarea>
          <label for="a-src">Source name</label><input id="a-src" maxlength="80" value="${esc(a.source_name || "")}" placeholder="RTÉ News">
          <label for="a-url">Source link</label><input id="a-url" type="url" value="${esc(a.source_url || "")}" placeholder="https://">
          <label for="a-img">Image link <span class="opt">only images you have the right to use</span></label><input id="a-img" type="url" value="${esc(a.image_url || "")}">
          <label for="a-cred">Image credit</label><input id="a-cred" maxlength="160" value="${esc(a.image_credit || "")}">
          <button class="btn btn-primary" id="a-btn">${existing ? "Save changes" : "Publish story"}</button>
        </form>
        <h2 class="sub">All stories (${stories.length})</h2>
        <p class="fine">To add videos or comments to an older story, open its board and use the Desk options under the forms.</p>
        <ul class="desk-stories">${stories.map(s => `<li><time>${shortDate(s.publish_date)}</time><span>${esc(s.headline)}</span>
          <button class="link" data-edit-date="${s.publish_date}">Edit</button><a href="#/day/${s.publish_date}">Open board</a></li>`).join("")}</ul>
      </section>
      <section>
        <h2 class="sub">Waiting for review (${pending.length})</h2>
        ${pending.length ? `<ul class="desk-list">${pending.map(p => `<li class="desk-item" data-pending="${p.id}">
          ${mediaHTML(p)}<p><b>${esc(p.title)}</b> by ${esc(p.author_name)}, ${ago(p.created_at)}</p>${p.caption ? `<p class="fine">${esc(p.caption)}</p>` : ""}
          <div class="row"><button class="btn btn-primary" data-act="approve">Approve</button>${reasonSelect("pr" + p.id)}<button class="btn btn-alert" data-act="reject">Remove</button></div></li>`).join("")}</ul>` : `<p class="empty">Nothing waiting.</p>`}

        <h2 class="sub">Open reports (${reports.length})</h2>
        ${reports.length ? `<ul class="desk-list">${reportRows.join("")}</ul>` : `<p class="empty">No open reports.</p>`}

        <h2 class="sub">Settings</h2>
        <label class="check"><input type="checkbox" id="set-anon" ${settings.anon_posts_need_approval ? "checked" : ""}><span>Hold anonymous posts for review before they go live</span></label>
      </section>
    </div></div>`;

  const fillStory = async (date) => {
    const x = (await api.articleByDate(date)) || {};
    const set = (id, v) => ($(id).value = v || "");
    set("#a-head", x.headline); set("#a-dek", x.dek); set("#a-sum", x.summary); set("#a-src", x.source_name);
    set("#a-url", x.source_url); set("#a-img", x.image_url); set("#a-cred", x.image_credit);
    $("#a-btn").textContent = x.headline ? "Save changes" : "Publish story";
  };
  $("#a-date").addEventListener("change", (e) => e.target.value && fillStory(e.target.value));
  $$("[data-edit-date]").forEach(b => b.addEventListener("click", () => {
    $("#a-date").value = b.dataset.editDate; fillStory(b.dataset.editDate); $("#art").scrollIntoView({ behavior: "smooth" });
  }));
  $("#art").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim() || null;
    try {
      await api.upsertArticle({ publish_date: $("#a-date").value, headline: v("#a-head"), dek: v("#a-dek"), summary: v("#a-sum"),
        source_name: v("#a-src"), source_url: v("#a-url"), image_url: v("#a-img"), image_credit: v("#a-cred") });
      toast("Story saved"); route();
    } catch (err) { toast(err.message, "err"); }
  });
  $$("[data-pending]").forEach(li => li.addEventListener("click", async (e) => {
    const act = e.target.dataset.act; if (!act) return;
    const id = Number(li.dataset.pending);
    try {
      await api.moderatePost(id, act === "approve" ? "live" : "removed", act === "approve" ? null : $("#pr" + id).value);
      toast(act === "approve" ? "Approved" : "Removed"); li.remove();
    } catch (err) { toast(err.message, "err"); }
  }));
  $$("[data-report-id]").forEach(li => li.addEventListener("click", async (e) => {
    const act = e.target.dataset.act; if (!act) return;
    const id = Number(li.dataset.reportId);
    try {
      if (act === "remove") {
        const reason = $("#rr" + id).value;
        if (li.dataset.type === "post") await api.moderatePost(Number(li.dataset.target), "removed", reason);
        else await api.moderateComment(Number(li.dataset.target), "removed", reason);
      }
      await api.resolveReport(id, act === "remove" ? "actioned" : "dismissed");
      toast(act === "remove" ? "Removed" : "Dismissed"); li.remove();
    } catch (err) { toast(err.message, "err"); }
  }));
  $("#set-anon").addEventListener("change", async (e) => {
    try { await api.updateSettings({ anon_posts_need_approval: e.target.checked }); toast("Setting saved"); } catch (err) { toast(err.message, "err"); }
  });
}

// ---------- router ----------------------------------------------------
async function route() {
  const h = location.hash.replace(/^#/, "") || "/";
  let m;
  try {
    if (h === "/" || h === "") await viewDay(null);
    else if ((m = h.match(/^\/day\/(\d{4}-\d{2}-\d{2})$/))) await viewDay(m[1]);
    else if ((m = h.match(/^\/p\/(\d+)$/))) await viewPost(Number(m[1]));
    else if (h === "/archive") await viewArchive();
    else if (h === "/tips") viewTips();
    else if (h === "/about") viewAbout();
    else if (h === "/leaderboard") await viewLeaderboard();
    else if (h === "/me") await viewMe();
    else if (h === "/admin") await viewAdmin();
    else view.innerHTML = `<section class="empty-state"><h1 class="story-headline">Page not found.</h1><p><a href="#/">Back to today's board</a></p></section>`;
  } catch (err) {
    view.innerHTML = `<section class="empty-state"><h1 class="story-headline">Something broke.</h1><p>${esc(err.message)}. Refresh the page to try again.</p></section>`;
  }
  $$(".nav a").forEach(a => a.toggleAttribute("aria-current", a.getAttribute("href") === "#" + h || (h === "/" && a.getAttribute("href") === "#/")));
  window.scrollTo(0, 0);
}

if (CONFIG.SHOW_AD_SLOTS) $$(".ad-slot[hidden]").forEach(el => (el.hidden = false));
if (api.demo) document.body.insertAdjacentHTML("afterbegin", `<p class="demo-bar">Demo mode: sample data, nothing is saved. Set DEMO to false in config.js to go live.</p>`);

api.onAuthChange(async () => { await refreshUser(); });
await refreshUser();
window.addEventListener("hashchange", route);
route();
