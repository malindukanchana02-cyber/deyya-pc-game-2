# DEYYA PC GAMES

A free-games, deals and news site that updates itself every 3 hours. No server, no monthly cost.

## What is in this folder

- `index.html` is the whole website (all pages work from this one file).
- `scripts/update.mjs` is the bot. It collects Epic free games, Steam and store deals (via CheapShark), game news headlines and the USD to LKR rate, then writes `data.json`.
- `.github/workflows/update.yml` runs the bot on GitHub every 3 hours.

## Launch in about 15 minutes (all free)

1. **GitHub.** Create a free account at github.com. Create a new public repository named `deyya-pc-games`. Upload everything in this folder (keep the `.github` folder and the `scripts` folder as they are).
2. **First bot run.** Open the repository, click **Actions**, choose **Update data**, press **Run workflow**. If GitHub asks, enable workflows. After a minute a `data.json` file appears in the repository. Open the run log if it fails; it says which source had a problem.
3. **Publish the site.** Create a free account at cloudflare.com, go to **Workers and Pages**, then **Create**, **Pages**, **Connect to Git**, pick the repository. Leave the build command empty and the output directory as `/` (or blank). Press **Deploy**. You get a free `your-name.pages.dev` address.
4. **Done.** Every 3 hours the bot updates `data.json`. Cloudflare sees the new commit and redeploys the site on its own.

## Edit your details

Open `index.html` and find the `SITE` block near the top of the script. Change the email, phone, city, opening hours and social links. Social buttons stay as `#` until you add a link.

## Custom domain

Buy a domain (for example a `.lk` from domains.lk, or a `.com`), then add it in Cloudflare Pages under **Custom domains**.

## Earning money with no capital

1. Apply to the affiliate programs of the stores you link to (check each program's current terms). Once approved, tell the bot which tracking parameters to add to the links in `scripts/update.mjs`.
2. After the site has steady visitors, apply for Google AdSense. It needs original content, a privacy policy page (already included as a sample) and a domain.
3. Selling keys directly needs capital (a supplier wallet), a payment gateway account and business verification. Add it later, once there is income.

## Good to know

- The bot only keeps a headline, a short summary and a link back to the original article. Do not copy full articles.
- Epic and CheapShark endpoints are public but unofficial. If a source changes, the run log shows which one, and the site keeps the previous data for that part.
- GitHub can pause scheduled workflows in a repository with no activity for a long time. If updates ever stop, press **Run workflow** once.
