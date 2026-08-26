# ForexGreek.com — Project Log

**Product:** ForexGreek Trading Academy — a single-course forex education platform with an integrated sales funnel, enrollment, and Razorpay payment flow.
**Live at:** `www.forexgreek.in` (Cloudflare → Railway)
**Repo:** `cyberking-coder/forexgreek.com`
**Log generated:** 2026-08-26 · 68 commits · 4,166 lines of hand-written source

---

## 1. What the project is

A conversion-focused course sales website. A visitor lands on a long-form sales page (or is routed through a video gate from an Instagram/Facebook ad), fills the enrollment form, pays via Razorpay, and is auto-provisioned through a Make.com automation that emails them credentials and community invites.

The entire funnel is server-rendered static HTML + a small Express API. There is no frontend framework and no build step — files are served directly.

---

## 2. Architecture

```
Visitor
  │
  ├─ /gate ──── video must be 90% watched ──→ /?offer=1 (auto-opens enroll modal)
  │
  └─ /  (index.html — sales page)
        │
        ├─ Enroll modal ──POST /api/enroll──→ bcrypt hash + DB insert + Razorpay order
        │                                       │
        │                                  Razorpay Checkout (client SDK)
        │                                       │
        │                     ┌─────────────────┴─────────────────┐
        │                  success                             failure
        │                     │                                   │
        │        POST /api/payment/verify              POST /api/payment/failed
        │        (HMAC-SHA256 signature check)                    │
        │                     │                                   │
        │            status='paid' + webhook             status='failed' + webhook
        │                     │                                   │
        │              Make.com (paid)                    Make.com (failed)
        │              → welcome email                    → recovery email w/ payment link
        │                     │
        │                 /success
        │
        └─ Sign In modal ──POST /api/auth/login──→ resumes payment if still pending
                    └─ Forgot password ──→ email reset link ──→ /reset-password?token=
```

### Stack
| Layer | Choice |
|---|---|
| Runtime | Node.js ≥18 |
| Server | Express 4 |
| Database | MySQL (via `mysql2/promise` pool, limit 10) |
| Payments | Razorpay (order create + HMAC-SHA256 server-side verification) |
| Email | Nodemailer over Gmail SMTP (password resets) |
| Automation | Make.com webhooks (paid / failed) |
| Hosting | Railway (Hobby plan), NIXPACKS builder, port 8080 |
| DNS / CDN | Cloudflare (proxied, SSL Full) |
| Frontend | Plain HTML + Tailwind CDN + vanilla JS |

---

## 3. File map

```
server.js                Express bootstrap — security headers, CORS, session,
                         rate limiting, static serving, router mounts, page routes
package.json             10 runtime deps, no build step
railway.json             NIXPACKS build, healthcheck on /api/config, restart-on-failure
vercel.json              Legacy serverless config (superseded by Railway — see §8)
Procfile                 web: node server.js
.env.example             Env template (incomplete — see §8)
README.md                Setup notes

routes/
  enroll.js    (82)      Field validation → duplicate email check → bcrypt(12) →
                         INSERT student → Razorpay order create → store order_id
  payment.js   (100)     GET /order (repopulate payment page)
                         POST /verify (HMAC check → mark paid → webhook)
                         POST /failed (mark failed, never overwrites 'paid')
  auth.js      (136)     POST /login (bcrypt compare, returns resume-payment payload)
                         POST /forgot-password (randomBytes(32), 1h expiry, styled email)
                         POST /reset-password (validate token+expiry, rehash, clear token)

services/
  db.js        (15)      MySQL2 promise pool
  makeWebhook.js (33)    Fire-and-forget POST to Make.com; catches everything,
                         never throws into the payment path

database/
  schema.sql   (19)      Single `students` table

index.html   (2,526)     The sales page — see §4
gate.html      (398)     Ad-traffic video gate — see §4
payment.html   (242)     Standalone Razorpay checkout (resume/recovery link target)
success.html   (322)     Post-payment confirmation, green confetti
reset-password.html (188) Token-driven password reset form

public/                  logo-icon.PNG, logo-full.PNG, hero-bg.png,
                         mentor.jpeg, gate-video.mp4
```

---

## 4. Frontend — what's actually built

### `index.html` — sections in order
| Anchor | Content |
|---|---|
| Floating urgency widget | Countdown timer, persisted in `sessionStorage` |
| Header | `logo-icon.PNG` + "ForexGreek" wordmark, nav, Sign In |
| Forex ticker | Live rates from `frankfurter.app`, JS `requestAnimationFrame` infinite loop |
| `#hero` | Full-viewport, cursor-spotlight reveals `hero-bg.png` via radial gradient |
| `#about` | Positioning / credibility |
| `#curriculum` | 5-station vertical **timeline roadmap** — see below |
| `#coach` | Mentor section with rectangular photo frame |
| `#pricing` | Offer vs. original price, price re-fetched from `/api/config` every 30s |
| `#results` | 6-card **depth-stack testimonial slider** — see below |
| `#faq` | Accordion |
| Curtain CTA | Full-viewport `.curtain-plate` that scrolls up to reveal the footer |
| Footer | Logo, Telegram link (`t.me/theforexgreek`), support email |

**Timeline roadmap (`#curriculum`)** — the most iterated component in the project. A dot travels down a vertical line as you scroll; when it reaches a station's circle, that station glows and its card slides in. Behavior is *cumulative*: stations 1–4 stay lit once you reach station 5, and all of it reverses cleanly on scroll-up. Went through four rewrites: IntersectionObserver → single-active dot-driven → speed tuning → cumulative reveal with early snap radius on stations 1 and 5.

**Testimonial slider (`#results`)** — a 3D `perspective` depth stack. The active card sits in front, the rest recede behind it; advancing pushes the current card back and pulls the next forward. Six dots below, no arrows (deliberate). Stage height 300px desktop / 340px mobile.

**Curtain CTA** — originally a `position: sticky` implementation, which was both laggy and made the footer visible sitewide. Rebuilt as plain normal-flow: a 100vh plate followed by the footer, so ordinary scrolling produces the curtain effect at zero cost.

**Security layer (client-side deterrent, not a control):** right-click disabled, F12 / Ctrl+Shift+I/J/C / Ctrl+U blocked, DevTools detected via `outerWidth - innerWidth > 160` and the page blurred, and the displayed price re-fetched from `/api/config` every 30s so inspect-tab edits revert.

### `gate.html` — ad-traffic video gate
Built for the funnel: Instagram/Facebook ad → `/gate` → watch the mentor's message → enter the site with the offer modal already open.

- Click-to-play overlay (browser autoplay policy blocks silent auto-start).
- Forward seeking blocked — any jump past `maxReached + 2s` snaps back and shows a toast.
- Progress bar + live "Unlocks in X min Y sec" countdown.
- CTA unlocks at `UNLOCK_AT = 0.90`, then redirects to `/?offer=1`.

---

## 5. Database

Single table, `students`:

| Column | Type | Notes |
|---|---|---|
| `id` | INT PK AUTO_INCREMENT | |
| `name` | VARCHAR(255) | |
| `email` | VARCHAR(255) UNIQUE | |
| `phone` | VARCHAR(15) | validated `^[6-9]\d{9}$` |
| `location` | VARCHAR(255) | |
| `password_hash` | VARCHAR(255) | bcrypt, 12 rounds |
| `plan_price` | INT | INR, captured at enrollment |
| `payment_status` | ENUM(pending, paid, failed) | default `pending` |
| `payment_id` | VARCHAR(255) | Razorpay payment id |
| `razorpay_order_id` | VARCHAR(255) | |
| `enrolled_at` | TIMESTAMP | |
| `payment_completed_at` | TIMESTAMP NULL | |
| `reset_token` | VARCHAR(64) NULL | added for the reset flow |
| `reset_token_expires` | DATETIME NULL | 1-hour window |

---

## 6. API surface

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/config` | — | Offer + original price (also the Railway healthcheck path) |
| POST | `/api/enroll` | rate-limited 5/hr/IP | Register + create Razorpay order |
| GET | `/api/payment/order` | none | Repopulate the payment page from `user_id` |
| POST | `/api/payment/verify` | signature | Verify HMAC, mark paid, fire webhook |
| POST | `/api/payment/failed` | none | Mark failed, fire recovery webhook |
| POST | `/api/auth/login` | password | Returns `paid`, or a resume-payment payload |
| POST | `/api/auth/forgot-password` | — | Issue token + send reset email |
| POST | `/api/auth/reset-password` | token | Rehash password, clear token |

Page routes: `/`, `/gate`, `/payment`, `/success`, `/reset-password`.

---

## 7. Development history

Reconstructed from 68 commits, 2026-06-08 → 2026-06-13.

### Phase 1 — Foundation (Jun 8)
Full production site scaffolded in one commit: Express server, MySQL schema, enroll/payment routes, Razorpay integration, Make.com webhooks. Razorpay client made lazy-initialising so a missing env var can't crash boot. Vercel config added (later superseded).

### Phase 2 — Design system (Jun 9, ~30 commits)
The heaviest visual iteration day.
- Green/white theme established, then complete UI redesign: hero, features, mentor, countdown, testimonials, FAQ, footer.
- Live forex ticker via Frankfurter API; several passes to get a seamless infinite loop (settled on `requestAnimationFrame`).
- Hero background: candlestick animation attempted five times — 3D depth faces, hollow glowing 2D candles, cursor-path-drawn live chart, opacity tuning — and ultimately **removed** in favour of a clean black background with a cursor-spotlight reveal of `hero-bg.png`.
- Glowing cursor effect added sitewide.
- Mentor photo added (rectangular frame).
- Sign-in flow for existing students to resume an unpaid order.
- Railway deployment fixes: bind `0.0.0.0`, `trust proxy` for Railway + Cloudflare, candlestick favicon.

### Phase 3 — Signature interactions (Jun 10)
- Course Highlights rebuilt as the vertical timeline roadmap, then refined across five commits until the dot-arrives-then-glows sequencing felt right.
- Testimonials expanded to six and rebuilt as the depth-stack slider.
- Curtain CTA built, debugged (sticky → normal flow), spacer added and removed.
- Video gate (`/gate`) built, tuned for a 15-minute video, then fixed for autoplay blocking.
- Success page restyled to the site's green/dark theme with the "Congratulations! You've Taken the First Step Towards Profitability" headline and green confetti.

### Phase 4 — Infrastructure (Jun 10, no commits)
Getting the custom domain live took most of a session and left no code trace:
- Railway Hobby plan purchased.
- Cloudflare DNS rebuilt from scratch (CNAME `www` → `sez64zdj.up.railway.app`, TXT `_railway-verify.www`), proxy ON, SSL Full.
- **Root cause of "Application failed to respond":** Railway's custom domain was pointed at port **443** instead of **8080**. Changing it fixed the site globally across Indian ISPs.

### Phase 5 — Mobile & polish (Jun 12)
Driven by real device screenshots.
- Timeline line bleeding through card content on mobile — desktop `left: 50%` was winning the cascade; fixed by forcing every mobile override (`::before`, `.tl-circle`, `.tl-line-segment`, `.tl-card`) with `!important`.
- Testimonial author name clipping — `overflow: hidden` was cutting it off; switched to `overflow: visible` and raised the mobile stage height.
- Telegram link added to the footer.
- Timeline converted to cumulative reveal.
- Forgot-password added to the sign-in modal, then upgraded from a stub to a real email-link flow (nodemailer + crypto tokens + `reset-password.html`).

### Phase 6 — Brand, security, compliance (Jun 13)
- Brand logos applied across all pages, then `logo-full.PNG` pulled back out of the header, footer, and success page in favour of `logo-icon.PNG` + wordmark.
- Client-side security hardening added (see §4).
- **Razorpay KYC rejection:** the account was rejected because the copy read as "trading strategies / tips / tricks". The entire site's language was rewritten as an education platform. Reapplication is pending.
- Mobile form fields set to 16px to stop iOS auto-zoom on focus.

---

## 8. Current state — open items

### Blocked on manual action
| Item | Detail |
|---|---|
| Gmail env vars | `GMAIL_USER` and `GMAIL_APP_PASSWORD` are not set in Railway. Password reset emails will fail until they are. |
| DB migration | `ALTER TABLE students ADD COLUMN reset_token VARCHAR(64) NULL, ADD COLUMN reset_token_expires DATETIME NULL;` still needs to run against the Railway MySQL instance. |
| Razorpay KYC | Site copy is now compliant; reapplication not yet submitted. |
| Make.com mapping | Verify the Gmail module's **To** field maps to the buyer's `{{1.email}}` — a paid-confirmation email fired from the seller's account but never reached the buyer. |

### Known issues in the code
| # | Severity | Issue |
|---|---|---|
| 1 | **High** | **Client-controlled pricing.** `routes/enroll.js` reads `req.body.timerExpired` from the client to choose offer vs. original price. Anyone can send `timerExpired: false` and always pay ₹4,999. This is the one bug that costs real money, and it defeats the 30-second price-integrity polling on the frontend. The timer must be evaluated server-side. |
| 2 | **High** | **IDOR on `GET /api/payment/order`.** `?user_id=5` returns any student's name, email, and phone with no authentication. Sequential integer IDs make the whole customer list enumerable. |
| 3 | Medium | **Unauthenticated `POST /api/payment/failed`.** Anyone can flip any pending student to `failed`. The `!= 'paid'` guard limits the blast radius but doesn't close it. |
| 4 | Medium | **Sessions configured but never used.** `express-session` is wired up in `server.js`, but no route ever reads or writes `req.session` — login returns JSON only. There is no server-side auth state, which is why #2 and #3 are unprotected. |
| 5 | Medium | No CSRF protection on any state-changing POST. |
| 6 | Low | No `Content-Security-Policy` header, despite the other five security headers being set. Notable given the volume of inline script. |
| 7 | Low | `GMAIL_USER` / `GMAIL_APP_PASSWORD` missing from `.env.example` — a fresh deploy silently loses password reset. |
| 8 | Low | `SELECT *` in `payment.js` pulls `password_hash` and `reset_token` into memory before handing the row to `makeWebhook`. The webhook only forwards five named fields so nothing leaks, but the over-selection is unnecessary. |
| 9 | Low | `vercel.json` is stale. In-memory sessions can't survive serverless invocations; Railway is the real target and the file is misleading. |
| 10 | Trivial | Frontend forex ticker depends on `frankfurter.app`; falls back to hardcoded rates if unreachable. |

### Security posture — what's already right
bcrypt at 12 rounds · Razorpay signature verified server-side with HMAC-SHA256 · reset tokens from `crypto.randomBytes(32)` with DB-enforced 1-hour expiry · forgot-password returns an identical response whether or not the email exists (no enumeration) · five security headers on every response · enrollment rate-limited to 5/hr/IP · `httpOnly` cookies, `secure` in production · `trust proxy: 1` for Railway + Cloudflare · `.env` gitignored, no secrets in the repo · `makeWebhook` swallows all errors so an automation outage can never break a payment.

---

## 9. Environment variables

| Variable | Used by | Documented in `.env.example` |
|---|---|:---:|
| `PORT` | server.js | ✅ |
| `BASE_URL` | auth.js, makeWebhook.js | ✅ |
| `NODE_ENV` | server.js | — |
| `ALLOWED_ORIGIN` | server.js | ✅ |
| `SESSION_SECRET` | server.js | ✅ |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | services/db.js | ✅ |
| `RAZORPAY_KEY_ID` | enroll.js, payment.js, auth.js | ✅ |
| `RAZORPAY_KEY_SECRET` | enroll.js, payment.js | ✅ |
| `MAKE_WEBHOOK_PAID` / `MAKE_WEBHOOK_FAILED` | makeWebhook.js | ✅ |
| `COURSE_OFFER_PRICE` / `COURSE_ORIGINAL_PRICE` | server.js, enroll.js | ✅ |
| `GMAIL_USER` | auth.js | ❌ **missing** |
| `GMAIL_APP_PASSWORD` | auth.js | ❌ **missing** |

---

## 10. Suggested next steps, in priority order

1. Move the countdown-timer price decision server-side (closes #1 — the revenue leak).
2. Gate `/api/payment/order` and `/api/payment/failed` behind a session or a signed one-time token (closes #2 and #3).
3. Actually use `express-session` on login so there is server-side auth state (closes #4, unblocks the above).
4. Set the two Gmail variables in Railway and run the `reset_token` migration — the password reset flow is fully coded and only these two steps away from working.
5. Add `GMAIL_USER` / `GMAIL_APP_PASSWORD` to `.env.example`.
6. Delete `vercel.json`.
7. Add a CSP header.
