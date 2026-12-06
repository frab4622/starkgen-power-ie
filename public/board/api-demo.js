// Demo data layer: fake, in-memory. Lets you preview the site with no backend.
const svg = (bg, shapes) => "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520"><rect width="800" height="520" fill="${bg}"/>${shapes}</svg>`);

const ART = [
  svg("#0A2647", `<rect x="0" y="330" width="800" height="190" fill="#14365f"/><rect x="120" y="250" width="520" height="130" rx="22" fill="#8EC5F0"/><rect x="150" y="275" width="90" height="55" fill="#0A2647"/><rect x="260" y="275" width="90" height="55" fill="#0A2647"/><rect x="370" y="275" width="90" height="55" fill="#0A2647"/><rect x="480" y="275" width="130" height="55" fill="#FFD166"/><circle cx="210" cy="395" r="34" fill="#061a33"/><circle cx="560" cy="395" r="34" fill="#061a33"/><circle cx="680" cy="90" r="46" fill="#E2F0FB"/>`),
  svg("#E2F0FB", `<circle cx="400" cy="260" r="190" fill="#1D5FD1"/><rect x="250" y="200" width="300" height="120" rx="16" fill="#fff"/><text x="400" y="278" font-family="Arial Black, sans-serif" font-size="64" text-anchor="middle" fill="#0A2647">46A</text><rect x="0" y="470" width="800" height="50" fill="#0A2647"/>`),
  svg("#D62839", `<rect x="60" y="60" width="680" height="400" fill="#0A2647"/><path d="M60 460 400 140 740 460Z" fill="#8EC5F0"/><circle cx="400" cy="300" r="60" fill="#FFD166"/>`),
  svg("#8EC5F0", `<rect x="0" y="380" width="800" height="140" fill="#0A2647"/><g fill="#fff">${Array.from({length:9},(_,i)=>`<rect x="${40+i*82}" y="${170+((i*37)%120)}" width="60" height="${210-((i*37)%120)}"/>`).join("")}</g><circle cx="120" cy="90" r="40" fill="#FFD166"/>`),
];

export function demoApi() {
  const now = Date.now();
  const iso = d => new Date(d).toISOString();
  const today = new Date().toISOString().slice(0, 10);
  const day = n => new Date(now - n * 864e5).toISOString().slice(0, 10);
  let user = null, nextId = 100;

  const articles = [
    { id: 3, publish_date: today, headline: "Dublin will run driverless night buses on the 46A from spring",
      dek: "The city is betting a six-month trial can fix late-night transport without hiring drivers it can't find. Unions call it a test run for job cuts.",
      summary: "Sample story for the demo. The National Transport Authority says four autonomous electric buses will run between midnight and 5am on one of the city's busiest routes, with a safety steward on board for the first three months. Fares stay the same. Critics point to a winter of cancelled night services and ask why the money isn't going on recruitment.",
      source_name: "Sample Wire", source_url: "https://example.com", image_url: null },
    { id: 2, publish_date: day(1), headline: "Cork's new harbour bridge opens two years late and twice the budget", source_name: "Sample Wire" },
    { id: 1, publish_date: day(2), headline: "EU agrees to label every AI-made image online", source_name: "Sample Wire" },
  ];
  const posts = [
    { id: 1, article_id: 3, author_name: "nightowl_dub", title: "The 46A at 3am, as nobody has ever seen it: empty, glowing, on time", caption: "Made it look like a lighthouse on wheels.", ai_tool: "Midjourney v8", media_path: ART[0], media_type: "image", status: "live", score: 214, comment_count: 3, created_at: iso(now - 3.1e6), user_id: "u1" },
    { id: 2, article_id: 3, author_name: "anon_7f3c2", title: "Route sign for the robot era", caption: null, ai_tool: "Flux 2", media_path: ART[1], media_type: "image", status: "live", score: 88, comment_count: 0, created_at: iso(now - 7.4e6), user_id: "u2" },
    { id: 3, article_id: 3, author_name: "sinead_makes", title: "Union poster from 2027, imagined", caption: "Bold colours because the argument is bold.", ai_tool: "Ideogram 3", media_path: ART[2], media_type: "image", status: "live", score: 41, comment_count: 1, created_at: iso(now - 1.2e6), user_id: "u3" },
    { id: 4, article_id: 3, author_name: "anon_19be0", title: "Skyline from the top deck, no driver in sight", caption: null, ai_tool: "Sora 2", media_path: ART[3], media_type: "image", status: "live", score: -3, comment_count: 0, created_at: iso(now - 4e5), user_id: "u4" },
  ];
  const comments = [
    { id: 1, post_id: 1, parent_id: null, author_name: "busfan_46", body: "The glow on the windows is perfect. This is exactly what the 3am 46A feels like.", status: "live", created_at: iso(now - 2.4e6), user_id: "u5" },
    { id: 2, post_id: 1, parent_id: 1, author_name: "nightowl_dub", body: "Ha, thanks. Took about forty prompts to stop it adding a driver.", status: "live", created_at: iso(now - 2e6), user_id: "u1" },
    { id: 3, post_id: 1, parent_id: null, author_name: "anon_4410a", body: "Would love a version where it's raining. That's the real Dublin night.", status: "live", created_at: iso(now - 9e5), user_id: "u6" },
    { id: 4, post_id: 3, parent_id: null, author_name: "anon_88e01", body: "Strong design. The red does the arguing for you.", status: "live", created_at: iso(now - 6e5), user_id: "u7" },
  ];
  const votes = {};
  const reports = [{ id: 1, target_type: "post", target_id: 4, reason: "off_topic", details: "Not really about the buses?", status: "open", created_at: iso(now - 3e5) }];
  const settings = { anon_posts_need_approval: true, posts_per_hour: 5, comments_per_hour: 30 };
  const listeners = [];
  const fire = () => listeners.forEach(f => f());
  const wait = (v) => new Promise(r => setTimeout(() => r(v), 120));

  return {
    demo: true,
    onAuthChange(cb) { listeners.push(cb); },
    async getUser() { return user; },
    async signInAnon() { user = { id: "me", isAnon: true, email: null, username: null, isAdmin: true }; fire(); },
    async signInEmail(email) { user = { id: "me", isAnon: false, email, username: null, isAdmin: true }; fire(); },
    async signInGoogle() { return this.signInEmail("you@gmail.com"); },
    async signOut() { user = null; fire(); },
    async setUsername(n) { user.username = n; fire(); },
    mediaUrl(path) { return path; },
    async latestArticle() { return wait(articles[0]); },
    async articleByDate(d) { return wait(articles.find(a => a.publish_date === d) || null); },
    async archive() { return wait(articles); },
    async posts(articleId, sort) {
      const list = posts.filter(p => p.article_id === articleId && p.status === "live");
      list.sort(sort === "new" ? (a, b) => b.created_at.localeCompare(a.created_at) : (a, b) => b.score - a.score);
      return wait(list.map(p => ({ ...p })));
    },
    async post(id) { const p = posts.find(p => p.id === id); return wait(p ? { ...p, board_articles: articles.find(a => a.id === p.article_id) } : null); },
    async myPosts() { return posts.filter(p => p.user_id === "me"); },
    async myVotes() { return { ...votes }; },
    async vote(postId, value) { const p = posts.find(p => p.id === postId); p.score += value - (votes[postId] || 0); votes[postId] = value; },
    async comments(postId) { return wait(comments.filter(c => c.post_id === postId)); },
    async addComment(postId, parentId, body, o = {}) {
      const c = { id: nextId++, post_id: postId, parent_id: parentId, body, status: "live", author_name: o.authorName || user.username || "anon_demo", created_at: o.createdAt || new Date().toISOString(), user_id: "me" };
      comments.push(c); posts.find(p => p.id === postId).comment_count++; return c;
    },
    async deleteComment(id) { const i = comments.findIndex(c => c.id === id); comments.splice(i, 1); },
    async createPost({ articleId, title, caption, aiTool, file, authorName, createdAt }) {
      const p = { id: nextId++, article_id: articleId, title, caption, ai_tool: aiTool, media_path: URL.createObjectURL(file),
        media_type: "video", author_name: authorName || user.username || "anon_demo",
        status: user.isAdmin ? "live" : user.isAnon && settings.anon_posts_need_approval ? "pending" : "live", score: 0, comment_count: 0,
        created_at: createdAt || new Date().toISOString(), user_id: "me" };
      posts.push(p); return p;
    },
    async deletePost(p) { posts.splice(posts.findIndex(x => x.id === p.id), 1); },
    async report(r) { reports.push({ id: nextId++, status: "open", created_at: new Date().toISOString(), ...r }); },
    async leaderboard(period) {
      const all = [["nightowl_dub", 412, 9], ["sinead_makes", 268, 6], ["busfan_46", 151, 4], ["deadpan_dara", 97, 5], ["clay_and_chaos", 40, 2]];
      return wait(all.map(([name, up, posts], i) => ({ rank: i + 1, name, upvotes: period === "week" ? Math.round(up / 4) : up, posts })));
    },
    async allArticles() { return [...articles].sort((a, b) => b.publish_date.localeCompare(a.publish_date)); },
    async upsertArticle(a) { const i = articles.findIndex(x => x.publish_date === a.publish_date); const row = { id: i >= 0 ? articles[i].id : nextId++, ...a }; if (i >= 0) articles[i] = row; else articles.unshift(row); return row; },
    async pendingPosts() { return posts.filter(p => p.status === "pending"); },
    async moderatePost(id, status, reason) { Object.assign(posts.find(p => p.id === id), { status, removal_reason: reason }); },
    async moderateComment(id, status, reason) { Object.assign(comments.find(c => c.id === id), { status, removal_reason: reason }); },
    async openReports() { return reports.filter(r => r.status === "open"); },
    async resolveReport(id, status) { reports.find(r => r.id === id).status = status; },
    async getSettings() { return { ...settings }; },
    async updateSettings(s) { Object.assign(settings, s); },
    async getTarget(type, id) { return (type === "post" ? posts : comments).find(x => x.id === id) || null; },
  };
}
