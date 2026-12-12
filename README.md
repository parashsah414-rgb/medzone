# MEDZONE — CTEVT Online Teaching App

MEDZONE भनेको Nepal का CTEVT medical/health students (PCL Nursing, Pharmacy,
Health Assistant, Lab Technician) का लागि बनेको teaching app हो — recorded
classes (YouTube), live classes (Jitsi), notes/PDF, MCQ practice, timed online
exams, र eSewa/Khalti payment flow, Admin / Teacher / Student — तीन छुट्टाछुट्टै
login सहित।

यो app दुई तरिकाले चल्छ:

1. **Muse भित्र** — अहिले चलिरहेको ठाउँ (development र testing का लागि)।
2. **Standalone server** — Muse बाहिर, आफ्नै server मा। यही package ले app लाई
   GitHub मा राखेर Render मा deploy गर्न मिल्ने बनाउँछ।

> **इमानदार note:** तलका steps नसकिएसम्म app public हुँदैन — students ले खोल्न
> मिल्ने website link अझै छैन। Deploy सकिएपछि मात्र Render ले दिने link
> (जस्तै `https://medzone.onrender.com`) public हुन्छ। त्यो link app को
> Admin Panel → **Share & Hosting** tab मा Save गरेपछि मात्र students लाई
> पठाउनुहोस्।

---

## Standalone app कसरी बनेको छ

| भाग | के हो |
| --- | --- |
| `client/dist/` | पहिल्यै build भइसकेको web app (Render मा फेरि build हुँदैन — त्यसैले यो folder GitHub मा commit हुन्छ) |
| `server/dist/actions.js` | App का सबै server actions को prebuilt bundle — Muse मा चल्ने ठीक त्यही code |
| `standalone/server.ts` | Standalone Bun server: `client/dist` serve गर्छ, `POST /actions` handle गर्छ |
| `standalone/package.json` | Server का dependencies (drizzle-orm मात्र) |
| `drizzle/*.sql` | Database migrations — server start हुँदा आफैं run हुन्छन् |
| Database | SQLite file — `DATABASE_PATH` env नदिए `<project>/data/app.db` |
| Uploaded notes | Local files — `UPLOADS_DIR` env नदिए `<project>/data/uploads/`; app ले दिने signed link बाट मात्र खुल्छन् |
| `render.yaml` | Render Blueprint — Web Service को सबै settings यही file मा छ |
| `Dockerfile` | Render (Docker runtime) ले चलाउने image |

Server चल्न चाहिने कुरा: **Bun** मात्र (local मा आफैं चलाएर हेर्न), वा **Docker**
(Render ले यही प्रयोग गर्छ)।

---

## Step 0 — Local मा चलाएर हेर्ने (optional, computer मा)

```bash
cd standalone
bun install
cd ..
bun run start
```

Browser मा `http://localhost:3000` खोल्नुहोस् — app खुल्छ। पहिलो पटक चलाउँदा
`data/` folder मा नयाँ खाली database बन्छ; Register बाट पहिलो account
(Admin role रोजेर) बनाउनुहोस्।

> आफ्नो Muse वाला data (हालको admin account, MEDICINE course) सँग चलाएर
> हेर्न चाहनुहुन्छ भने यो project को `app.db` file लाई `data/app.db` मा copy
> गर्नुहोस् — server ले पुरानो database चिनेर data जस्ताको तस्तै राख्छ।

---

## Step 1 — GitHub account

तपाईंको GitHub account तयार छ: **parashsah414-rgb**
(https://github.com/parashsah414-rgb)। नयाँ account बनाउनु पर्दैन।

## Step 2 — GitHub मा नयाँ repository बनाउने

1. Browser मा https://github.com/new खोल्नुहोस् (login भएको हुनुपर्छ)।
2. **Repository name** मा `medzone` लेख्नुहोस्।
3. **Public** रोज्नुहोस् (Render को free plan ले Public repo सजिलै जोड्छ)।
4. "Add a README" / .gitignore जस्ता options **नरोज्नुहोस्** — खाली repo बनाउनुहोस्।
5. **Create repository** थिच्नुहोस्।

## Step 3 — Code GitHub मा push गर्ने (computer बाट)

Computer मा यो project folder खोल्नुहोस् र यी commands चलाउनुहोस्
(Git install भएको हुनुपर्छ — https://git-scm.com/downloads):

```bash
cd teaching-app-2
git init
git add .
git commit -m "MEDZONE standalone app — Render deploy ready"
git branch -M main
git remote add origin https://github.com/parashsah414-rgb/medzone.git
git push -u origin main
```

Push गर्दा GitHub ले login माग्छ — browser बाट sign in गर्नुहोस्
(Personal Access Token माग्यो भने GitHub → Settings → Developer settings →
Personal access tokens बाट बनाउनुहोस्)।

**के जान्छ, के जाँदैन:**

- ✅ जान्छ: सबै code, `client/dist`, `server/dist`, `render.yaml`, `Dockerfile`,
  यो README।
- ❌ जाँदैन: `app.db` र `data/` folder — `.gitignore` ले रोक्छ। यसभित्र
  accounts र password hashes हुन्छन्, public repo मा कहिल्यै राख्नु हुँदैन।
  त्यसैले **deploy भएको app खाली database बाट सुरु हुन्छ** — Step 5 मा
  Admin account फेरि बनाउनुपर्छ। (Muse भित्रको हालको data यथावत रहन्छ,
  त्यसमा केही हुँदैन।)

## Step 4 — Render मा deploy गर्ने

दुई मध्ये एउटा तरिका रोज्नुहोस्:

### तरिका A — Blueprint (सजिलो, सिफारिस)

1. https://dashboard.render.com खोल्नुहोस् र GitHub बाटै login/signup गर्नुहोस्।
2. **New +** → **Blueprint** थिच्नुहोस्।
3. `parashsah414-rgb/medzone` repository रोज्नुहोस् (पहिलो पटक Render ले
   GitHub permission माग्छ — Allow गर्नुहोस्)।
4. Render ले repo को `render.yaml` आफैं पढ्छ र **medzone** नामको Web Service
   देखाउँछ → **Apply** थिच्नुहोस्।
5. Build सकिन दिनुहोस् (केही मिनेट) — Status **Live** देखिनुपर्छ।

### तरिका B — Manual Web Service

1. Render dashboard मा **New +** → **Web Service**।
2. `medzone` repository जोड्नुहोस्।
3. **Language/Runtime: Docker** रोज्नुहोस् — Build Command र Start Command
   खाली छोड्नुहोस्, `Dockerfile` ले सबै गर्छ।
4. Instance type: **Free** → **Create Web Service**।

Deploy सकिएपछि Render ले link दिन्छ, जस्तै:
`https://medzone.onrender.com` — browser मा खोलेर app खुल्छ कि test गर्नुहोस्।
(यो उदाहरण मात्र हो — तपाईंको वास्तविक link Render dashboard मा देखिन्छ।)

## Step 5 — Deploy पछि पहिलो setup

1. आएको Render link खोल्नुहोस् → **Register** → आफ्नो नाम/email/password हालेर
   role मा **Admin** रोज्नुहोस्। यो नै deployed app को पहिलो admin हो —
   password नबिर्सनुहोस्।
2. Teacher हरूलाई Register गरेर Teacher role रोज्न भन्नुहोस् (चाहिए Admin
   Panel → Users बाट पछि role बदल्न मिल्छ)।
3. Courses, classes, notes — Muse को app मा भएका content deployed app मा
   आफैं आउँदैनन्; Teacher/Admin ले deployed app मा फेरि थप्नुपर्छ।

## Step 6 — Students लाई link पठाउने

1. Muse को app (वा deployed app) मा **Admin Panel → Share & Hosting** tab
   खोल्नुहोस्।
2. Hosting checklist का steps एक-एक tick गर्दै जानुहोस्।
3. Render ले दिएको link **Public website link** box मा paste गरेर **Save link**
   थिच्नुहोस्।
4. तलको तयार **invite message** copy गरेर Facebook / WhatsApp / Viber group मा
   पठाउनुहोस् — students ले त्यही link बाट register गर्छन्।

---

## Data कहाँ बस्छ, र Free plan को सीमा

- सबै data (accounts, courses, payments) server को disk मा रहेको **SQLite
  file** (`/app/data/app.db`) र uploaded files (`/app/data/uploads/`) मा बस्छ।
- **Render Free plan मा disk temporary हुन्छ:** service restart वा redeploy
  हुँदा data हराउन सक्छ, र app 15 minute नचलेपछि sleep हुन्छ (पहिलो student
  ले खोल्दा ~1 minute कुर्नुपर्छ)।
- **Data permanent राख्न:** Render मा paid plan लिनुहोस् — Web Service लाई
  **Starter** बनाउनुहोस् र **Disk** (1GB) `/app/data` मा attach गर्नुहोस्।
  `render.yaml` मा disk को तयार खण्ड comment मा राखिएको छ — plan बदलेर त्यो
  uncomment गरे पुग्छ। Environment variables (`DATABASE_PATH`,
  `UPLOADS_DIR`) पहिल्यै `/app/data` तिरै तोकिएका छन्।
- **Backup:** बेला-बेलामा server को `data/` folder (app.db + uploads)
  download गरेर आफूसँग राख्नुहोस् — त्यही नै पूरा backup हो।

## पछि app update हुँदा

Muse मा app मा नयाँ feature आएपछि:

```bash
git add .
git commit -m "Update MEDZONE"
git push
```

Render ले नयाँ push आफैं deploy गर्छ (auto-deploy on)। नयाँ migrations छन् भने
server start हुँदा आफैं apply हुन्छन्।

## Environment variables

| Variable | Default | काम |
| --- | --- | --- |
| `PORT` | `3000` (Render ले आफैं दिन्छ) | Server को port |
| `DATABASE_PATH` | `<project>/data/app.db` | SQLite database file को ठाउँ |
| `UPLOADS_DIR` | `<project>/data/uploads` | Uploaded note files को ठाउँ |
| `DATA_DIR` | `<project>/data` | माथिका दुवैको base folder |
| `FILE_SECRET` | `data/.file-secret` मा आफैं बन्छ | Note file links sign गर्ने secret |

## अरू कुरा

- **eSewa/Khalti payment अहिले demo mode मा छ:** student ले transaction
  reference पठाउँछ, Admin ले approve गर्छ। Real पैसा चलाउन institute को
  eSewa/Khalti merchant account का keys चाहिन्छ — त्यो Phase 2 को काम हो।
- **Live classes** Jitsi Meet मा चल्छन् र **recorded classes** YouTube मा —
  यिनलाई आफ्नो server चाहिँदैन, standalone app मा पनि उस्तै चल्छन्।
