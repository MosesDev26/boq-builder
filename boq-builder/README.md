# BOQ Builder — from zero to live app

This is your AI-assisted Bill of Quantities tool, packaged as a real project you can
push to GitHub and deploy for free. Follow these steps in order — none of them require
a paid plan.

---

## What you're setting up

- **Vercel** — hosts your website, gives you a live URL, free.
- **Supabase** — your database, login system, file storage, and a secure place to run
  AI calls without exposing your API key. Free tier.
- **GitHub** — where your code lives, connects to Vercel for automatic deployment.

---

## Part 1 — Accounts (10 minutes)

1. **GitHub** — go to github.com, sign up free if you don't have an account.
2. **Supabase** — go to supabase.com, sign up free (you can sign up with GitHub).
3. **Vercel** — go to vercel.com, sign up free (also sign up with GitHub — makes step 5 easier).
4. **Anthropic Console** — go to console.anthropic.com, create an account if you don't
   have one, and generate an API key (Settings → API Keys). Keep this somewhere safe —
   you will need it in Part 3 and never put it directly in your frontend code.

---

## Part 2 — Get the code onto your computer

1. Install **Node.js** if you don't have it: nodejs.org → download the LTS version → install.
2. Unzip the project folder you downloaded from this chat.
3. Open a terminal inside that folder and run:
   ```
   npm install
   ```
   This downloads all the libraries the project needs.

4. Test that it runs locally:
   ```
   npm run dev
   ```
   This will print a local URL (usually `http://localhost:5173`). Open it in your browser.
   It won't fully work yet (no Supabase connected) — that's expected, continue to Part 3.

---

## Part 3 — Set up Supabase (your backend)

1. In the Supabase dashboard, click **New project**. Name it `boq-builder`, set a database
   password (save it somewhere), choose a region close to Nigeria (e.g. EU West), and create it.
   Wait 1-2 minutes for it to finish setting up.

2. Go to **Settings → API** in your Supabase project. You'll see:
   - **Project URL**
   - **anon public key**

   Copy both.

3. In your project folder, copy `.env.example` to a new file called `.env`:
   ```
   cp .env.example .env
   ```
   Open `.env` and paste in your Project URL and anon key.

4. **Install the Supabase CLI** (needed to deploy the Edge Function that calls the AI):
   - Mac: `brew install supabase/tap/supabase`
   - Windows/Linux: see the install instructions at supabase.com/docs/guides/cli — usually
     `npm install -g supabase` works fine too.

5. **Log in and link your project:**
   ```
   supabase login
   supabase link --project-ref your-project-id
   ```
   (Your project-id is in your Supabase project URL, e.g. `abcdefgh` from
   `https://abcdefgh.supabase.co`.)

6. **Set your Anthropic API key as a secret** (this keeps it off the frontend, secure):
   ```
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-your-real-key-here
   ```

7. **Deploy the Edge Function** that handles AI parsing:
   ```
   supabase functions deploy parse-item
   ```
   This uploads the file at `supabase/functions/parse-item/index.ts`. Once deployed, your
   frontend can call it safely — the AI key never reaches the browser.

8. Run `npm run dev` again locally and try adding an item in the app. It should now
   actually call your deployed Edge Function and parse correctly.

---

## Part 4 — Add login + saved projects (optional but recommended)

This step lets each firm sign up, log in, and keep their projects saved between visits.

1. In Supabase, go to **Authentication → Providers** and make sure **Email** is enabled
   (it is by default).

2. Go to **Table Editor** and create a table called `projects` with these columns:
   - `id` (uuid, default: `gen_random_uuid()`, primary key)
   - `user_id` (uuid) — links the project to the logged-in user
   - `name` (text)
   - `items` (jsonb) — stores your BOQ line items
   - `custom_rates` (jsonb, nullable) — stores an uploaded rate sheet
   - `created_at` (timestamp, default: `now()`)

3. Go to **Authentication → Policies** for the `projects` table and add a policy so
   users can only see and edit their own rows (Supabase's policy editor has a template
   for exactly this — "Enable users to view their own data only").

4. This part involves wiring up `supabase.auth.signUp()`, `signInWithPassword()`, and
   reading/writing to the `projects` table from React. This is the part worth following
   a focused tutorial for — search "Supabase auth React" for a current walkthrough, since
   the exact code can shift between Supabase client versions. The groundwork (client setup,
   env vars) is already done for you in `src/supabaseClient.js`.

---

## Part 5 — Deploy to Vercel (go live)

1. Create a new GitHub repository (on github.com, click **New repository**, name it
   `boq-builder`, keep it private if you want).

2. Push your code to it:
   ```
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/boq-builder.git
   git push -u origin main
   ```

3. Go to vercel.com, click **Add New → Project**, and import your `boq-builder` GitHub repo.

4. Vercel will auto-detect it's a Vite app. Before deploying, add your environment variables:
   - In the Vercel project settings → **Environment Variables**, add:
     - `VITE_SUPABASE_URL` → your Supabase project URL
     - `VITE_SUPABASE_ANON_KEY` → your Supabase anon key

5. Click **Deploy**. In about a minute you'll get a live URL like
   `boq-builder.vercel.app` — this is your real, public app.

6. Every time you push new code to GitHub, Vercel automatically redeploys. No extra steps.

---

## What you have at the end of this

- A live, public web app with a real URL
- AI parsing that works without exposing your API key
- A free hosting + database setup that can handle real early users
- A foundation ready for login/saved-projects (Part 4) and billing later

## Sensible next steps after this is live

1. Share the live link with 3-5 real QS contacts and watch them use it (don't explain
   too much upfront — see what confuses them).
2. Finish Part 4 (auth + saved projects) once you've confirmed people want this.
3. Only add payment (e.g. Paystack, which is the standard for Nigerian SaaS billing)
   once you have people actively using it and asking to keep using it.
