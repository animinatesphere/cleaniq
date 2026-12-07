# Cleaniq lead finder (n8n)

Every weekday at 6:30am, n8n:

1. Searches **Companies House** for live companies in your areas and business types (letting agents, property managers, holiday lets, dentists, nurseries, gyms, accountants, solicitors in Manchester, Salford, Stockport and Trafford).
2. Skips companies already checked in the last 90 days.
3. Gets each company's current directors.
4. Asks the Cleaniq server to find the company's **website** and **email** (from the site's pages).
5. Adds the companies with an email to **Admin → Cold email → Contacts** and, if you choose one, queues them in a running campaign.

The Cleaniq server then sends them at a safe pace with warm-up, tracking, bounce protection and unsubscribe, as before.

## One-time setup

1. **Companies House key (free).** Go to developer.company-information.service.gov.uk and sign in. Create an application (Live), then **Create new key → REST**. Keep the key for step 3.
2. **Update the server** (from the usual deploy steps). On the VPS:
   `cd ~/cleaniq/server && node scripts/backup-db.js && cd ~/cleaniq && git pull origin main && pm2 restart cleaniq-api --update-env`
3. **Install n8n** (in Docker, which the script installs if needed). On the VPS, run `bash ~/cleaniq/n8n/setup-n8n.sh` and paste the Companies House key when it asks. The key isn't shown on screen and stays on the VPS.
4. **Open n8n.** On your Mac, in a new Terminal window, run `ssh -L 5678:127.0.0.1:5678 <you>@<your VPS>`. Then open http://localhost:5678. The first time, n8n asks you to create its login.
5. Open **Cleaniq lead finder**. Click **Try it now → Execute workflow** once to test it, then switch it **on** (Active / Publish, top right).

## Changing who it looks for

Open the **Settings** box in the workflow, change the lists at the top, and save:

- `AREAS`: towns that appear in the company address.
- `TYPES`: UK SIC codes, for example 68310 for letting agents.
- `MAX_COMPANIES_PER_DAY`: how many new companies it checks each morning. About 1 in 3 gives an email.
- `CAMPAIGN_ID`: paste a running campaign's id to start emailing new contacts automatically. Leave it empty to only add them to Contacts.

## Finding more emails (optional)

The server guesses each company's website from its name, which is free. For more hits, add a Brave Search key: on the VPS, add `BRAVE_SEARCH_KEY=...` to `~/cleaniq/server/.env`, then run `pm2 restart cleaniq-api --update-env`. Brave charges for searches; check their current price.

## The rules (UK)

These are company (Ltd/LLP/PLC) addresses, so business-to-business cold email is allowed under PECR, as long as every email:

- says who you are,
- is relevant to the business,
- has a working unsubscribe, which Cleaniq adds and honours automatically.

Don't email sole traders or personal addresses this way.
