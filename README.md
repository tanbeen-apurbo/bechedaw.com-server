# Bechedaw.com — Backend API (Server)

Bechedaw.com is a full-stack, role-based community buy & sell marketplace for pre-owned goods. This repository is the **Express + MongoDB backend API**: it powers authentication (email/password and Google OAuth via Better Auth), listing moderation, seller applications, orders, Stripe payments, reviews, wishlist, notifications, dashboard analytics and the Gemini-powered Bechedaw Assistant.

- **Live API:** https://bechedaw-backend-virid.vercel.app
- **API base:** https://bechedaw-backend-virid.vercel.app/api/v1
- **Health check:** https://bechedaw-backend-virid.vercel.app/api/health
- **Client (live):** https://bechedawcom-client.vercel.app
- **Client repository:** https://github.com/tanbeen-apurbo/bechedaw.com-client

---

## Purpose

Bechedaw.com replaces chaotic social-media buy-and-sell groups with a trusted marketplace offering verified sellers, admin-approved listings, secure online payments, buyer reviews, role-based dashboards and platform analytics. This API enforces authentication, role-based authorization (Admin / Buyer / Seller), ownership checks and server-side validation for every marketplace operation.

---

## Test Credentials

| Role | Email | Password | Notes |
|---|---|---|---|
| Admin | `admin@bechedaw.com` | `Admin@123` | Full admin console access |
| Buyer (User) | `buyer@bechedaw.com` | `Buyer@123` | Seeded buyer with orders/reviews |
| Seller | `seller@bechedaw.com` | `Seller@123` | Approved seller (Dhaka Gadget Hub) |
| Pending Seller | `pending.seller@bechedaw.com` | `Seller@123` | Blocked from seller APIs until approved |
| Buyer Applicant | `applicant@bechedaw.com` | `Buyer@123` | Has a pending seller application |

> These accounts are seeded for demonstration/testing. Change or remove them before using the platform commercially.

---

## Key Features

### Authentication & Authorization
- **Better Auth** (MongoDB adapter) for credential storage and sessions.
- Email/password registration with role selection (`buy` → `user`, `sell` → `seller` with `sellerStatus: pending`).
- Password policy: minimum 6 characters with at least one uppercase and one lowercase letter; validated on the server and client.
- **Google Sign-In** through Better Auth's Google social provider. Backend routes:
  - `GET /api/v1/auth/google` — starts OAuth (sets the Better Auth state cookie, redirects to Google).
  - Better Auth's Google callback at `GET /api/auth/callback/google` — handled by the Better Auth handler mounted on Express.
  - `GET /api/v1/auth/google/complete` — exchanges the Better Auth session for the marketplace API JWT and redirects to the client callback page.
- JWT access tokens signed by the Better Auth JWT plugin (EdDSA/JWKS) and verified cryptographically on every protected request.
- Live user role/status/banned state reloaded from MongoDB on every request, so role changes and bans take effect immediately.
- Role middleware: `requireAdmin`, `requireApprovedSeller`, `requireSellerAccount`, `requireSellerApplicant`, ownership checks on listings, orders, applications and uploads.
- Pending/rejected sellers cannot create listings or access seller-only APIs (`403 SELLER_NOT_APPROVED`).
- Banned accounts are blocked from auth and protected APIs (`403 ACCOUNT_BANNED`).

### Marketplace
- **Listings**: create/edit/delete (approved sellers), image uploads (max 5), moderation queue, approve/reject/feature/unfeature/remove (admin), soft-delete preserves order history.
- **Search & Discovery**: backend MongoDB queries with keyword search, category, condition, location, min/max price, featured filter, sorting (price, newest, views/popularity) and pagination.
- **Categories**: public list/popular/detail; admin CRUD; prevents deletion of categories that have listings.
- **Seller Applications**: buyer/pending/rejected seller can apply with business name, description and NID/document image; admin approves/rejects with reason; notifications created for applicants and admins.
- **Orders**: Stripe Checkout sessions, order status flow (`pending → confirmed → shipped → delivered`, plus `cancelled`/`refunded`), `paymentStatus` tracked separately; server derives amounts from MongoDB (never trusts client prices); duplicate payment protection; buyer can cancel unpaid orders and retry payment.
- **Payments**: payment records with unique transaction IDs, server-side Stripe session verification, refunds, admin transaction listing, payment status sync.
- **Reviews**: only for delivered orders, one review per order, seller rating summaries, admin moderation.
- **Wishlist**, **Notifications**, **Newsletter** subscription.

### Dashboards & Analytics
- MongoDB **aggregation pipelines** (`$match`, `$group`, `$project`, `$lookup`, `$sort`, `$unwind`, `$facet`) for:
  - Admin overview: totals, monthly order/revenue trends, listing status distribution, top categories, top sellers, recent orders.
  - Seller overview: listings by status, orders, revenue, pending shipments, monthly performance.
  - Buyer overview: total orders, amount spent, wishlist count, recent orders/reviews.

### AI Integration
- **Bechedaw Assistant** (`POST /api/v1/ai/assistant` and `/ai/chat`): Google Gemini API with a constrained prompt that only receives real approved/active listing data from MongoDB, plus deterministic database-backed fallback replies. Gemini key stays on the server.
- Rate limiting on auth, checkout, AI and newsletter routes.

### Image Uploads (ImgBB)
- Multer uses **memory storage** (no writable filesystem needed — safe for Vercel serverless).
- Listing images, profile images and seller documents are uploaded server-side to **ImgBB** (`https://api.imgbb.com/1/upload`) using `IMGBB_API_KEY`, and the returned CDN URLs are stored in MongoDB.
- File type and size validation (JPEG/PNG/WEBP/GIF, 5 MB default limit).
- Local disk fallback (`uploads/`, served at `/uploads/*`) is used only in non-production when `IMGBB_API_KEY` is not configured. PDF documents are not accepted when ImgBB hosting is enabled.

---

## Tech Stack & npm Packages

**Runtime:** Node.js 20+, Express 5, TypeScript, MongoDB (official `mongodb` driver v7), Better Auth v1.7 (MongoDB adapter + JWT plugin + Google social provider), Stripe Node SDK, Google Gemini API via `fetch`, ImgBB API via `fetch`.

### Dependencies (`package.json`)
- `better-auth` — authentication, Google OAuth, JWT plugin
- `cors` — CORS allowlist
- `dotenv` — environment variables
- `express` — HTTP API framework
- `express-rate-limit` — rate limiting
- `jsonwebtoken` — installed for JWT utilities
- `mongodb` — MongoDB driver
- `multer` — multipart uploads
- `stripe` — payments & refunds
- `zod` — validation

### Dev Dependencies
- `@types/cors`, `@types/express`, `@types/jsonwebtoken`, `@types/multer`, `@types/node`, `tsx`, `typescript`

---

## Project Structure

```text
src/
  index.ts               # Vercel/serverless entry (exports Express app)
  server.ts              # Local server startup + graceful shutdown
  create-app.ts          # Express app factory: CORS, security headers, Better Auth mount, routes, error handling
  config/
    env.ts               # Environment config + runtime validation
    db.ts                # MongoDB connection + transaction helper
    auth.ts              # Better Auth config (MongoDB adapter, JWT, Google provider)
  middleware/auth.ts     # authenticate, optionalAuth, role guards
  modules/
    auth/                # register/login/me/logout + Google OAuth start & completion
    users/               # profiles, admin user management
    categories/          # category CRUD
    listings/            # listings, search/filter/sort/pagination, moderation
    sellerApplications/  # seller application workflow
    orders/              # order lifecycle + Stripe Checkout
    payments/            # payment verification, status sync, refunds, transactions
    reviews/             # reviews + moderation
    wishlist/            # saved listings
    notifications/       # in-app notifications
    dashboard/           # aggregation analytics
    ai/                  # Bechedaw Assistant (Gemini + DB fallback)
    newsletter/          # newsletter subscriptions
  routes/index.ts        # /api/v1 router
  services/stripe.ts     # Stripe client/config helper
  utils/                 # http helpers, ids, password policy, ImgBB file helpers
scripts/
  ensure-indexes.ts      # idempotent index creation
  seed.ts                # idempotent demo data seed
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in values. Never commit real secrets.

| Variable | Required | Description |
|---|---|---|
| `PORT` | no (default `5000`) | API port for local server |
| `NODE_ENV` | no | `development` / `production` |
| `MONGODB_URI` | yes | MongoDB Atlas/local connection string |
| `MONGODB_DB` / `DB_NAME` | no (default `bechedawDB`) | Database name |
| `DB_USER`, `DB_PASSWORD`, `MONGODB_HOST` | alternative | Used to build `MONGODB_URI` if not provided directly |
| `BETTER_AUTH_SECRET` | yes (≥32 chars) | Better Auth secret |
| `BETTER_AUTH_URL` | yes | Public API origin, e.g. `https://bechedaw-backend-virid.vercel.app` (local `http://localhost:5000`) |
| `JWT_SECRET` | yes | JWT secret (falls back to `BETTER_AUTH_SECRET`) |
| `JWT_EXPIRES_IN` | no (default `7d`) | JWT lifetime |
| `WEB_URL` | yes | Deployed client origin (`https://bechedawcom-client.vercel.app`) |
| `CORS_ORIGINS` | recommended | Comma-separated allowed client origins |
| `GOOGLE_CLIENT_ID` | required for Google login | Google OAuth 2.0 Web client ID |
| `GOOGLE_CLIENT_SECRET` | required for Google login | Google OAuth 2.0 Web client secret (server-only) |
| `IMGBB_API_KEY` | required for uploads in production | ImgBB API key (server-only) |
| `MAX_UPLOAD_BYTES` | no (default `5 * 1024 * 1024`) | Max upload size |
| `STRIPE_SECRET_KEY` | required for payments | Stripe secret key |
| `STRIPE_CURRENCY` | no (default `bdt`) | Stripe currency |
| `GEMINI_API_KEY` | optional | Gemini API key for Bechedaw Assistant |
| `GEMINI_AI_MODEL` | no (default `gemini-3.5-flash-lite`) | Gemini model ID |

### Google OAuth Setup
1. Create an OAuth 2.0 Client ID (Web application) in Google Cloud Console.
2. Add authorized redirect URIs:
   - Production: `https://bechedaw-backend-virid.vercel.app/api/auth/callback/google`
   - Local: `http://localhost:5000/api/auth/callback/google`
3. Add authorized JavaScript origins for the client origin(s) if needed.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server environment (Vercel project `bechedaw-backend`). They must never be exposed via `NEXT_PUBLIC_*` variables.

### ImgBB Setup
1. Create/activate an account at https://imgbb.com and copy the API key from the API settings page.
2. Set `IMGBB_API_KEY` in the server environment.
3. If the ImgBB API responds with error code `103` ("You have been forbidden to use this website"), the ImgBB account/API access is not activated or the request is blocked — activate the account or regenerate the key.

---

## Getting Started

```bash
npm install
cp .env.example .env   # fill in real values
npm run db:indexes     # create indexes (idempotent)
npm run seed           # seed demo users/categories/listings/orders (idempotent)
npm run dev            # start local API at http://localhost:5000
```

### Scripts
| Script | Description |
|---|---|
| `npm run dev` | Start with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run start` | Run compiled server |
| `npm run typecheck` | TypeScript check |
| `npm run db:indexes` | Create MongoDB indexes |
| `npm run seed` | Seed demo data |

Local endpoints: `GET http://localhost:5000/api/health`, `GET http://localhost:5000/api/v1/health`.

---

## API Overview

Base URL: `/api/v1`. Responses use `{ success: true, data, meta? }` or `{ success: false, message, code, errors? }`.

- **Auth** `/auth`: `POST /register` (multipart, ImgBB upload), `POST /login`, `GET /google`, `GET /google/complete`, `GET /me`, `POST /logout`.
- **Better Auth handler**: mounted at `/api/auth/*` (e.g. `/api/auth/callback/google`).
- **Users** `/users`: `GET/PATCH /me`, admin `GET /`, `GET /:id`, `PATCH /:id/ban|unban|promote|role`.
- **Categories** `/categories`: public `GET /`, `GET /popular`, `GET /:id`; admin `POST /`, `PATCH /:id`, `DELETE /:id`.
- **Listings** `/listings`: public `GET /` (search/filter/sort/pagination), `GET /featured`, `GET /:id`; seller `GET /seller/mine`, `POST /`, `PATCH /:id`, `DELETE /:id`; admin `GET /admin/all`, `PATCH /admin/:id/:action`.
- **Seller applications** `/seller-applications`: `POST /`, `GET /me`; admin `GET /`, `PATCH /:id/approve`, `PATCH /:id/reject`.
- **Orders** `/orders`: `POST /checkout`, `POST /:id/pay`, `GET /my`, `GET /sales`, `GET /admin/all`, `GET /:id`, `PATCH /:id/ship|deliver|cancel|refund`.
- **Payments** `/payments`: `POST /verify`, `GET /status/:orderId`, admin `GET /admin/all`.
- **Reviews** `/reviews`: public `GET /testimonials`, `GET /listing/:listingId`, `GET /seller/:sellerId`; auth `POST /`, `GET /my`; admin `GET /admin/all`, `DELETE /:id`.
- **Wishlist** `/wishlist`: `GET /`, `POST /:listingId`, `DELETE /:listingId`.
- **Notifications** `/notifications`: `GET /`, `PATCH /read-all`, `PATCH /:id/read`.
- **Dashboard** `/dashboard`: `GET /admin/overview`, `GET /seller/overview`, `GET /user/overview`.
- **AI Assistant** `/ai`: `POST /assistant`, `POST /chat`.
- **Newsletter** `/newsletter`: `POST /`.
- **Health**: `GET /api/health`, `GET /api/v1/health`.

Protected routes require `Authorization: Bearer <jwt>`. Public listing visibility is limited to `approved`/`active`, non-deleted listings.

---

## Deployment (Vercel)

- Vercel project: `bechedaw-backend` — production URL `https://bechedaw-backend-virid.vercel.app`.
- Entrypoint: `src/index.ts` exports the Express app (serverless-compatible).
- Build: `npm run build` (TypeScript → `dist/`); Vercel can also run the TypeScript entry directly.
- Set all environment variables in the Vercel project settings; do not commit `.env`.
- Production values used:
  - `BETTER_AUTH_URL=https://bechedaw-backend-virid.vercel.app`
  - `WEB_URL=https://bechedawcom-client.vercel.app`
  - `CORS_ORIGINS=https://bechedawcom-client.vercel.app`
  - `MONGODB_URI`, `MONGODB_DB`, `BETTER_AUTH_SECRET`, `JWT_SECRET`, `JWT_EXPIRES_IN`
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `IMGBB_API_KEY`
  - `STRIPE_SECRET_KEY`, `STRIPE_CURRENCY`, `GEMINI_API_KEY`, `GEMINI_AI_MODEL`
- After deployment, verify: `GET /api/health` returns `status: "ok"`, `database: "connected"`, `stripeConfigured`, `aiConfigured`, `googleAuthConfigured`, `imgbbConfigured`.

---

## Notes & Known Limitations

- The configured ImgBB API key returned error code `103` during local testing (account/API not activated or request blocked). Activate the ImgBB account or replace `IMGBB_API_KEY` for production uploads to succeed.
- Google OAuth start and the session→JWT bridge are implemented and verified locally at the redirect level; a full interactive Google consent login requires the authorized redirect URI above to be registered in Google Cloud Console.
- Stripe checkout, verification, refunds and status sync are implemented; test end-to-end with Stripe test cards (`4242 4242 4242 4242`) after configuring `STRIPE_SECRET_KEY`.
- Automated unit/integration test suites are not included.

---

## License

ISC — educational/assignment project.
