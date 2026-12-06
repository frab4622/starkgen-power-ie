// Real data layer: Supabase (database, auth, storage)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export function supabaseApi(CONFIG) {
  const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  const BUCKET = "board-media";
  const today = () => new Date().toISOString().slice(0, 10);
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  let cachedUser;

  const api = {
    onAuthChange(cb) { sb.auth.onAuthStateChange(() => { cachedUser = undefined; cb(); }); },

    async getUser() {
      if (cachedUser !== undefined) return cachedUser;
      const { data } = await sb.auth.getUser();
      const u = data?.user;
      if (!u) return (cachedUser = null);
      const { data: prof } = await sb.from("board_profiles").select("username").eq("id", u.id).maybeSingle();
      const { data: isAdmin } = await sb.rpc("board_is_admin");
      return (cachedUser = {
        id: u.id, isAnon: !!u.is_anonymous, email: u.email || null,
        username: prof?.username || null, isAdmin: !!isAdmin,
      });
    },
    async signInAnon(captchaToken) {
      must(await sb.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined));
    },
    async signInEmail(email, captchaToken) {
      must(await sb.auth.signInWithOtp({
        email, options: { emailRedirectTo: location.origin + location.pathname, ...(captchaToken ? { captchaToken } : {}) },
      }));
    },
    async signInGoogle() {
      must(await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } }));
    },
    async signOut() { await sb.auth.signOut(); cachedUser = undefined; },
    async setUsername(username) {
      const u = await api.getUser();
      must(await sb.from("board_profiles").upsert({ id: u.id, username }));
      cachedUser = undefined;
    },

    mediaUrl(path) { return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl; },

    async latestArticle() {
      return must(await sb.from("board_articles").select("*").lte("publish_date", today())
        .order("publish_date", { ascending: false }).limit(1).maybeSingle());
    },
    async articleByDate(date) {
      return must(await sb.from("board_articles").select("*").eq("publish_date", date).maybeSingle());
    },
    async archive() {
      return must(await sb.from("board_articles").select("id,publish_date,headline,source_name")
        .lte("publish_date", today()).order("publish_date", { ascending: false }).limit(120));
    },
    async posts(articleId, sort) {
      let q = sb.from("board_posts").select("*").eq("article_id", articleId).eq("status", "live");
      q = sort === "new" ? q.order("created_at", { ascending: false })
                         : q.order("score", { ascending: false }).order("created_at", { ascending: false });
      return must(await q.limit(100));
    },
    async post(id) {
      return must(await sb.from("board_posts").select("*, board_articles(publish_date, headline)").eq("id", id).maybeSingle());
    },
    async myPosts() {
      const u = await api.getUser(); if (!u) return [];
      return must(await sb.from("board_posts").select("id,title,status,removal_reason,created_at")
        .eq("user_id", u.id).order("created_at", { ascending: false }).limit(50));
    },
    async myVotes(postIds) {
      const u = await api.getUser();
      if (!u || !postIds.length) return {};
      const rows = must(await sb.from("board_votes").select("post_id,value").in("post_id", postIds));
      return Object.fromEntries(rows.map(r => [r.post_id, r.value]));
    },
    async vote(postId, value) {
      if (value === 0) must(await sb.from("board_votes").delete().eq("post_id", postId));
      else must(await sb.from("board_votes").upsert({ post_id: postId, value }, { onConflict: "post_id,user_id" }));
    },
    async comments(postId) {
      return must(await sb.from("board_comments").select("*").eq("post_id", postId).order("created_at"));
    },
    async addComment(postId, parentId, body, { authorName, createdAt } = {}) {
      const row = { post_id: postId, parent_id: parentId, body };
      if (authorName) row.author_name = authorName;
      if (createdAt) row.created_at = createdAt;
      return must(await sb.from("board_comments").insert(row).select().single());
    },
    async deleteComment(id) { must(await sb.from("board_comments").delete().eq("id", id)); },
    async createPost({ articleId, title, caption, aiTool, file, authorName, createdAt }) {
      const u = await api.getUser();
      const ext = "mp4";
      const path = `${u.id}/${crypto.randomUUID()}.${ext}`;
      must(await sb.storage.from(BUCKET).upload(path, file, { contentType: "video/mp4", upsert: false }));
      const { data, error } = await sb.from("board_posts").insert({
        article_id: articleId, title, caption: caption || null, ai_tool: aiTool,
        media_path: path, media_type: "video",
        ...(authorName ? { author_name: authorName } : {}), ...(createdAt ? { created_at: createdAt } : {}),
      }).select().single();
      if (error) { await sb.storage.from(BUCKET).remove([path]); throw new Error(error.message); }
      return data;
    },
    async deletePost(post) {
      must(await sb.from("board_posts").delete().eq("id", post.id));
      await sb.storage.from(BUCKET).remove([post.media_path]);
    },
    async report(r) {
      const u = await api.getUser();
      must(await sb.from("board_reports").insert({ ...r, reporter_id: u?.id || null }));
    },

    async leaderboard(period) {
      return must(await sb.rpc("board_leaderboard", { period, lim: 50 }));
    },
    // ---- Desk (admin) ----
    async allArticles() {
      return must(await sb.from("board_articles").select("id,publish_date,headline").order("publish_date", { ascending: false }).limit(500));
    },
    async upsertArticle(a) {
      return must(await sb.from("board_articles").upsert(a, { onConflict: "publish_date" }).select().single());
    },
    async pendingPosts() {
      return must(await sb.from("board_posts").select("*").eq("status", "pending").order("created_at"));
    },
    async moderatePost(id, status, reason) {
      must(await sb.from("board_posts").update({ status, removal_reason: reason || null }).eq("id", id));
    },
    async moderateComment(id, status, reason) {
      must(await sb.from("board_comments").update({ status, removal_reason: reason || null }).eq("id", id));
    },
    async openReports() {
      return must(await sb.from("board_reports").select("*").eq("status", "open").order("created_at"));
    },
    async resolveReport(id, status) { must(await sb.from("board_reports").update({ status }).eq("id", id)); },
    async getSettings() { return must(await sb.from("board_settings").select("*").eq("id", 1).single()); },
    async updateSettings(s) { must(await sb.from("board_settings").update(s).eq("id", 1)); },
    async getTarget(type, id) {
      const table = type === "post" ? "board_posts" : "board_comments";
      return must(await sb.from(table).select("*").eq("id", id).maybeSingle());
    },
  };
  return api;
}
