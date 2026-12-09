# Hebrew campaign plan

Written 2026-11-11. Three parts:

- **Part A — build spec for the Hebrew landing page.** This is the part to hand to the builder. It is self-contained.
- **Part B — the task for Uriel.** A Hebrew message Binny forwards. Not for the builder.
- **Part C — Meta ads.** Setup and Hebrew ad copy. Not for the builder.

Product facts come from `facts.md`. Wording rules come from `ADVERTISING.md` ("Say this" / "Do not say"). If this file and `facts.md` disagree on a number, `facts.md` wins and the disagreement is reported back to Binny.

## Decisions already made

1. **Audience:** Hebrew-speaking Israelis who live in EU countries and hold euros there. Not a public campaign inside Israel.
2. **Narrative:** the page opens with the person, not the figures. Uriel grew up in Har Adar, served in Paratroopers Battalion 202, lives in Riba-roja with his family, builds the building and stays to operate it. The numbers come second and prove the story.
3. **Numbers are shown** (Binny, 2026-11-11): 4% minimum in the contract, 8% projected, €256,000 / €320,000, December 2027.
4. **The army service is cleared for public use** (Binny, 2026-11-11, recorded in `facts.md`).
5. **The 15-year term is not in the hero.** `ADVERTISING.md` keeps it out of the opening, so it sits in the figures section.
6. **The page is unlisted:** `noindex`, not in the sitemap, not linked from the other pages. People reach it from ads and from links Binny and Uriel send.
7. **No hesitation popup and no deal-sheet link on this page.** The page is short and the story section answers "who is the developer". Fewer things to translate and test.

---

# Part A — build spec: `site/index-he.html`

## A0. Ground rules for the builder

- Build exactly what is written here. Every Hebrew string is given below; do not write new copy, do not "improve" the Hebrew, and do not translate from the Dutch page on your own. If a string is missing, stop and list what is missing.
- Do not add a number, claim, or fact that is not in this file or in `facts.md`.
- Never use these words anywhere on the page: מובטח, מובטחת, בטוח, ללא סיכון. Never write 7% or 10%. The 8% always carries the word צפוי / צפויה.
- Do not change the copy or layout of any other page. The only shared files you edit are `site/assets/desk.js` and `functions/api/leads.js`, and only as written in A4 and A5. `site/assets/desk.css` is not edited.
- Do not paste any tracking ID into HTML. IDs come from `site/assets/ef-config.js`, which is loaded as on the other pages.
- Do not deploy, do not push, and do not run anything with `--remote`. Stop after A8 and report.
- Work on a new branch `campaign/hebrew-landing`. Leave the files that are already modified or untracked in the working tree as they are (`facts.md`, `tools/google-ads/experiment-expanded-nl.json`, the voice-note files); do not add them to your commits.
- Follow clean-code habits already used in the repo: small named functions, comments that say why, no dead code.

## A1. Files

| File | Action |
| --- | --- |
| `site/index-he.html` | New. Start from a copy of `site/index-nl.html`. |
| `site/assets/desk-he.css` | New. Hebrew fonts and right-to-left corrections (A3). |
| `site/assets/fonts/heebo-variable-hebrew.woff2` | New. Downloaded (A2). |
| `site/assets/fonts/frank-ruhl-libre-variable-hebrew.woff2` | New. Downloaded (A2). |
| `schema/0003_site_leads_country.sql` | New. One nullable column (A4). |
| `functions/api/leads.js` | Edit. Accept and store `country` (A4). |
| `site/assets/desk.js` | Edit. Hebrew strings, `country` in the lead (A5). |
| `ANALYTICS.md`, `README.md` | Edit. One line each (A7). |

## A2. Fonts

The existing faces have no Hebrew glyphs. Add two self-hosted Hebrew faces (both SIL Open Font License). These URLs were checked on 2026-11-11 and return `font/woff2`:

```sh
curl -fsSL -o site/assets/fonts/heebo-variable-hebrew.woff2 \
  "https://cdn.jsdelivr.net/fontsource/fonts/heebo:vf@latest/hebrew-wght-normal.woff2"
curl -fsSL -o site/assets/fonts/frank-ruhl-libre-variable-hebrew.woff2 \
  "https://cdn.jsdelivr.net/fontsource/fonts/frank-ruhl-libre:vf@latest/hebrew-wght-normal.woff2"
```

Expected sizes: about 12 KB and 19 KB. Latin letters and digits keep coming from Archivo and Libre Caslon Text.

## A3. `site/assets/desk-he.css` (complete file)

Loaded after `desk.css` on the Hebrew page only.

```css
/* El Fortín Riba-roja — Hebrew page only.
   Loaded after desk.css: Hebrew faces, and the few places where the shared
   sheet assumes left-to-right Latin text. */

/* Self-hosted Hebrew subsets (SIL Open Font License). Heebo: Oded Ezer;
   Frank Ruhl Libre: Yanek Iontef. Latin and digits stay with the desk faces. */
@font-face {
  font-family: "Heebo";
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url("fonts/heebo-variable-hebrew.woff2") format("woff2");
  unicode-range: U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F;
}
@font-face {
  font-family: "Frank Ruhl Libre";
  font-style: normal;
  font-weight: 300 900;
  font-display: swap;
  src: url("fonts/frank-ruhl-libre-variable-hebrew.woff2") format("woff2");
  unicode-range: U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F;
}

:root {
  --plates: "Archivo", "Heebo", "Helvetica Neue", Arial, sans-serif;
  --book: "Libre Caslon Text", "Frank Ruhl Libre", Georgia, "Times New Roman", serif;
}

/* Hebrew has no capitals, so the wide tracking that suits Latin capitals only
   pulls the letters apart. Headings also need more room between lines. */
h1,
h2,
h3,
.window h1 {
  letter-spacing: 0;
  line-height: 1.15;
}
.plate,
.plate--window,
.masthead__name,
.masthead__talk,
.suite__all,
.form__slips .field label,
.field--wide label,
.field--choice legend {
  letter-spacing: 0.02em;
}

/* ---------- right-to-left corrections ---------- */

.skip {
  left: auto;
  right: 16px;
}

/* The figure sits in the left column here, so it bleeds off the left edge. */
@media (min-width: 900px) {
  .chapter__figure--bleed {
    margin-right: 0;
    margin-left: calc(-1 * var(--gutter));
  }
  .chapter__figure--bleed figcaption {
    padding-right: 0;
    padding-left: var(--gutter);
  }
}

/* Addresses and numbers are typed left to right, but stay on the page's side. */
.form__slips input[type="email"],
.form__slips input[type="tel"] {
  direction: ltr;
  text-align: right;
}

/* ---------- the picture window carries a sentence under the title ---------- */

.window h1 {
  font-size: clamp(2.25rem, 8vw, 3.25rem);
}
@media (min-width: 900px) {
  .window h1 {
    font-size: clamp(3.5rem, 5.6vw, 5.25rem);
  }
}
.window__lede {
  max-width: 34ch;
  margin: 0;
  font-family: var(--plates);
  font-size: clamp(1.0625rem, 2.4vw, 1.375rem);
  font-weight: 500;
  line-height: 1.5;
  color: #fbf6ea;
  text-shadow: 0 1px 18px rgba(20, 12, 6, 0.75);
}
/* A running sentence needs a darker middle than a two-line title did. */
.window::after {
  background: linear-gradient(
    180deg,
    rgba(28, 19, 14, 0.5) 0%,
    rgba(28, 19, 14, 0.36) 38%,
    rgba(28, 19, 14, 0.4) 70%,
    rgba(28, 19, 14, 0.74) 100%
  );
}

/* ---------- Uriel's story ---------- */

.chapter__figure--portrait img {
  max-height: 640px;
  object-fit: cover;
  object-position: 50% 22%;
}
.chapter__quote {
  margin: 28px 0 0;
  padding-inline-start: 18px;
  border-inline-start: 2px solid var(--brass-dark);
  max-width: var(--measure);
}
.chapter__quote p {
  font-size: 1.375rem;
  line-height: 1.45;
}
.chapter__quote footer {
  margin-top: 8px;
  font-family: var(--plates);
  font-size: 0.875rem;
  color: var(--ink-soft);
}
```

## A4. Backend: a `country` field on the lead

The Hebrew form asks for the country of residence. It is optional. The other pages do not send it, so every step must keep working when it is absent.

**`schema/0003_site_leads_country.sql`** (complete file):

```sql
-- Country of residence, asked on the Hebrew page (site/index-he.html). It tells
-- Uriel which tax situation to expect and shows where the ads reached.
-- Nullable: the other pages do not ask.
--
-- Apply to --remote BEFORE deploying the functions/api/leads.js that writes it:
-- an insert that names a missing column fails, and that lead is lost.
--   wrangler d1 execute el-fortin-analytics --local  --command "ALTER TABLE site_leads ADD COLUMN country TEXT;"
--   wrangler d1 execute el-fortin-analytics --remote --command "ALTER TABLE site_leads ADD COLUMN country TEXT;"

ALTER TABLE site_leads ADD COLUMN country TEXT;
```

**`functions/api/leads.js`** — four small edits:

1. In `LIMITS`, add `country: 60,` after `phone: 40,`.
2. In `buildLead`, in the `lead` object, add after `phone,`:
   ```js
   country: line(payload.country, LIMITS.country) || null,
   ```
3. In `INSERT_COLUMNS`, add `"country",` after `"phone",`.
4. In `summarise`, add `["Country:", lead.country],` after the `["Phone:", lead.phone],` row. In `notify`, add `country: lead.country || "",` after `phone: lead.phone,` in the `URLSearchParams` object.

## A5. `site/assets/desk.js`

1. **Language lookup.** The `COPY` object is currently indexed inline with a nested ternary that only knows `es`, `nl`, `en`. Replace that shape:
   - Rename `var COPY = {` to `var COPY_BY_LANGUAGE = {` and end the object with `};` instead of `}[ ... ];`.
   - Directly below it add:
     ```js
     /* A page locale such as "nl-NL" maps to the copy for "nl". English is the fallback. */
     var LANGUAGE =
       Object.keys(COPY_BY_LANGUAGE).filter(function (code) {
         return LOCALE.indexOf(code) === 0;
       })[0] || "en";
     var COPY = COPY_BY_LANGUAGE[LANGUAGE];
     ```
2. **Hebrew entry.** Add to `COPY_BY_LANGUAGE`, after `es`:
   ```js
   he: {
     submit: "שליחה לאוריאל",
     sendingButton: "שולח…",
     sendingStatus: "ההודעה שלכם בדרך לאוריאל…",
     captureFailed: "ההודעה לא נשמרה. ",
     captureFailedWhatsapp: "כתבו לאוריאל בוואטסאפ",
     captureFailedRetry: ", או נסו שוב.",
     receivedFallback: "ההודעה התקבלה. אוריאל יחזור אליכם.",
     externalLink: "קישור חיצוני",
     externalSite: "אתר חיצוני",
     openFullPage: "פתיחת הדף המלא",
     openedBeside: "נפתח בחלון אחר. הדף הזה נשאר כאן.",
     windowBlocked: "הדפדפן חסם את החלון. השתמשו בכפתור שלמטה; הדף הזה יישאר במקומו.",
   },
   ```
   No `fearAnswers` / `fearPrefill` for Hebrew: this page has no hesitation dialog, and the code already falls back to `{}`.
3. **Country in the lead.**
   - Inside `initForm`, next to `function field(name)`, add:
     ```js
     /* Fields only some pages ask for. */
     function optionalValue(name) {
       var input = field(name);
       return input ? input.value.trim() : "";
     }
     ```
   - In the submit handler's `data` object add `country: optionalValue("country"),` after `phone`.
   - In `leadBody` add `country: data.country,` after `phone: data.phone,`.
   - In `composeMessage` add, after the `lines` array is declared: `if (data.country) lines.push("Country of residence: " + data.country);`

The note that reaches Uriel stays in English, as on the other pages.

## A6. The page

Start from a copy of `site/index-nl.html`, then apply everything below.

### Bidi rules (apply to every string)

- `<html lang="he" dir="rtl">`.
- Percentages and euro amounts without a sign in front need no wrapper: `4%`, `25%`, `€256,000`.
- Anything that starts with `+`, and the phone number, goes inside an inline `<span dir="ltr">`: `<span dir="ltr">+44%</span>`, `<span dir="ltr">+34 626 459 818</span>`. Put the `dir` on an inner `<span>`, never on the `<b>` or `<p>` itself (a block with `dir="ltr"` would jump to the left side).
- The street address and the company line go inside `<span dir="ltr">` too.
- A Hebrew prefix joined to a number uses the maqaf `־` exactly as written below (`מ־256,000`, `ל־40%`).

### Head

- Remove: the whole `application/ld+json` block, the three `hreflang` links, the `og:locale:alternate` tag, the `author` link and meta.
- `robots`: `<meta name="robots" content="noindex, nofollow" />`
- `canonical` and `og:url`: `https://invest.elfortincapital.com/index-he`
- `og:locale`: `he_IL`
- Stylesheets, in this order: `assets/desk.css?v=price-includes`, then `assets/desk-he.css?v=he1`.
- Add a font preload: `<link rel="preload" as="font" type="font/woff2" href="assets/fonts/heebo-variable-hebrew.woff2" crossorigin />`. Keep the two existing font preloads and the hero image preload.
- `<title>`: `אל פורטין ריבה־רוחה | דירה על שמכם ליד ולנסיה`
- `description` (same text for `og:description` and `twitter:description`):
  `אוריאל גדל בהר אדר וגר היום בריבה־רוחה שליד ולנסיה. הוא בונה שם בניין של עשר דירות ומנהל אותו. הדירה נרשמת על שמכם. 4% מינימום בחוזה, 8% צפוי. החל מ־256,000 אירו.`
- `og:title` and `twitter:title`: `גדל בהר אדר. בונה עשר דירות ליד ולנסיה.`
- `og:image:alt`: `ריבה־רוחה דה טוריה בזריחה, במבט מהאוויר.`

### Body: what is removed

- The `<div class="visually-hidden" aria-hidden="true">` crawler paragraph.
- The `<p class="afm-notice">` strip (Dutch regulator only).
- The `<a class="window__sheet">` link.
- The whole `<dialog ... id="hesitation">`, and the attributes `data-hesitation-email` / `data-hesitation-whatsapp` on the contact links.
- The `<section class="status" id="progress">` block (rebuilt below as a chapter).

### Body: section order inside `<main>`

1. `#top` hero
2. `#figures`
3. `#story` (new)
4. `#progress` (rebuilt)
5. `#project`
6. `#apartments`
7. `#menu`
8. `#guestbook`

### Skip link and masthead

- Skip link text: `דילוג למספרים`
- `.masthead__name span`: `ריבה־רוחה · ולנסיה`
- `.masthead__talk`: `דברו עם אוריאל`

### 1. Hero `#top`

```html
<section class="window" id="top" data-section-id="top" aria-labelledby="promise">
  <img
    class="window__photo"
    src="assets/hero-riba-roja-drone.webp"
    width="2400"
    height="1339"
    alt="ריבה־רוחה דה טוריה בזריחה, במבט מהאוויר: העיר העתיקה על הגבעה שמעל פיתול נהר הטוריה, ומאחוריה פרדסים ויערות אורן."
    fetchpriority="high"
  />
  <div class="window__copy">
    <h1 id="promise">גדל בהר אדר. <br />בונה עשר דירות ליד ולנסיה.</h1>
    <p class="window__lede">
      אוריאל גר היום בריבה־רוחה עם המשפחה. הוא בונה את הבניין, והוא גם ינהל אותו.
      הדירה נרשמת על שמכם. החל מ־256,000 אירו.
    </p>
    <a class="plate plate--lg plate--window" href="#figures" data-cta="view_investment">
      לראות את המספרים
      <!-- keep the same <svg class="plate__mark"> as the Dutch page -->
    </a>
  </div>
  <p class="visually-hidden">ריבה־רוחה דה טוריה, ולנסיה</p>
</section>
```

### 2. Figures `#figures`

```html
<section class="figures" id="figures" data-section-id="figures" aria-labelledby="figures-title">
  <div class="figures__text">
    <h2 id="figures-title">המספרים.</h2>
    <p>
      אתם קונים דירה אחת מסוימת, והיא נרשמת על שמכם. אוריאל משכיר ומנהל את עשר הדירות
      כבניין אחד, ודמי השכירות של כולן מאוחדים.
    </p>
  </div>
  <ul class="figures__row">
    <li>
      <b>4%</b>
      <span>תשואה שנתית מינימלית. כתובה בחוזה.</span>
    </li>
    <li>
      <b>8%</b>
      <span>תשואה שנתית צפויה.</span>
    </li>
    <li>
      <b>15</b>
      <span>שנות ניהול בחוזה. המינימום חל לכל התקופה.</span>
    </li>
    <li>
      <b>2027</b>
      <span>בדצמבר מתחילה ההפעלה, ואיתה התשלומים.</span>
    </li>
  </ul>
</section>
```

### 3. Story `#story` (new)

```html
<section class="chapter chapter--ledger" id="story" data-section-id="story" aria-labelledby="story-title">
  <div class="chapter__text">
    <h2 id="story-title">מי בונה, ומי מנהל.</h2>
    <p>
      אוריאל גדל בהר אדר שליד ירושלים מגיל שנה, ושירת כלוחם בצנחנים, בגדוד 202.
      אחרי הצבא עבר לארגנטינה.
    </p>
    <p>
      הוא מהנדס מכונות. כ־15 שנה עבד במכירות של תוכנות הנדסה, ובשנים האחרונות
      בתפקיד גלובלי ב־SAP.
    </p>
    <p>
      אחרי הקורונה עבר עם אשתו ושני ילדיו לספרד, והם גרים בריבה־רוחה. הפרויקט הראשון
      שלו, שיפוץ של בית בן כמאה שנה בפוסול שליד ולנסיה, נמסר באוגוסט 2025.
    </p>
    <blockquote class="chapter__quote">
      <p>״באוגוסט 2025 החלטתי שאני הולך על כל הקופה.״</p>
      <footer>אוריאל, על הקמת אל פורטין</footer>
    </blockquote>
    <p>
      הוא עזב את SAP, ומאז הוא עוסק רק בבנייה למגורים. הבניין בריבה־רוחה הוא הפרויקט
      השני שלו, והוא נשאר המנהל שלו גם אחרי שהדירות נמכרות.
    </p>
    <p class="chapter__fact">אוריאל עונה בעצמו, בעברית, בטלפון ובוואטסאפ.</p>
  </div>
  <figure class="chapter__figure chapter__figure--bleed chapter__figure--portrait">
    <img
      src="assets/uriel-onsite.jpg"
      width="1199"
      height="1600"
      alt="אוריאל באתר הבנייה, בקסדה לבנה, נשען על משטח של אבני ריצוף ומחייך למצלמה."
      loading="lazy"
    />
    <figcaption class="visually-hidden">אוריאל באתר הבנייה בריבה־רוחה</figcaption>
  </figure>
</section>
```

### 4. Progress `#progress` (rebuilt as a dark chapter)

```html
<section class="chapter" id="progress" data-section-id="progress" aria-labelledby="progress-title">
  <div class="chapter__text">
    <h2 id="progress-title">הבניין היום.</h2>
    <p>25% מהבנייה הושלמו. היתר הבנייה ניתן באוקטובר 2025, וההפעלה מתחילה בדצמבר 2027.</p>
    <p>אפשר לתאם ביקור באתר, או שיחת וידאו שבה אוריאל מראה לכם את המקום.</p>
  </div>
  <figure class="chapter__figure">
    <img
      src="assets/brand/on-going-construction/005.jpg"
      width="965"
      height="724"
      alt="חזית הבניין ברחוב מאחורי רשת פיגומים צהובה, ושלט של חברת הבנייה NODHOUSES על גדר האתר."
      loading="lazy"
    />
    <figcaption class="visually-hidden">חזית הבניין בזמן הבנייה</figcaption>
  </figure>
</section>
```

### 5. Place `#project` (structure unchanged from the Dutch page)

- `h2#project-title`: `בלב העיר העתיקה.`
- `.place-gain`: `<b><span dir="ltr">+44%</span></b>` and `<span>מחירי הדיור בריבה־רוחה מאז 2022. מקור: Engel &amp; Völkers.</span>`
- Paragraph, with the map button in the middle exactly as in the Dutch markup:
  - before the button: `לריבה־רוחה דה טוריה יש`
  - button text: `מרכז היסטורי`
  - after the button: `ומיקום נוח: קו 9 של המטרו מגיע ישר למרכז ולנסיה, ושדה התעופה נמצא במרחק 12 דקות.`
- Add a second paragraph after it: `אזורי התעשייה והלוגיסטיקה שסביב העיירה מביאים ביקוש קבוע לשכירות.`
- `.chapter__fact`: `<span dir="ltr">Camino Valencia 31, 46190 Riba-roja de Túria</span>`
- Cutaway image `alt`: `חתך של הבניין: בריכה ומרפסת על הגג, עשר דירות סביב גרם מדרגות מרכזי, חלל משותף וחניות במפלס הרחוב.`
- `figcaption`: `הבניין בחתך`

### 6. Apartments `#apartments` (structure unchanged)

- `h2#suite-title`: `עשר דירות, בריכה על הגג וחלל משותף.`
- Intro paragraph: `כל דירה נמסרת מרוהטת ומאובזרת, מוכנה להשכרה ביום שההפעלה מתחילה.`
- `ul.suite__photos` `aria-label`: `הדמיות של הדירות ושל השטחים המשותפים`
- Button `.suite__all`: `כל התמונות`
- Image `alt` texts, in the existing order:
  1. `rooftop-pool.jpg`: `הגג: בריכת אבן מוגבהת, שתי שמשיות, ספות ומיטות שיזוף, בוגנוויליה לאורך הקירות והרים ברקע.`
  2. `courtyard.jpg`: `החלל המשותף: גרם מדרגות פתוח מפלדה, ריצוף טרקוטה, ארבע כורסאות סביב שולחן נמוך וקיר ירוק.`
  3. `render-bedroom.jpg`: `חדר השינה: מצעי פשתן בגוני טרקוטה וזית, קיר ארונות מעץ אלון וחלון גבוה עם וילונות פשתן.`
  4. `render-kitchen-dining.jpg`: `הסלון: מטבח בנוי, שולחן לארבעה מתחת למנורה תלויה וספה מול הטלוויזיה.`
  5. `bedroom-ensuite.jpg`: `מבט מהמיטה: מקלחון עם קיר זכוכית, מראה עגולה מעל ארון אמבטיה תלוי מעץ אלון ואגרטל גבוה ליד החלון.`

### 7. Prices `#menu` (structure unchanged, one line added)

- `h2#menu-title`: `שני סוגי דירות, שני מחירים.`
- Add directly under the `h2`: `<p class="ratecard__lead">תשע מתוך עשר הדירות עדיין זמינות.</p>`
- `h3#room-a`: `חדר שינה אחד` · price `<b>€256,000</b>` · image `alt`: `הדמיה: מטבח ופינת אוכל עם חזיתות מעץ אלון.`
- `h3#room-b`: `שני חדרי שינה` · price `<b>€320,000</b>` · image `alt`: `הדמיה: סלון עם גלריה וחלונות גבוהים.`
- `.room__includes` (both rooms): `המחיר כולל מסים, ריהוט ומכשירי חשמל`
- `.stages h3`: `התשלום בארבעה שלבים, 25% בכל שלב.`
- The four `li` in `.instalments` (the `<b>25%</b>` stays):
  1. `בהזמנה`
  2. `כשהבנייה מגיעה ל־40%`
  3. `כשהבנייה מגיעה ל־80%`
  4. `אצל הנוטריון, עם תחילת ההפעלה`

### 8. Contact `#guestbook`

- Avatar `alt`: `אוריאל באתר הבנייה`
- `h2#guestbook-title`: `כתבו לאוריאל.`
- `.guestbook__sub`: `הוא עונה בעצמו, בעברית.`
- `.guestbook__direct`, three links in this order (WhatsApp first), each keeping its `data-cta` and `data-cta-channel` attributes from the Dutch page:
  1. WhatsApp: `href="https://wa.me/34626459818?text=…"` where the text is the URL-encoded form of `שלום אוריאל, ראיתי את הדף של אל פורטין ואשמח לשמוע עוד.` Link text: `וואטסאפ <span dir="ltr">+34 626 459 818</span>`
  2. Calendar (same `href` as the Dutch page). Link text: `קביעת שיחה`
  3. Email (same `href`). Link text: the address itself.
- Form:
  - Honeypot label: `חברה`
  - Name: label `שם`, error `נא למלא שם.`
  - Email: label `אימייל`, error `כתובת האימייל נראית לא תקינה.`
  - Phone: label `טלפון`, error `נא להשאיר מספר שאוריאל יכול להתקשר אליו.` **Remove the class `field--phone`** from its wrapper so it shares a row with the new field.
  - New field, directly after the phone field, inside `.form__slips`:
    ```html
    <div class="field">
      <label for="f-country">מדינת מגורים</label>
      <input id="f-country" name="country" type="text" autocomplete="country-name" maxlength="60" />
    </div>
    ```
  - Fieldset legend: `באיזו דירה אתם מתעניינים?` Options (the `value` attributes stay in English exactly as they are): `חדר שינה אחד`, `שני חדרי שינה`, `שתיהן`
  - Textarea label: `השאלות שלכם`
  - Submit button: `שליחה לאוריאל`

### Footer `.colophon`

- Line 1: `<p><span dir="ltr">El Fortín Construcciones y Patrimonio S.L. · CIF B22792923 · Camino Valencia 31, 46190 Riba-roja de Túria, Valencia</span></p>`
- Line 2: `ה־4% הם מינימום שכתוב בחוזה; ה־8% הם תשואה שנתית צפויה. שניהם נטו, אחרי דמי הניהול שלנו: 8% משכר הדירה של אותו חודש בהשכרה לטווח ארוך, 10% בהשכרה לטווח בינוני, 15% בהשכרה לתיירים.`
- Privacy link text: `פרטיות (באנגלית)` · consent button text: `הגדרות פרטיות`

### Dialogs

- **Photo album `#listing-photos`:** title `תמונות <time>הדמיות</time>` · close `aria-label`: `סגירת התמונות` · section `aria-label`: `תמונות`. The first five `alt` texts are the ones from section 6. The other three:
  - `living-from-kitchen.jpg`: `הסלון במבט מהמטבח: מכונת קפה, ספה, טלוויזיה, ומבעד לפתח חדר השינה.`
  - `render-salon-loft.jpg`: `הסלון בדירה עם שני חדרי שינה: גלריה מעל המטבח, מדרגות מעץ אגוז ושולחן עגול עם ארבעה כיסאות.`
  - `bedroom-green.jpg`: `חדר השינה השני: ראש מיטה מאריחים ירוקים, חיפוי קיר מעץ אלון, דלת ארון מראטן וחלון עם וילונות בצבע טרקוטה.`
  - Captions, in order: `בריכה על הגג` · `החלל המשותף` · `חדר שינה` · `חדר שינה וחדר רחצה` · `מטבח ופינת אוכל` · `סלון` · `שני חדרי שינה · סלון` · `שני חדרי שינה · חדר שינה`
- **Map `#place-map`:** title `<span dir="ltr">Camino Valencia 31, Riba-roja de Túria</span>` · close `aria-label`: `סגירת המפה` · iframe `title`: `מפה של האזור סביב הבניין בריבה־רוחה דה טוריה` · footer link: `פתיחת המפה המלאה`
- **External link `#ext-dialog`:** title `קישור חיצוני` · close `aria-label`: `סגירת החלון` · iframe `title`: `אתר חיצוני` · fallback text: `אי אפשר להציג את האתר הזה בתוך הדף. הוא נפתח בחלון חדש, והדף הזה נשאר כאן.` · button: `פתיחה בחלון חדש` · footer link: `פתיחת הדף המלא`
- **Received `#form-received`:** title `ההודעה התקבלה` · close `aria-label`: `סגירה` · text: `אוריאל יחזור אליכם.` · button: `סגירה`

### Scripts at the end of `<body>`

```html
<script>
  window.__EF_PAGE__ = { pageId: "home_he", pageVersion: "desk", locale: "he" };
</script>
<!-- Ads + contact: only in assets/ef-config.js (single source). -->
<script src="assets/ef-config.js?v=ads180988"></script>
<script src="assets/desk.js?v=he1" defer></script>
<script src="assets/analytics.js?v=measure" defer></script>
```

`analytics.js` already has the Hebrew consent banner; it needs no change.

## A7. Docs

- `ANALYTICS.md`, in the sentence that lists `page_id` values: add "`home_he` is `site/index-he.html`".
- `README.md`, in the list of live pages under `site/`: add `index-he.html`.

## A8. Verify locally (both commands were checked on this machine, 2026-11-11)

```sh
npx -y wrangler@4 d1 execute el-fortin-analytics --local --command "ALTER TABLE site_leads ADD COLUMN country TEXT;"
npx -y wrangler@4 pages dev --port 8799
```

Open `http://localhost:8799/index-he`. No webhook is configured locally, so test leads notify nobody.

Checklist:

1. At 390 px and at 1440 px wide: the page reads right to left, nothing overflows sideways, the hero sentence is legible over the photo, the logo is on the right and the masthead link on the left.
2. Hebrew text renders in Heebo / Frank Ruhl Libre (Network tab shows both `.woff2` files loaded, no request to any font CDN).
3. `+44%` shows the plus on the left of the number; the phone number reads `+34 626 459 818`; prices read `€256,000` and `€320,000`.
4. The section order matches A6. The map, the photo album, and the received dialog open and close, with Hebrew titles.
5. Form: empty submit shows the three Hebrew errors. A complete submit with country `Germany` shows the received dialog, and this returns the row with `country = Germany` and `page` ending in `/index-he`:
   ```sh
   npx -y wrangler@4 d1 execute el-fortin-analytics --local --command "SELECT name, country, page, source FROM site_leads ORDER BY created_at DESC LIMIT 1;"
   ```
6. Regression: `http://localhost:8799/index-nl` still submits a lead (stored with `country` NULL) and its Dutch strings are unchanged.
7. Search `site/index-he.html` for leftovers: no Dutch words, no `afm`, no `hesitation`, no `ld+json`. Search it for the banned words in A0: none.
8. Delete the local test rows.

## A9. Stop and report

Commit on `campaign/hebrew-landing` with sentence-style messages like the rest of the history (for example: "Add a Hebrew short landing that opens with Uriel and asks for the country of residence."). Do not push. Report: what was built, the checklist results one by one, screenshots at both widths, and anything in this spec that was unclear or could not be done as written.

**Left for Binny after review, in this order:** apply the `ALTER TABLE` with `--remote`; deploy; send one test enquiry from the live Hebrew page and confirm the email arrives with the country; delete the test rows. The page goes into ads only after Uriel has read and approved his story (Part B, item 4).

---

# Part B — the task for Uriel

Forward as is. The videos are questions, not a script: he answers in his own words.

> אוריאל, אנחנו עולים עם דף בעברית ועם פרסום לישראלים שגרים באירופה. הסיפור שמוביל את הכול הוא אתה, אז אני צריך ממך חמישה דברים לפני שמתחילים לפרסם.
>
> **1. שלושה סרטונים קצרים בעברית, מהאתר**
> כל סרטון 30 עד 45 שניות, מצולם בטלפון לגובה, באור יום, בלי מוזיקה ובלי עריכה. אתה עונה במילים שלך על שאלה אחת:
> - סרטון ראשון: איפה גדלת, איפה שירתת, ואיך הגעת לבנות בניין בריבה־רוחה?
> - סרטון שני, תוך כדי הליכה באתר: מה רואים פה היום, ומה יהיה פה בדצמבר 2027?
> - סרטון שלישי: מה בדיוק אני קונה, ומה אתה עושה בשבילי אחרי שקניתי?
>
> אם אתה מזכיר מספרים, רק בניסוח הזה: "מינימום 4% בחוזה" ו"8% צפוי". בלי המילה "מובטח" ובלי מספרים אחרים.
>
> **2. תמונות עדכניות מהבנייה**
> חמש עד שמונה תמונות מהשבוע, לרוחב, ולצידן אחוז ההתקדמות נכון להיום.
>
> **3. שלושה תאריכים ושם אחד**
> באיזו שנה השתחררת, באיזו שנה עברת לארגנטינה, ובאיזו שנה עברתם לספרד. ואיך אתה כותב את שם המשפחה שלך בעברית.
>
> **4. אישור על הטקסט**
> אשלח לך את הדף. תקרא את החלק שמספר עליך ותאשר שהכול נכון, כולל המשפט "באוגוסט 2025 החלטתי שאני הולך על כל הקופה", שלקחתי מההקלטה שלך.
>
> **5. זמינות**
> פניות יגיעו בעברית, בוואטסאפ ובטופס. באילו ימים ושעות אתה זמין לשיחות, והאם אתה יכול לענות לכל פנייה בתוך יום? בדף כתוב שאפשר לתאם ביקור באתר או שיחת וידאו מהמקום. תאשר שזה מתאים לך.

---

# Part C — Meta ads

Written after the page copy, to match it. The setup limits below come from research done for this plan in November 2026; confirm each one in Ads Manager while building the campaign.

## Setup

| Setting | Value |
| --- | --- |
| Special ad category | Housing. Required in Europe. It removes detailed targeting (for example "lived in Israel"), fixes age at 18–65+, and removes gender, lookalikes and location exclusions. |
| Objective | Traffic, optimised for link clicks. The site has no Meta pixel, so Meta cannot optimise for leads; leads are counted in our own database. |
| Locations | "People living in this location". Round one: Germany, Spain, Portugal, Cyprus, Greece. |
| Left out of round one | Belgium (`ADVERTISING.md`: can require a prospectus). The Netherlands (the Dutch rule needs the AFM strip, which the Hebrew page does not carry). |
| Language | Hebrew, if Ads Manager offers language targeting under the Housing category. If it does not, the Hebrew creative is the filter. |
| Placements | Facebook and Instagram: feed, stories, reels. |
| Budget and length | €12 a day for 21 days, about €250, inside the €1,000 monthly media budget. |
| Destination | `https://invest.elfortincapital.com/index-he?utm_source=meta&utm_medium=paid_social&utm_campaign=ef-meta-he-eu&utm_content={{ad.name}}` |

Two rules for every ad text:

- The ad talks about Uriel, never about the viewer. Meta's personal-attributes policy can reject an ad that addresses the viewer by origin ("ישראלי שגר בגרמניה?"). "ישראלי שגדל בהר אדר בונה…" describes the advertiser, not the viewer.
- The same wording rules as the page: 4% is "מינימום בחוזה", 8% is "צפוי", never "מובטח".

## Ads

Run two at a time. Start with B and C (stills). Replace C with A when Uriel's first video arrives.

**Ad A — Uriel on camera (video 1 from Part B)**

- Primary text:
  > אוריאל גדל בהר אדר ושירת בצנחנים. היום הוא גר עם המשפחה בריבה־רוחה שליד ולנסיה, ובונה שם בניין של עשר דירות.
  >
  > הדירה נרשמת על שמכם, והוא מנהל אותה. החל מ־256,000 אירו.
  >
  > מדברים איתו ישירות, בעברית.
- Headline: `דירה ליד ולנסיה, מ־256,000 אירו`
- Description: `היזם ישראלי, וגר בעיירה`
- Button: Learn more

**Ad B — the numbers (still: `site/assets/renders/rooftop-pool.jpg`)**

- Primary text:
  > דירה בבניין חדש ליד ולנסיה, רשומה על שמכם. את הבניין בונה ומנהל אוריאל, ישראלי שגר בעיירה עם המשפחה.
  >
  > החל מ־256,000 אירו, כולל ריהוט.
  > 4% תשואה שנתית מינימלית, כתובה בחוזה.
  > 8% תשואה שנתית צפויה.
  > תחילת הפעלה: דצמבר 2027.
- Headline: `4% מינימום בחוזה. 8% צפוי.`
- Description: `מ־256,000 אירו · ריבה־רוחה, ולנסיה`
- Button: Learn more

**Ad C — the story (still: `site/assets/uriel-onsite.jpg`)**

- Primary text:
  > אוריאל הוא מהנדס מכונות שגדל בהר אדר. אחרי כ־15 שנה במכירות של תוכנות הנדסה הוא עבר עם המשפחה לספרד והתחיל לבנות.
  >
  > הבניין השני שלו, עשר דירות בריבה־רוחה שליד ולנסיה, נמצא עכשיו בבנייה. הדירות למכירה החל מ־256,000 אירו, והוא נשאר לנהל אותן.
- Headline: `גדל בהר אדר. בונה ליד ולנסיה.`
- Description: `עשר דירות, מ־256,000 אירו`
- Button: Learn more

## Reading the result

The test is conversations, not clicks: **six weeks, ten real conversations, three site visits or video calls with Uriel.** If it falls well short, the Hebrew-in-Europe audience is not the place this asset stands out, and the next move is a different audience, not a better ad.

```sh
# Leads from the Hebrew page, with country and which ad sent them
wrangler d1 execute el-fortin-analytics --remote --command "SELECT created_at, name, country, utm_content FROM site_leads WHERE page LIKE '%index-he%' ORDER BY created_at DESC;"

# How far Hebrew-page visitors read
wrangler d1 execute el-fortin-analytics --remote --command "SELECT event, COALESCE(section_id, cta_id, channel, '') AS label, COUNT(DISTINCT visit_id) AS visits FROM site_events WHERE page_id = 'home_he' GROUP BY 1, 2 ORDER BY visits DESC;"
```

WhatsApp messages that go straight to Uriel never reach the database. He reports those weekly: how many, from which country.

---

# Open items for Binny

1. **Uriel's surname in Hebrew.** The page says only "אוריאל" until he confirms the spelling.
2. **"25% complete" dates from September.** Update the progress section when Uriel sends today's figure (Part B, item 2), and swap the façade photo for a fresh one.
3. **"Nine of ten available"** is the July count. Confirm it still holds.
4. **Site visit or video call** is promised on the page. Uriel confirms in Part B, item 5.
5. **Which Facebook / Instagram page runs the ads.** Not on file.
6. **Rules for offering this in Germany, Spain, Portugal, Cyprus and Greece were not checked.** Only the Dutch and Belgian positions are recorded in this repo.
