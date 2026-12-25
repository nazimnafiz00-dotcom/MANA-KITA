# Mana Kita?

Plan a day out around the Klang Valley. Choose where you start, where you want to go, the day, the hours you have, and a total budget if you want one. You get three full-day plans with a map, prices, distances and travel times, and you can swap any stop. Every eatery has a cheap order as well as a normal one, and on a small budget the plan uses the cheap one and fills the rest of the day with free places.

It is a plain website: no account, no server, no API key. Everything you save stays in your own browser.

## Run it

Open `index.html`, or serve the folder so the map tiles load too:

    python3 -m http.server

Then visit http://localhost:8000.

## Put it online with GitHub Pages

In the repository, go to **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save. The page address appears there after a minute or two.

## Add or fix a place

All places are in `places.js`, with every field explained at the top of the file. Copy an entry, change it, and run the checks (Node 18 or newer):

    node --test

For dietary status, please write down how you know, and only use `jakim` for a place with a current certificate.

Give each eatery a `low` order too: the price for two, what to order, and where the price came from. Leave the last part out if you are guessing, and the page will call it an estimate.

## Photos

Photos come from Wikimedia Commons, and each one keeps its own licence. Names, licences and links are in `photos/CREDITS.md` and on each place's page in the app. Many food photos show an example of the dish, not the shop itself, and say so. A place with no entry in `photos.js` gets a plain panel.

## What is estimated

- Distance and time come from map positions and typical traffic, not live roads. Each leg has a link to Google Maps for the current time.
- Tolls are rough one-way figures between areas for a Class 1 car. See `TOLL` in `planner.js`.
- Petrol assumes 15 km per litre, at December 2026 RON95 prices. Update `FUEL` in `app.js` when prices change.
- Cheap orders are our own estimates unless the place says where the price came from.
- Pins are approximate, and a few are only in the right neighbourhood. The Google Maps link searches by name.
- Opening hours, prices and halal status were gathered from public listings in December 2026. Some sources disagreed, and the notes on each place say so. Check before you go.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page structure and styles |
| `places.js` | Places, areas and starting towns |
| `planner.js` | Builds and prices the plans |
| `photos.js` | Which photo each place uses, and who took it |
| `photos/` | The photos, with a full list in `CREDITS.md` |
| `app.js` | Inputs, map, lists and forms |
| `tests/` | Checks for the places and the planner |
| `vendor/` | Leaflet 1.9.4 and the Tailwind CSS 4.1.13 browser build, with their licences |

Map data © OpenStreetMap contributors.
