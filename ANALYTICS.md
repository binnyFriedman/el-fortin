# Analytics: what we measure and how to read it

Two places hold the answers, and they answer different questions.

| Question | Where | Why there |
| --- | --- | --- |
| Where does paid traffic die on the page? | D1 `site_events` | Google Ads cannot see scroll, sections, or deal-sheet reads |
| Who enquired, from which campaign? | D1 `site_leads` + the lead email | The lead carries `utm_*` and `gclid` |
| Which ads should get the budget? | Google Ads UI | The conversion tag reports a stored lead back to bidding |

The Hebrew campaign page has two distinct measurements, described below. On
the other landing pages, first-party visit events require analytics consent.
Contact links and forms work without any measurement.

## Hebrew Meta pilot — what to read

- **El Fortín’s own numbers:** `he_measure_counts` holds daily totals for page
  loads, sections seen, scroll milestones, and WhatsApp/calendar/email taps.
  The Hebrew page uses this limited mode for Israeli connections with a small
  informational notice. The edge checks the connection country; `/index-he`,
  Hebrew language, and campaign UTMs alone do not qualify. The counter stores
  no identifier, referrer, click ID, or individual event. `other` includes
  direct traffic and unrecognised campaign tags. Outside Israel (or when
  location is unavailable), first-party visit tracking remains opt-in.
- **Meta’s numbers:** the [El Fortín website pixel](https://business.facebook.com/events_manager2/list/dataset/1860780188580836/overview)
  is attached to all six ads in account `934438696326739`. On `/index-he`,
  detailed events (`site_events`) and Meta always run. Anonymous totals still
  require an Israeli edge connection. The notice is informational only
  (**הבנתי** dismisses it for the tab); there is no opt-in, opt-out, or
  settings UI. Browser DNT / GPC are ignored. Privacy details live in the
  [static Hebrew privacy policy](site/privacy-policy-he.html). Anonymous
  totals overlap with detailed events: don't add them. No Google Ads tag on
  this page, no CRM upload.
- **Business results:** Uriel records actual conversations and held meetings.
  A tap can open an app without sending a message.

### What Meta receives, and what each event is for

The page has two goals: the callback form first, WhatsApp second. All four
events are standard Meta events, so an ad set can optimise for them directly.

| Event | Fires when | Role |
| --- | --- | --- |
| `Lead` | `/api/leads` has stored a callback request (`201`) | **Primary goal.** The event to optimise for. |
| `Contact` | a tap on WhatsApp, the calendar or the email link; carries `channel` | **Secondary goal.** A tap, not a sent message. |
| `ViewContent` | the prices (`#menu`) come into view, once per load; `content_name: prices` | Mid-funnel signal while leads are few. |
| `PageView` | the page loads | Audience and landing rate. |

`Lead` is sent twice on purpose: by the pixel in the browser, and by
`shared/meta-conversions.js` from the server (Conversions API). Both carry the
same `event_id`, so Meta counts one. The server copy survives ad blockers and
adds what the browser cannot: SHA-256 hashes of the email, phone, first name
and country, plus the IP address, user agent and the pixel's own `_fbp` /
`_fbc` cookies. The page hands the server an event id on every production
visit. Without that signal, or without `META_CAPI_TOKEN`, the server sends
nothing.

Setup that lives outside the repo:

- `wrangler pages secret put META_CAPI_TOKEN`: the Conversions API token from
  Events Manager → the dataset → Settings. Without it only the browser copy of
  `Lead` is sent.
- To check the server copy, set `META_TEST_EVENT_CODE` to the code shown under
  Events Manager → Test events, send one enquiry, then remove the variable.
- `Contact` replaced the custom `ContactIntent` event, and a custom
  conversion's rule cannot be edited, so two new ones were created on
  `Contact`, both limited to `/index-he`:
  **El Fortín · Contact tap (HE)** (`2376715466457161`), any channel, and
  **El Fortín · WhatsApp tap (HE)** (`1864547058196234`),
  `channel = whatsapp`. The older **El Fortín · Contact link tap**
  (`1458553759767289`) was built on `ContactIntent` and stops counting.
- Optimising for `Lead` is a campaign setting: the Leads objective, with
  `Lead` as the ad set's conversion event. Until that is set the ads keep
  optimising for link clicks, whatever the page reports.

For the pilot, run this against `el-fortin-analytics`:

```sql
SELECT variant,
       SUM(CASE WHEN event = 'page_view' THEN count ELSE 0 END) AS page_loads,
       SUM(CASE WHEN event = 'handoff_opened' AND detail = 'whatsapp' THEN count ELSE 0 END) AS whatsapp_taps,
       SUM(CASE WHEN event = 'handoff_opened' AND detail = 'calendar' THEN count ELSE 0 END) AS calendar_taps,
       SUM(CASE WHEN event = 'handoff_opened' AND detail = 'email' THEN count ELSE 0 END) AS email_taps
FROM he_measure_counts
WHERE day >= date('now', '-6 days') AND variant != 'other'
GROUP BY variant ORDER BY page_loads DESC;
```

These are page loads and taps, **not unique people**. A missing row means no
observations, not a broken ad. Never add these totals to Meta’s attributed
events: the same consenting visitor can appear in both. The first-party data
also includes visitors who did not permit Meta measurement.

## Replaying a visit

A detailed visit (`site_events`) also leaves a tape: a `replay_point` row each
time the page moves, and every five seconds while it rests. Recording stops
after **three minutes** of time on screen (a tab left open does not keep
writing). Each row holds how far down the page was (`depth`, 0–100), the
section filling most of the screen (`section_id`), the time the page had been
on screen (`seconds`; a hidden tab adds nothing), and when it happened
(`occurred_at`). The gap between two rows is how long the visitor stayed there.
The visit's ad is on every row (`utm_content`); Meta reports age and gender per
ad, never per visitor.

```sh
node tools/replay/replay.mjs           # visits on the live site
node tools/replay/replay.mjs --local   # visits recorded by `wrangler pages dev` on this machine
```

The player scrolls the page the way that visitor scrolled it, and lists the
time on each section. It runs only on this machine and records nothing: the
page inside it has no `/api`. The tape holds scroll position, not the size of
the visitor's screen, so the player shows a standard phone, tablet, or desktop.

## The one Google Ads conversion

Account `AW-18098845262` (El Fortín `664-073-0266`), conversion **Submit lead form**
(`AW-18098845262/fcvJCObXzKMcEM7smbZD`). **Single source:**
[`site/assets/ef-config.js`](site/assets/ef-config.js) — loaded by advertised
pages; do not duplicate the IDs in HTML. Manager Beanie’s `AW-18382198696` is
not used for site leads.

It fires from `site/assets/desk.js` **only after `/api/leads` returns `201`**, so
a failed send is never counted. Google's own event snippet must not be pasted in
as a page-load script — that would count every visit as a lead.

Deliberately **not** conversions: WhatsApp, email, calendar, the deal sheet, and
in-page jumps. They are interest, and they are measured first-party instead.

There is **no CSV import of offline conversions**. The tag is the connection to
Ads. If it ever cannot be configured, an import of `gclid` from `site_leads` is
the fallback, not the plan.

Consent Mode v2 starts denied and is granted on accept, so a rejected visit
still lets Google model conversions without cookies. Both are described in
`site/privacy-policy-en.html`.

## Applying the schema

```sh
wrangler d1 execute el-fortin-analytics --local  --file schema/0002_site_events.sql
wrangler d1 execute el-fortin-analytics --remote --file schema/0002_site_events.sql
wrangler d1 execute el-fortin-analytics --remote --file schema/0004_he_measure_counts.sql
```

If `--remote --file` fails with `Authentication error [code: 10000]`, the OAuth
login token cannot reach the D1 import API: pass each statement with `--command`
instead, or use an API token with D1 write permission.

## Reading the funnel

Run these with `wrangler d1 execute el-fortin-analytics --remote --command "..."`,
or in the Cloudflare dashboard under D1 → `el-fortin-analytics` → Console.

`page_id` is the page: `home` is `site/index.html`, `home_nl` is `site/index-nl.html`,
`home_he` is `site/index-he.html`, `expanded` is `site/expanded.html`,
`expanded_nl` is `site/expanded-nl.html`, `sheet` is the deal sheet.

The page experiment compares `home_nl` (arm A) with `expanded_nl` (arm B).
On the long page the return block is `section_id = 'board'`; on the short page
it is `figures`. A "read the return" count is either of those. Treatment clicks
carry `utm_campaign = ef-search-nl-investor-b`.

**Visits per day, per page**

```sql
SELECT date(occurred_at) AS day, page_id, COUNT(DISTINCT visit_id) AS visits
FROM site_events
WHERE event = 'page_view'
GROUP BY day, page_id
ORDER BY day DESC, visits DESC;
```

**Section funnel — how far the page is actually read.** The share of visits that
reached each chapter. Reading order is not stored, so sort by reach.

```sql
SELECT section_id,
       COUNT(DISTINCT visit_id) AS reached,
       ROUND(100.0 * COUNT(DISTINCT visit_id) / (
         SELECT COUNT(DISTINCT visit_id) FROM site_events
         WHERE event = 'page_view' AND page_id = 'home'
       ), 1) AS pct_of_visits
FROM site_events
WHERE event = 'section_seen' AND page_id = 'home'
GROUP BY section_id
ORDER BY reached DESC;
```

**Where visits die.** The last chapter each visit reached. A pile-up on one
chapter is the chapter to rewrite.

```sql
WITH ranked AS (
  SELECT visit_id, section_id,
         ROW_NUMBER() OVER (PARTITION BY visit_id ORDER BY occurred_at DESC) AS rn
  FROM site_events
  WHERE event = 'section_seen' AND page_id = 'home'
)
SELECT section_id AS died_on, COUNT(*) AS visits
FROM ranked
WHERE rn = 1
GROUP BY section_id
ORDER BY visits DESC;
```

**Scroll depth as a backup.** One row per visit per page, the deepest quarter
reached. Use it to tell "never moved" from "read and left", not as a better
version of the section funnel.

```sql
WITH deepest AS (
  SELECT visit_id, page_id, MAX(depth) AS depth
  FROM site_events
  WHERE event = 'scroll_depth'
  GROUP BY visit_id, page_id
)
SELECT page_id, depth, COUNT(*) AS visits
FROM deepest
GROUP BY page_id, depth
ORDER BY page_id, depth;
```

**Form funnel: reached it, started it, sent it.** `form_submitted` means the
lead is stored; `form_failed` means we lost one and showed the WhatsApp fallback.
A rising `failed` count is an outage, not a bad ad.

```sql
SELECT page_id,
       COUNT(DISTINCT CASE WHEN event = 'page_view'      THEN visit_id END) AS visits,
       COUNT(DISTINCT CASE WHEN event = 'section_seen'
                            AND section_id = 'guestbook' THEN visit_id END) AS saw_form,
       COUNT(DISTINCT CASE WHEN event = 'form_started'   THEN visit_id END) AS started,
       COUNT(DISTINCT CASE WHEN event = 'form_submitted' THEN visit_id END) AS submitted,
       COUNT(DISTINCT CASE WHEN event = 'form_failed'    THEN visit_id END) AS failed
FROM site_events
GROUP BY page_id
ORDER BY visits DESC;
```

**Deal sheet: clicked versus actually read.** The click alone overcounts, because
some visitors bounce on arrival. `sheet` page views are the honest number.

```sql
SELECT COUNT(DISTINCT CASE WHEN event = 'cta_opened' AND cta_id = 'deal_sheet'
                           THEN visit_id END) AS clicked,
       COUNT(DISTINCT CASE WHEN event = 'page_view' AND page_id = 'sheet'
                           THEN visit_id END) AS read_it
FROM site_events;
```

**Alternate conversions.** Useful, never the primary close.

```sql
SELECT channel, COUNT(DISTINCT visit_id) AS visits
FROM site_events
WHERE event = 'handoff_opened'
GROUP BY channel
ORDER BY visits DESC;
```

**What is stopping them.** On the short pages, the hesitation dialog opens every load (7s, scroll ≥40%, or exit intent — whichever first). On the long page it waits: exit intent only, and only after 90s, so the read is not cut. `door_opened` with `hesitation_scroll` /
`hesitation_time` / `hesitation_exit` is the show; `fear_selected` is the tap
(foreign / visit / developer).

```sql
SELECT door_id, COUNT(DISTINCT visit_id) AS visits
FROM site_events
WHERE event = 'door_opened' AND door_id LIKE 'hesitation_%'
GROUP BY door_id
ORDER BY visits DESC;
```

```sql
SELECT fear_id, COUNT(DISTINCT visit_id) AS visits
FROM site_events
WHERE event = 'fear_selected'
GROUP BY fear_id
ORDER BY visits DESC;
```

Paid traffic only:

```sql
SELECT fear_id, COUNT(DISTINCT visit_id) AS visits
FROM site_events
WHERE event = 'fear_selected'
  AND (utm_source = 'google' OR utm_campaign = 'ef-search-nl-investor')
GROUP BY fear_id
ORDER BY visits DESC;
```

**Arm A vs arm B.** Consented paid visits on the two Dutch pages. Primary
metric for the experiment is form starts + leads + WhatsApp/email taps.

```sql
SELECT page_id,
       COUNT(DISTINCT CASE WHEN event = 'page_view' THEN visit_id END) AS visits,
       COUNT(DISTINCT CASE WHEN event = 'section_seen'
                            AND section_id IN ('figures', 'board') THEN visit_id END) AS saw_return,
       COUNT(DISTINCT CASE WHEN event = 'section_seen'
                            AND section_id = 'guestbook' THEN visit_id END) AS saw_form,
       COUNT(DISTINCT CASE WHEN event = 'form_started' THEN visit_id END) AS started,
       COUNT(DISTINCT CASE WHEN event = 'form_submitted' THEN visit_id END) AS leads,
       COUNT(DISTINCT CASE WHEN event = 'handoff_opened'
                            AND channel IN ('whatsapp', 'email') THEN visit_id END) AS handoffs
FROM site_events
WHERE page_id IN ('home_nl', 'expanded_nl')
  AND (utm_campaign IN ('ef-search-nl-investor', 'ef-search-nl-investor-b')
       OR utm_source = 'google')
GROUP BY page_id;
```

**What they opened on the long page.** These do not pick the winner. They say
what to change next. Stay tabs: if `stay_short` is common and those visits do
not start the form, the 15% tourist line is the scare. Apartment choice: which
price to lead with, including people who never send the form. Proof: map,
guest photos, Puzol, the factsheet, the hero jump into the rental programme,
the architect, the contractor, the interior designer, LinkedIn, and the
unknown-developer fear. Read Puzol next to `fear:developer`.

```sql
SELECT opened, COUNT(DISTINCT visit_id) AS visits
FROM (
  SELECT visit_id,
         CASE
           WHEN event = 'cta_opened' AND cta_id IN (
             'stay_long', 'stay_mid', 'stay_short',
             'deal_sheet', 'view_investment',
             'partner_enlaza', 'partner_nodhouses', 'partner_sofia',
             'uriel_linkedin'
           ) THEN cta_id
           WHEN event = 'door_opened' AND door_id IN (
             'place-map', 'listing-photos', 'puzol-story'
           ) THEN door_id
           WHEN event = 'unit_selected' THEN 'unit:' || unit_id
           WHEN event = 'fear_selected' AND fear_id = 'developer' THEN 'fear:developer'
         END AS opened
  FROM site_events
  WHERE page_id = 'expanded_nl'
    AND (utm_campaign IN ('ef-search-nl-investor', 'ef-search-nl-investor-b')
         OR utm_source = 'google')
)
WHERE opened IS NOT NULL
GROUP BY opened
ORDER BY visits DESC;
```

**Campaign quality.** Visits and stored leads per campaign. Compare with what
Ads reports as **Submit lead form**; they should track closely, allowing for
visitors who rejected analytics.

```sql
SELECT COALESCE(utm_campaign, '(none)') AS campaign,
       COUNT(DISTINCT CASE WHEN event = 'page_view'      THEN visit_id END) AS visits,
       COUNT(DISTINCT CASE WHEN event = 'form_submitted' THEN visit_id END) AS leads
FROM site_events
GROUP BY campaign
ORDER BY visits DESC;
```

**index versus index-d.** Same wiring on both pages, so the lead rate is the
comparison.

```sql
SELECT page_id,
       COUNT(DISTINCT CASE WHEN event = 'page_view'      THEN visit_id END) AS visits,
       COUNT(DISTINCT CASE WHEN event = 'form_submitted' THEN visit_id END) AS leads,
       ROUND(100.0 * COUNT(DISTINCT CASE WHEN event = 'form_submitted' THEN visit_id END)
             / NULLIF(COUNT(DISTINCT CASE WHEN event = 'page_view' THEN visit_id END), 0),
             2) AS lead_rate_pct
FROM site_events
WHERE page_id IN ('home', 'site_index_d')
GROUP BY page_id;
```

**The leads themselves**, with the campaign that produced them.

```sql
SELECT created_at, name, email, phone, unit_type, source,
       utm_source, utm_campaign, gclid, visit_id
FROM site_leads
ORDER BY created_at DESC
LIMIT 50;
```

`visit_id` is the join back to `site_events`: it shows what a person who
enquired actually read first.

```sql
SELECT e.occurred_at, e.event, COALESCE(e.section_id, e.cta_id, '') AS label
FROM site_events e
JOIN site_leads l ON l.visit_id = e.visit_id
WHERE l.email = 'someone@example.com'
ORDER BY e.occurred_at;
```

## Checking it still works after a deploy

1. Load the page, accept analytics, scroll to the bottom, submit a test enquiry.
2. `SELECT event, page_id, depth FROM site_events ORDER BY received_at DESC LIMIT 20;`
   should show `page_view`, `section_seen`, `form_started`, `form_submitted`, and
   a `scroll_depth`.
3. Google Ads → Goals → Conversions: **Submit lead form** should record it. Ads
   can take a few hours to display, so the D1 row is the faster confirmation.
4. Delete the test rows from `site_events` and `site_leads`.
