# MAWBTrack (`mawbtrack.com`)

Dedicated airfreight Master Air Waybill (MAWB) tracker, IATA Mod-7 check-digit validator, bulk manifest extractor, local-first shipment watchlist, and chargeable weight & ULD deck clearance calculator — deployed on Cloudflare Workers.

## Features
- **92 Global Cargo Airlines**: Instant Track links where supported, Auto-Copy + Portal formatting (`serial8` vs. `full` AWB), and carrier portal hints.
- **IATA Mod-7 Validator & Auto-Fix**: Instant check-digit verification and 1-click correction for mistyped AWBs.
- **Bulk Manifest Paste**: Extract and deduplicate MAWBs from emails, pre-alerts, or spreadsheets with CSV export, per-line Watchlist save, and batch launch.
- **Local-First Shipment Watchlist**: Pin priority shipments with clear visual highlights, track routes (`ORD → FRA`), flight/reference notes, and milestone statuses locally with zero login.
- **Chargeable Weight & Deck Clearance Estimator**: Multi-line `1:6000` (IATA) and `1:5000` (Express) calculator, Metric/Imperial toggle, density ratio, passenger lower-deck (`160 cm`) vs. main-deck freighter warnings, and standard ULD reference table.
- **Monetization & Break Lounge**: Zero-CLS sponsor/ad placements, MAWBTrack Pro early-access waitlist (`/api/waitlist` → D1 + `support@mawbtrack.com`), and a Kingston Express break link (`https://kingstonexpress.mawbtrack.com/`).

## Local Development & Deployment
```bash
npm install
npm test
npm run dev
npm run deploy
```
