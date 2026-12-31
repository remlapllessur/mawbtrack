# AirTrack (`air.multimodaltrack.com`)

Dedicated airfreight Master Air Waybill (MAWB) tracking router, IATA Mod-7 check-digit validator, bulk manifest extractor, local-first shipment watchlist, and chargeable weight & ULD deck clearance calculator — deployed on Cloudflare Workers.

## Features
- **92+ Global Cargo Airlines**: Direct deep-links where supported, smart clipboard formatting (`serial8` vs. `full` AWB), portal hints, and one-click Utopiax backup.
- **IATA Mod-7 Validator & Auto-Fix**: Instant check-digit verification and 1-click correction for mistyped AWBs.
- **Bulk Manifest Paste**: Extract and deduplicate MAWBs from emails, pre-alerts, or spreadsheets with CSV export and batch launch.
- **Local-First Shipment Watchlist**: Pin shipments, track routes (`ORD → FRA`), flight/reference notes, and milestone statuses locally with zero login.
- **Chargeable Weight & Deck Clearance Estimator**: Multi-line `1:6000` (IATA) and `1:5000` (Express) calculator, Metric/Imperial toggle, density ratio, passenger lower-deck (`160 cm`) vs. main-deck freighter warnings, and standard ULD reference table.
- **Global Cargo Hub Lookup**: Quick search and click-to-copy across 97 major air cargo airports.
- **Monetization & Break Lounge**: Zero-CLS sponsor/ad placements, AirTrack Pro early-access waitlist (`/api/waitlist`), and a Kingston Express break link (`https://kingstonexpress.multimodaltrack.com/`).

## Local Development & Deployment
```bash
npm install
npm test
npm run dev
npm run deploy
```
