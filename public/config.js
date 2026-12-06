// StarkGen board — site settings. Edit these, then redeploy.
export const CONFIG = {
  // Supabase > Project Settings > API
  SUPABASE_URL: "https://osokltdozdvgcidsjpjq.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_voMBAgntLaHj99TGkVyuwQ_lzblGhAS",

  // true = runs on fake sample data, no Supabase needed (for previewing the design)
  DEMO: false,

  SITE_NAME: "StarkGen",
  CONTACT_EMAIL: "hello@starkgen.app",   // shown in Terms and on the report form

  // Optional: Cloudflare Turnstile site key (also switch on CAPTCHA in Supabase Auth)
  TURNSTILE_SITE_KEY: "0x4AAAAAAFiVWzZrRJ1dN4Ho",

  // Show "Continue with Google" (needs the Google provider switched on in Supabase Auth)
  GOOGLE_LOGIN: true,

  // Reserve the ad spaces. Leave false until you actually run ads.
  SHOW_AD_SLOTS: false,

  MAX_UPLOAD_MB: 25,
};
