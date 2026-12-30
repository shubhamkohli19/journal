# My journal

A private journal: ruled notebook (light) and night desk (dark), a calendar, any number of pages per date,
draggable photos, search and export. Text and photos are encrypted in your browser before upload.

## Try it on your computer

You need Node.js 22 or newer (https://nodejs.org). In this folder:

    npm install
    echo "SETUP_CODE=choose-any-code" > .dev.vars
    npm run dev

Open the address it prints (usually http://localhost:8787). This local copy is separate from the live one.

On Windows PowerShell, create `.dev.vars` in a text editor instead of using `echo`.

## Put it online (Cloudflare)

1. Create an account at https://dash.cloudflare.com. Open **R2** there and switch it on (it asks for a card).
2. Sign in from this folder: `npx wrangler login`
3. Create the database: `npx wrangler d1 create journal`
   It prints a `database_id`. Paste it into `wrangler.jsonc` in place of the zeros.
4. Create the photo storage: `npx wrangler r2 bucket create journal-photos`
5. Create the tables: `npm run db:remote`
6. Publish: `npm run deploy` (note the `workers.dev` address it prints)
7. Set your setup code, a long one only you know: `npx wrangler secret put SETUP_CODE`
8. Open your address, enter the setup code, then pick your username and password.
   **Write down the recovery key.** Sign-up closes after this.

## Good to know

- Forgot the password: use "Forgot password" with the recovery key. This is also how you change it.
  Lose both and nobody can recover your writing.
- Not encrypted: your username, the dates that have pages, and photo file sizes.
- The journal locks after 15 minutes of no activity, and whenever you reload.
- "Export" saves a readable, unencrypted copy. Do it now and then as a backup, and keep it somewhere safe.
- Photos are resized to at most 2560 px. Uploads stop at 9 GB, inside R2's 10 GB free allowance.
- Eight wrong sign-in tries from one address pause sign-in from it for 15 minutes.
