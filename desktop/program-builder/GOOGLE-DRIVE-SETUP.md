# Google Drive Two-Way Sync — Step-by-Step Google Cloud Console Setup

Program Builder Desktop can automatically back up and sync **all of your music programs** (past & present `01_…`/`02_…` files, `Program_Notes.docx`/`.pdf`, `Attendance_Sheet.pdf`, `Presenter_Cue_Sheet.pdf`, display cards, portraits, and saved presets) to a clean **`Program Builder/`** folder on your Google Drive.

Because Program Builder is 100% private and has no central company server, you create your own **free personal Google Cloud OAuth Desktop key** once (~3 minutes). The app requests ONLY the narrow **`drive.file`** permission—it can **never** see your Gmail, Photos, or any other files on Google Drive.

---

## Step 1 — Create Your Free Google Cloud Project
1. Go to **[https://console.cloud.google.com/](https://console.cloud.google.com/)** and sign in with your Google account.
2. Click the project selector at the top-left → click **New Project**.
3. Name it **`Program Builder Sync`** and click **Create**.
4. Wait ~10 seconds, then make sure **`Program Builder Sync`** is selected at the top-left.

## Step 2 — Enable the Google Drive API
1. Open the left menu → **APIs & Services → Library**.
2. Search for **`Google Drive API`**.
3. Click **Google Drive API**, then click **Enable**.

## Step 3 — Configure the OAuth Consent Screen
1. Open the left menu → **Google Auth Platform** (or **APIs & Services → OAuth consent screen**).
2. Click **Get Started** / **Create**:
   - **App name:** `Program Builder`
   - **User support email:** your Gmail address
   - **Audience:** choose **External**
   - **Contact email:** your Gmail address
3. Under **Data Access / Scopes**, click **Add or remove scopes**, search for `drive.file`, check **`https://www.googleapis.com/auth/drive.file`**, and click **Save**.
4. Under **Audience → Test users**, click **Add users** and add **your Gmail** and **your dad's Gmail** (any Gmail accounts that will sync).

> **Important tip about 7-day login expiry in Google Testing mode:**
> While an OAuth app stays in Google's **"Testing"** status, Google automatically expires sign-in tokens after **7 days** (asking you to click *Sign in with Google* again once a week).
> To make sign-in **permanent** without weekly re-login:
> - On the **Audience** page, click **Publish App** (you do **not** need to submit for Google verification for personal family use!).
> - The very first time you click **Sign in with Google** inside Program Builder, Google shows *"Google hasn't verified this app"* → click **Advanced → Go to Program Builder (unsafe)** → **Continue**. You only click that once, and your sign-in stays active permanently!

## Step 4 — Create a Desktop OAuth Client & Download the JSON
1. Open **Clients** (or **APIs & Services → Credentials**).
2. Click **+ Create Client** / **+ Create Credentials → OAuth client ID**.
3. Choose **Application type: Desktop app**.
4. Name it **`Program Builder PC`** and click **Create**.
5. Click **Download JSON** — this saves a file like `client_secret_123456....json`.

## Step 5 — Bake Into Official Installers (Recommended — Zero JSON Needed on Dad's PC!)
1. On GitHub, open **`ddastoor/superutils` → Settings → Secrets and variables → Actions**.
2. Add two **Repository secrets** from the `client_secret_....json` file you downloaded:
   - `PB_GDRIVE_CLIENT_ID` → the `client_id` value (`…apps.googleusercontent.com`)
   - `PB_GDRIVE_CLIENT_SECRET` → the `client_secret` value (`GOCSPX-…`)
3. Re-run **Actions → Build Program Builder Desktop (Windows & Linux) → Run workflow**.
4. From then on, the Windows `.exe` and Linux `.AppImage`/`.deb` installers have your OAuth app built in: anyone installing them simply opens **Settings → 6. Google Drive Two-Way Sync** and clicks **Sign in with Google** (no JSON file ever needed!).

*(Optional alternative for local/self-built copies without GitHub Secrets: open **Settings → 6. Google Drive Two-Way Sync** → **Import Google Credentials JSON…** and pick `client_secret_....json`.)*
