# Roadmap

This roadmap is a guide, not a promise. Items near the top are the most valuable for farmers relative to the effort involved.
If you would like to work on something, comment on (or open) the matching issue first so effort is not duplicated.

## Now: finish the beta features

| Item | Notes |
| --- | --- |
| Translations reviewed by native speakers | Every screen is translated, but the Hindi, Spanish, French, Chinese and Arabic texts were written by a machine and nobody who farms in those languages has checked them yet |

Recently completed: alerts on phones, real mandi prices, loan and insurance records, regional bigha sizes, names in every script in the PDF report, saving without a signal, alerts, profit by crop, all screens in six languages, browser tests, task manager with repeating tasks, livestock health records with due reminders, livestock production tracking, crop calendar, equipment maintenance logging and scheduling, audit-ready PDF report, and profile picture upload.

## Next: high-impact features

1. **Sensor alerts.** An alert when a reading passes a limit, for example soil moisture below 20%, using the alerts that already reach phones.
2. **Crop photo diagnosis.** Photograph a leaf, get likely pests or diseases and treatment options, and log the treatment as an input.
3. **Crop rotation planner.** Use each field's planting history to suggest the next crop and flag rotation problems.

## Later

- Satellite vegetation index (NDVI) overlays on field boundaries
- Irrigation scheduling from evapotranspiration estimates and soil moisture
- Alerts when the price of a crop you grow passes a limit
- Carbon footprint estimates from input and fuel logs
- SMS or WhatsApp alerts for low-connectivity users
- Livestock genealogy and breeding planner

## Known limitations

- Adding or editing farms, fields, machines and animals, and deleting anything, requires a network connection. Everyday records can be saved offline.
- Mandi prices cover India, from Agmarknet. The board shows labelled sample data until they are set up (`docs/deployment.md`).
- Compliance checks automate banned-input rules only; other rule types are flagged for manual review.
