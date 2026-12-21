# Marathon app – setup (free, about 15 minutes, once)

The app runs on GitHub Pages (free hosting) and keeps your shared runs in Firebase (Google's free database).
The training data is locked with the answer to the question: it's encrypted on the phone before it's saved, so neither GitHub nor Firebase can read it.

## 1. Firebase (shared database)
1. Go to https://console.firebase.google.com and sign in with a Google account. Click **Add project**, name it e.g. `marathon-afonso-tiago`, turn Google Analytics off, create it. Stay on the free **Spark** plan.
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
3. **Build → Firestore Database → Create database →** location **eur3 (europe-west)** → **Start in production mode** → Create.
4. In Firestore open the **Rules** tab, replace everything with the contents of `firestore.rules`, and click **Publish**.
5. Click the gear icon → **Project settings → Your apps → Web (</>)**. Name it `Marathon`, don't tick Hosting, click **Register app**. Copy the values shown in `firebaseConfig` (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId) into `config.js`. These values aren't secret.

## 2. GitHub Pages (hosting)
1. Create a free account at https://github.com. Click **New repository**, name it `marathon`, set it to **Public** (free Pages needs a public repository; the data stays encrypted and in Firebase), create it.
2. Click **uploading an existing file** and drag in every file from this folder (including the edited `config.js`). Click **Commit changes**.
3. **Settings → Pages →** Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)** → **Save**. After a minute or two the app is at `https://YOUR-USERNAME.github.io/marathon/`.
4. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain** → `YOUR-USERNAME.github.io`.

## 3. Install on the phones
- **iPhone:** open the link in Safari → Share → **Add to Home Screen**.
- **Android:** open the link in Chrome → ⋮ → **Install app** (or Add to Home screen).
Send Tiago the link; he installs it the same way and answers the question.

## Notes
- The first time the app connects it puts the starting data (plan + your 21 Dec run) into Firebase.
- Without internet the app shows the last copy it loaded, and saving is turned off.
- To change the question or the answer later, ask Claude for a new `app.js` / `seed.js`.
