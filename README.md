# GIA Connect

A complaint tracking app for the **Govindpura Industrial Association (GIA), Bhopal**.
Industry owners raise civic complaints (roads, water, dead animals, parking), the association President (Admin) sets severity, adds the right people and drives each complaint to closure. Every complaint has a private chat, and the chat is **permanently deleted** when the complaint is resolved.

Built with Expo (SDK 58), React Native 0.88, TypeScript (strict) and React Navigation 7. One codebase for Android and iOS.

---

## Download the Android app (APK)

1. Open the **Releases** page: https://github.com/Siddgupta1991/gia-connect/releases
2. Under the latest release (`GIA Connect <version> (build N)`), download `gia-connect-<version>.apk`.
3. Open it on an Android phone. If asked, allow "Install unknown apps" for your browser or file manager.

Every push to `main` builds a new APK with GitHub Actions and publishes it as a new release. You can also start a build by hand: **Actions > Android APK > Run workflow**.

The APK is a release build **signed with the default debug key**. That is fine for testing. It cannot be uploaded to the Play Store (see "Play Store release" below).

## Demo logins

> **These accounts exist on the shared online server. Change their passwords (Profile > Change password) or delete them before real use.**

Sign in with the email.

| Role | Email | Password |
|---|---|---|
| **Admin** | `admin@users.gia-connect.app` | `Admin@123` |
| **Member** | `member@users.gia-connect.app` | `Member@123` |
| Sub-admin | `moderator@users.gia-connect.app` | `Moderator@123` |
| Member | `member2@…`, `member3@…`, `member4@users.gia-connect.app` | `Member@123` |

These demo emails cannot receive mail, so "Forgot password" does not work for them; the admin can give a temporary password instead.

### Data is shared online (Stage 2)

From version 1.2.0 every phone talks to one Supabase backend. Complaints, chats, photos, videos and alerts are shared between phones and update live. New members create their own account in the app and wait for the admin's approval (Profile > **People and approvals**).

---

## What the app does

- **Members** raise complaints in two steps (category and sub category, then location and description). If an open complaint already exists for the same category at the same place, the app suggests joining it ("me too") instead of creating a duplicate.
- **Admin** sees every complaint, a dashboard, filters, hotspots, sets severity and status, adds people to a complaint, resolves with "Resolve now" and sends custom notifications to everyone, members, sub-admins, selected people, or everyone in one complaint, with a sent history and read counts.
- **Sub-admins** (called "moderator" in the code and database) see only complaints they were added to or raised, chat, and move them from Open to In progress to Fixed. The admin creates them directly in People and approvals (the add-person icon): name, company, mobile and email; the account works at once with a one-time temporary password that must be changed at first sign-in. Sub-admins need no membership number, plot or address. "Remove sub-admin" on their page makes them a member again.
- **Names show with the company**: people appear as "Name (Company)" in complaints, chats, alerts, the directory and the people lists.
- **Removing people from a complaint**: the admin can remove anyone added to a complaint (or who joined it), except the person who raised it. The chat records it and the person is told.
- **7 day promise**: every open complaint and the new-complaint form show a red line: "Any complaint generated will be resolved within 7 days".
- **Voice**: a mic button types what you say (Hindi or English, following the app language) into the complaint description and the chat box. People can also record voice notes (up to 3 minutes) wherever photos and videos can be added. Typing by voice uses the phone's speech service (Google on Android).
- **Monthly Excel report**: Dashboard > Monthly report (Excel). The admin picks a month and shares the .xlsx (WhatsApp, Gmail, Drive). It lists every complaint raised that month (India time) with who raised it, company, mobile, email, category, place, GPS link, description, severity, status, people working on it, resolved date, days open and whether it was resolved within 7 days, plus a summary sheet.
- **Admins and moderators can raise complaints too** with the + button (admin: Home and Issues; sub-admin: Issues). They are the complainant for those, so they confirm the fix themselves; other admins are alerted.
- **Visibility rule**: a complaint is visible only to the person who raised it, every admin, and people added to it (or who joined it). This is enforced in the data layer (`src/domain/visibility.ts`, `src/domain/engine.ts`), not only in the screens.
- **Lifecycle**: Open > In progress > Fixed > Resolved. The complainant confirms a fix or reopens it with a reason. Admin can resolve at any time after a confirmation dialog.
- **Chat deletion**: when a complaint is resolved, every message (text and system) is hard deleted. The complaint record stays for history and hotspots, and the thread shows "This conversation was deleted because the issue was resolved."
- **Photos, videos and voice notes**: when raising a complaint and in its chat, people can take a photo, record a video (up to 30 seconds) or pick from the gallery, up to 3 items each time. Tap a thumbnail to open it full screen. Files are copied into the app's own storage on the phone. When a complaint is resolved, the chat's photos and videos are deleted with the chat; photos added when raising the complaint stay with the record. "Reset demo data" deletes all of them.
- **GPS location (optional)**: on step 2 the member can tap **Use my current location** to pin the exact spot. The app asks for location permission only then, and only "while using the app" (never in the background). The complaint keeps the typed place name and the GPS point; people in the complaint and the admin see **Open in Maps**, which opens Google Maps at that spot. "Similar reports" shown to other members never reveal the GPS point.
- **Accounts and approval**: sign in with email and password. Sign up asks for name, a selfie taken with the front camera, mobile, email, company, designation (Owner, Manager, Staff), GIA membership number, plot number and full address, plus consent to the privacy policy. Mobile, email and membership number must be unique (membership numbers are compared ignoring case, spaces and dashes). New accounts wait until the admin approves them; the admin can also reject, suspend and reactivate. Changing company or membership number later needs the admin's approval again.
- **Passwords**: "Forgot password?" emails a 6 digit code; saving the new password signs out the account's other phones. The admin can give a temporary password (shown once, with a copy button); the person must choose their own at the next sign in.
- **Admin hand over**: the admin can make co-admins, hand over admin to a member (password confirmation) or step down when another admin exists. There is always at least one admin. Every account change (sign up, approval, suspension, role, temporary password, profile change, deletion) is kept in the person's **Account history**.
- **Member directory and calling**: a searchable directory of approved members. The phone icon opens the phone's normal dialer with the number (`tel:`); the app never places calls itself. Admins and sub-admins see everyone's contact details; members see mobile, email and address only of people they share a complaint with.
- **Delete account**: Profile > Delete my account (password needed). Contact details, photo and sign in are deleted; complaints stay under "Deleted member". Web page: [`docs/delete-account.md`](docs/delete-account.md). Privacy policy: in the app and [`docs/privacy.md`](docs/privacy.md).
- **Hindi**: Profile > Language switches every screen to Hindi and back. Texts live in `src/i18n/hi.ts`; a test fails if any text the app shows has no Hindi.
- **Photo sizes**: photos are resized to 1280 px wide (profile photos to 400 px) and saved as JPEG before upload.
- **Notifications** appear in the Alerts tab with an unread badge and, once Firebase is set up (see "Push notifications"), as phone push notifications. Tapping a push opens the complaint. Nobody is ever notified about their own action. No WhatsApp or SMS.

## Run it locally

Requirements: Node 22 and npm.

```bash
npm install
npx expo start          # then press "a" for an Android emulator or scan the QR code with a development build
npx expo start --web    # quick look in a browser
```

Expo Go can run the app because it only uses modules bundled with Expo Go.

### Checks

```bash
npm test                # unit tests (Vitest): business rules, attachments and the server actions
npx tsc --noEmit        # type check
npx expo lint           # lint
npx expo-doctor         # dependency and config health
npx expo export --platform android   # proves the Android bundle compiles
```

`npm run icons` regenerates the app icon and splash images from `scripts/generate-icons.mjs`.

## Build the APK yourself

### Route A: EAS Build (cloud, needs a free Expo account)

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

The `preview` profile in `eas.json` produces an installable APK. The `production` profile produces an AAB for the Play Store.

### Route B: local Gradle build

Needs the Android SDK and **Java 17** (newer Java versions are not supported by the Android Gradle plugin).

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

The `android` and `ios` folders are generated by Expo and are not committed. Change native settings in `app.json`, never by editing those folders.

### Route C: GitHub Actions (set up)

`.github/workflows/android-apk.yml` runs on every push to `main` and on manual trigger. It installs dependencies, runs type check, lint and tests, runs `expo prebuild`, builds `assembleRelease` with Java 17, uploads the APK as a workflow artifact and publishes a GitHub Release with the APK attached. It builds the ARM ABIs only (arm64-v8a and armeabi-v7a), which covers real phones.

## Play Store release (later)

1. Create an upload keystore once and keep it safe (never commit it):
   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore gia-upload.keystore -alias gia-upload -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Easiest path: let EAS manage signing. Run `npx eas-cli@latest build --platform android --profile production`, and EAS will create or use your keystore and output an AAB.
3. Or with GitHub Actions: store the keystore (base64) and passwords as repository secrets and add a signing config through a config plugin or `expo-build-properties`.
4. Bump `version` and `android.versionCode` in `app.json` for every store upload.

## iOS

The project is ready for iOS (`ios.bundleIdentifier` is `com.intalliatech24.giaconnect`). An iOS build needs an Apple Developer account (paid).

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production   # EAS asks for your Apple account and manages certificates
npx eas-cli@latest submit --platform ios                        # upload to App Store Connect / TestFlight
```

For a simulator build, add a profile with `"ios": { "simulator": true }` to `eas.json`.

---

## Project structure

```
src/
  App.tsx                 fonts, splash, providers
  navigation/             root stack and role based tab navigators
  screens/
    auth/                 Splash, Login, CreateAccount
    member/               MemberHome, NewComplaintStep1/2, SimilarReports, ConfirmFix
    shared/               ComplaintThread (+ sheets), Alerts, Profile
    admin/                Dashboard, AllComplaints, Hotspots, HotspotDetail, Compose, SentHistory, BroadcastDetail
    moderator/            ModeratorHome
  components/             Button, TextField, Chip, badges, ComplaintCard, CategoryTile, messages,
                          BottomSheet, ConfirmDialog, Toast, EmptyState, StatCard, Avatar, PeoplePicker
  data/
    repository.ts         the Repository interface every screen uses
    index.ts              picks SupabaseRepository (online) or LocalRepository (offline)
    localRepository.ts    offline implementation (AsyncStorage)
    supabase/             SupabaseRepository, row mappers, apiCore (server actions), serverStore
    seed.ts               demo users and sample complaints
  push/                   push registration (expo-notifications)
  domain/                 pure business rules, no React Native imports
    types.ts categories.ts visibility.ts lifecycle.ts hotspots.ts
    duplicates.ts notifications.ts validation.ts engine.ts
  state/                  AuthContext, DataContext (subscribes to the repository)
  theme/                  colours, typography, spacing
__tests__/                Vitest unit tests for the domain, repository and server actions
supabase/
  migrations/             database schema, Row Level Security, storage bucket and policies
  functions-src/api/      source of the "api" Edge Function
  functions/api/index.js  generated bundle that is deployed (npm run build:functions)
scripts/smoke-online.mjs  end to end checks against the live backend
```

## Stage 2: shared backend (Supabase)

Project `gia-connect` (ref `ejehwmzmhbckasuwlgvo`, region Mumbai `ap-south-1`, free plan). The app's URL and publishable key are in `src/data/supabase/config.ts`. The publishable key is meant to be public; all protection comes from the database rules below. **Never put the service role key or database password in the app or in git.**

**How it fits together**

- **Reads**: the app reads tables directly. Postgres Row Level Security applies the visibility rule: a complaint (and its messages) is readable only by its creator, people added or joined, and admins. Notifications are readable only by their recipient.
- **Writes**: clients cannot insert, update or delete any table. Every action (raise, join, add people, severity, status, chat, resolve, broadcasts, roles) goes to one Edge Function, `api`, which checks the signed in user and runs the **same rule engine** as the app (`src/domain`). So the server enforces exactly the rules the tests cover.
- **Sign in**: email and password in Supabase Auth (passwords are hashed by Supabase). Account status, role and the private contact details live in `profiles` and `profile_private`; the function refuses every action except profile, password and read receipts until the account is approved.
- **Media**: the function hands out short lived signed upload links (`uploads/<user id>/` for complaint media, `avatars/<user id>/` for profile photos) and signed view links valid for 6 hours, only for files the viewer may see. Files go to Cloudflare R2 when the four R2 secrets below are set, otherwise to the private Supabase Storage bucket `media`. Resolving deletes the chat's files.
- **Live updates**: Supabase Realtime on complaints, messages and notifications refreshes open screens.
- **Offline mode**: set `EXPO_PUBLIC_SUPABASE_URL=local` and `EXPO_PUBLIC_SUPABASE_KEY=local` to run the old on-phone version (handy for demos without internet). Profile > Reset demo data only exists in offline mode.

**Changing the backend**

```bash
# database: add a new file in supabase/migrations/ and apply it (Supabase dashboard SQL editor or `npx supabase db push`)
npm run build:functions                       # bundles supabase/functions-src into supabase/functions/api/index.js
npx supabase functions deploy api --no-verify-jwt --project-ref ejehwmzmhbckasuwlgvo
node scripts/smoke-online.mjs                 # end to end checks against the live server (uses the demo accounts)
```

The function checks the user's token itself, which is why it is deployed with `--no-verify-jwt`.

**Push notifications (one time setup, needed for Android pushes)**

The app registers for push and the server sends through the Expo push service, but Android delivery needs Firebase:

1. Create a Firebase project, add an Android app with package `com.intalliatech24.giaconnect`, download `google-services.json`.
2. Do **not** commit it. Add it as an EAS file environment variable (`npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json`) or, for GitHub Actions, as a base64 repository secret written to disk before `expo prebuild`; then set `android.googleServicesFile` in `app.json` (or `app.config.js` reading the env var).
3. In Firebase > Project settings > Service accounts, create a key and upload it in Expo: `npx eas-cli@latest credentials` > Android > FCM V1 service account key. Keep the key file out of git.
4. iOS pushes need an Apple Developer account; EAS sets up the APNs key during the iOS build.

Until then, everything else works and alerts still appear in the Alerts tab.

**Sign in emails (Zoho ZeptoMail), one time setup**

Supabase's built in mailer only sends a few emails an hour, so use ZeptoMail:

1. In ZeptoMail, verify the domain `intalliatech24.com` (add the SPF and DKIM records it shows) and create a Mail Agent. Under **SMTP**, copy the password (the "Send Mail token").
2. Supabase > Authentication > Emails > **SMTP Settings** > Enable custom SMTP:
   - Sender email `no-reply@intalliatech24.com`, sender name `GIA Connect`
   - Host `smtp.zeptomail.com`, port `587`, username `emailapikey`, password: the token from step 1
3. Supabase > Authentication > Emails > Templates > **Reset Password**: the app asks for the 6 digit code, so the template must contain `{{ .Token }}`. Suggested subject `Your GIA Connect code`, body:
   ```html
   <p>Your GIA Connect password reset code is <strong>{{ .Token }}</strong>.</p>
   <p>It works for one hour. If you did not ask for it, ignore this email.</p>
   ```
4. Supabase > Authentication > Sign In / Providers > Email: keep **Confirm email** off (the admin approves accounts instead). Authentication > Rate limits: raise "emails per hour" to suit (for example 30).

Never put the ZeptoMail token in the app or in git; it only goes into the Supabase dashboard.

**Photos and videos on Cloudflare R2 (optional, recommended)**

R2 has 10 GB free and no download fees. Create a bucket (for example `gia-connect-media`) and an R2 API token with **Object Read & Write** on that bucket only. Add a CORS rule allowing `PUT` and `GET` from any origin. Then set the function secrets (Supabase > Edge Functions > Secrets, or `npx supabase secrets set ...`):

| Secret | Value |
|---|---|
| `R2_ACCOUNT_ID` | Cloudflare account id |
| `R2_ACCESS_KEY_ID` | token access key id |
| `R2_SECRET_ACCESS_KEY` | token secret |
| `R2_BUCKET` | bucket name |

Without all four, media stays in Supabase Storage (1 GB free). Files already in Supabase Storage are not moved.

**Backups**

`.github/workflows/backup.yml` runs every Sunday 02:00 India time (or by hand: Actions > Weekly backup > Run workflow). It dumps the database with `pg_dump`, encrypts it with AES-256 (`gpg`), and keeps it as a workflow artifact for 90 days. Add two repository secrets: `SUPABASE_DB_URL` (Supabase > Connect > Session pooler URI, with the database password) and `BACKUP_PASSPHRASE` (a long random passphrase; store a copy safely, it is needed to restore). Photos and videos are not in the database backup.

Restore (to a new project, for example):

```bash
gpg --decrypt gia-connect-YYYY-MM-DD.dump.gpg > gia.dump
pg_restore --no-owner --no-privileges -d "<new database URL>" gia.dump
```

**Privacy policy and account deletion pages**

The Play Store needs public links. Turn on GitHub Pages for the repository (Settings > Pages > Deploy from branch `main`, folder `/docs`) and use `https://siddgupta1991.github.io/gia-connect/privacy` and `.../delete-account`. `docs/privacy.md` is generated from the in-app text (`UPDATE_DOCS=1 npx vitest run __tests__/docs.test.ts`).

**Known limits on the free plan**: the project pauses after a week without activity (open the Supabase dashboard to restore it); leaked password protection needs the Pro plan.

## Decisions made on your behalf

- **React Navigation** (native stack and bottom tabs) instead of Expo Router, for a simple role based tab setup.
- **Admin acting on a complaint joins its thread**, so the admin then gets that complaint's chat and status notifications. Other admins still see every complaint but are not notified about every message.
- **Anyone in a thread may add people** while the complaint is open (section 5 rule). Members see "Add people" in the menu.
- **Admin may also reopen** a Fixed complaint; the complainant must give a reason to reopen.
- **"Set severity" and "Change status"** open the same sheet (section S10). The status sheet only offers forward work moves; closing is done with "Resolve now" or "Confirm fix".
- **Members who join a complaint ("me too")** can see and chat in it, but only the original complainant confirms the fix.
- **Similar reports** hide complaints you raised or already joined. The match is same category plus same normalised location (lowercase, trimmed, single spaces).
- **Hotspots** count unresolved complaints only. Hotspot detail shows the full timeline at that place, including resolved ones.
- **Admin tab labels** are "Home" and "Issues" (instead of "Dashboard" and "Complaints") so five labels fit at 13 pt on a 360 pt wide phone. Screen titles still say Dashboard and All complaints.
- **Hint and timestamp text** uses `#78716C` instead of `#A8A29E`, because `#A8A29E` on white fails WCAG AA contrast. `#A8A29E` is still used for the "Not set" severity dot and borders.
- **APK** is built for ARM ABIs only, to keep it smaller and the build faster.
- **Media limits**: up to 3 photos or videos per complaint or message, videos up to 30 seconds, photos compressed to about 60 percent JPEG quality. Gallery videos longer than 30 seconds are refused with a message. Video thumbnails show a play mark and the length instead of a frame, to avoid another native module.
- **App icon** is a white "G" on indigo, generated by a script.

---

Made by IntalliaTech24 Innovate Pvt. Ltd.
