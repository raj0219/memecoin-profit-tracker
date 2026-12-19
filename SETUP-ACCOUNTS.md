# Turning on accounts (Supabase) — one-time setup

1. **Create a project** at https://supabase.com → New project (free tier is fine). Wait ~2 minutes.
2. **Create the table:** Supabase → *SQL Editor* → *New query* → paste the whole of `supabase/schema.sql` → **Run**.
   This is what makes every user see only their own data.
3. **Email login:** *Authentication → Providers → Email* must be enabled (it is by default).
   - For instant sign-up, turn **off** "Confirm email". Leave it on if you want users to confirm by email.
4. **Copy two keys:** *Project Settings → API* →
   - **Project URL** → `VITE_SUPABASE_URL`
   - **anon public key** → `VITE_SUPABASE_ANON_KEY`
   (Never use the `service_role` key anywhere in this app.)
5. **Add them in Cloudflare:** Workers & Pages → your Worker → *Settings → Build → Variables and secrets*
   (the **Build** section, not the runtime one) → add both names above → Save.
6. **Allow your site URL:** Supabase → *Authentication → URL Configuration* → set **Site URL** to
   `https://tanstack-start-ts.rajkhichi106.workers.dev` (or your custom domain).
7. Commit and push, wait for the Cloudflare build, open the site → you should see the sign-in page.

For local development copy `.env.example` to `.env` and fill in the same two values.
