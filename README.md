# Bakery Manager

Bakery Manager is an offline-first recordkeeping app for bakeries that make bread and sell it at the bakery or through individual sellers. It follows the bread from ingredient purchases and production to handovers, sales, returns, and payments. It shows how many loaves are at each location, how much money has been collected, and how much customers still owe.

The app is designed for phones and works in a browser or as an installed web app. It uses whole Ugandan shillings (UGX) and Africa/Kampala dates and times.

[Open Bakery Manager](https://offline-bakery-manager.vercel.app/)

## Who uses it

| Role | What they can do |
| --- | --- |
| **Owner** | Create the bakery, invite managers and sellers, and do the same daily work as a manager. The owner alone can add ingredients, set the default bread price, manage user roles and phones, and resolve recorded differences. |
| **Manager** | Record ingredient purchases, batches, stock counts, adjustments, expenses, handovers, sales, and payments. Review bakery-wide records and reports, confirm bread returned by sellers, and correct recorded mistakes with a reason. |
| **Seller** | Confirm bread received, record sales and later payments, check and count bread at their location, record damaged bread, and return unsold loaves. The seller sees their own records and handovers relevant to their location. |

## Set up your bakery

1. **Create an account.** Open the app and choose **Create an account**. Confirm your email, sign in, and choose **Create a bakery**. You can also use **Continue with Google** when your deployment has Google sign-in enabled. To try the app with sample transactions, create a separate test bakery using an email you control.
2. **Add ingredients and set a bread price.** As the owner, open **Inventory → Add Ingredient** or **Account → Bakery settings and sellers**. Add each ingredient once, with the unit you use to measure it, such as kg or litres. A precision scale of `1000` allows quantities such as `1.5 kg`. A scale of `1` is for whole pieces. Set a default price per loaf in UGX. Staff can enter the actual price when recording a sale.
3. **Invite your team.** In **Bakery settings and sellers**, select the manager or seller role and enter the person's email. Share the one-use invitation code privately. It expires after seven days. The invitee signs in with the same email and chooses **Join with invitation**. Each seller gets a separate stock location.
4. **Prepare each phone.** Sign in online and sync on each phone to download the bakery settings and records. In your browser, use **Install app** or **Add to Home screen** if available. Open **Backup** and choose **Protect phone storage**.

## A typical bakery day

Open **Guide** from **Overview** or the seller's **Sales register** for a step-by-step walkthrough.

1. **Buy ingredients.** In **Inventory → Record Ingredient Purchase**, enter what you bought, the quantity in each ingredient's listed unit, and the total paid for that item. The purchase adds to ingredient stock and provides a cost basis for future batches. Ask the owner to add any ingredient missing from the list.
2. **Record a batch.** In **Production → Record Production**, enter the loaves made and the quantities of ingredients actually used. Add any direct baking costs, such as fuel or paid labor, once. Saving the batch adds bread to the bakery's stock and deducts the recorded ingredients. Production shows a batch cost and cost per loaf when enough pricing and ingredient data are available.
3. **Hand bread to a seller.** Choose **Give Bread to Seller**, select the seller, and enter the number of loaves sent. The bread stays in transit after it leaves the bakery. Sync the sending phone, then sync the seller's phone so the handover appears under **Received Bread**. The seller enters the quantity they actually counted. The app records any difference for review. Bread sold directly at the bakery can go straight to the sale step.
4. **Record the sale.** Enter the number of loaves, the price per loaf, the payment method, and what the customer paid. Choose retail or wholesale as appropriate. If some or all of the sale is unpaid, enter the customer's name. The app reduces bread stock, records the money received, and tracks the remaining balance. Use **Receive Payment** when the customer pays later.
5. **Count, return, and reconcile.** Count remaining bread and record damaged loaves. Sellers can record a return, and bakery staff confirm how much arrived back. Managers can count ingredients and classify differences after reviewing them. A count records what was observed, and an adjustment records the quantity change. Use **Correct a Record** for an accepted mistake so the original entry and the correction remain in the audit trail.
6. **Review the day and sync.** Owners and managers can review production, stock by location, sales by seller, purchases, expenses, and profit estimates. Sellers can check **My Records** and the **Money summary**. Sync every phone and review any records marked as needing attention before relying on the totals.

## How records, reports, and backup work

- **Saving offline.** On a phone already set up for the bakery, transactions save to that phone immediately. **Saved on this phone** means the local save succeeded. Records **waiting for backup** are queued for upload. Bring the phone online, sign in again if needed, and choose **Sync now**. A record is **Backed up** after the server accepts it.
- **Reading reports.** Sales revenue is based on loaves sold and their actual sale price. Money collected includes initial and later payments, and credit outstanding is the amount still owed. Purchases add ingredient inventory. The app estimates ingredient costs using weighted averages from recorded purchases and uses those costs in batch and profit estimates. Reports include records waiting for backup on the current phone, so totals can differ across phones until they all sync. [Business and costing rules](docs/accounting.md)
- **Handling a backup problem.** Open **Backup** to see the last successful sync and any failures. Review rejected entries in **Records** before entering replacements. Use **Download recovery file** if a phone has unsent records, and keep the file private. To restore on a replacement phone, open the same app address, sign in with the same account, and follow the recovery guide. [Backup and recovery](docs/backup-recovery.md)

## Develop or host your own copy

The app uses React, TypeScript, and Vite. IndexedDB stores transactions locally through Dexie. Supabase Auth and PostgreSQL handle sign-in, roles, and synchronization.

```sh
npm ci
cp .env.example .env
# Fill in the public Supabase URL and anonymous/publishable key.
npm run dev
```

Apply the SQL migrations to your own Supabase project and configure Auth before signing in. The deployment guide covers hosting, email, and the optional Google provider. Test on a staging project with real email delivery and multiple phones before using a new deployment for business records. [Deployment guide](docs/deployment.md)

```sh
npm test
npm run typecheck
npm run build
npm run test:e2e
```

The repository includes SQL tests using embedded PostgreSQL. Playwright tests the production build and verifies offline reload. It automatically uses `/usr/bin/brave-browser` if present. Otherwise install Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_BROWSER_PATH` to another Chromium-compatible browser.

## More documentation

- [Architecture](docs/architecture.md)
- [Database and synchronization](docs/database.md)
- [Security and offline limitations](docs/security.md)
- [Validation and release checks](docs/validation.md)
