# Deploying All Cellular & Repair on Google Apps Script

This folder contains everything you need to run the entire app inside Google Apps Script backed by Google Sheets, Google Drive scheduled backups, and Gmail:

- `Code.gs` — Server-side Google Sheets CRUD, passcode verification (Script Properties), scheduled Drive JSON backups, restore, and Gmail receipts.
- `index.html` — Complete single-file web app UI (Tailwind CSS CDN, Outfit & JetBrains Mono fonts, Lucide icons, Chart.js, jsPDF + AutoTable).

## Step-by-Step Setup

1. Create a new **Google Sheet** (for example, `All Cellular & Repair — Database`).
2. Inside the sheet, click **Extensions → Apps Script**.
3. Replace the contents of `Code.gs` with the full contents of `apps-script/Code.gs`.
4. Click **+** next to **Files → HTML**, name it exactly `index` (creates `index.html`), and paste the full contents of `apps-script/index.html`.
5. Click **Save** (`Ctrl+S` / `Cmd+S`).
6. Run `setupAndRepairSheets` once from the top toolbar dropdown and authorize the requested Google Sheets, Drive, Gmail, and trigger permissions.
   - This automatically creates and formats the 7 tabs: `Transactions`, `Inventory`, `Work Hours`, `Part Usage`, `Categories`, `Settings`, and `Audit Log`.
7. Click **Deploy → New deployment**:
   - Select type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone** (recommended if staff use the terminal passcode) or **Only myself**
8. Open the generated Web App URL!

## Default Passcode Credentials

- **User ID**: `Cellular01`
- **Password**: `123458`

Change them anytime from the **Settings → Terminal Passcode Security** panel (or directly in Apps Script **Project Settings → Script Properties** under `APP_USER_ID` and `APP_PASSCODE`).

## Scheduled Google Drive Backups

1. Open the **Settings** tab in the deployed web app.
2. Check **Enable automatic time-driven Drive JSON backup**, choose **Every Hour**, **Daily (2 AM)**, or **Weekly (Sunday 2 AM)**, and enter a folder name.
3. Click **Save Schedule**. Apps Script automatically registers a time-driven trigger for `runScheduledBackup`.
4. Use **Backup Now** anytime for an immediate snapshot, or **Restore JSON** to restore from a saved file.

## Local Preview Note

If you open `apps-script/index.html` directly in a browser outside Google Apps Script, it automatically runs in local preview mode using `localStorage` so you can test the full UI immediately. Once pasted into Apps Script, it switches automatically to `google.script.run`.
