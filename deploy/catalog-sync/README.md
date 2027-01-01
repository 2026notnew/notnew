# Catalog sync (transitional)

One-way push of Minimalist's catalog to the live server (`catalog-sync.sh --dry-run | --apply`), gated so it refuses to run when migrations differ, when a find is published live but not on Minimalist, or when the live site has moderation activity Minimalist has not seen. Installed 2027-01-01 as a nightly launchd agent (03:30 Pacific).

**Retired at the cutover** described in `docs/prod-source-of-truth.md`: once moderation happens on the live site, this push is the wrong direction. Run `deploy/prod/retire-catalog-sync.sh` at that point. Kept here so the history and the gates are reviewable.
