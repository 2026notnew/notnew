Known offenders per check, as JSON arrays of ids (`<check-id>.json`). A check fails only on offenders not listed here.
Generate on Minimalist, review, then commit (`npm run test:data -- --update-baselines`). Shrink the list as things are fixed;
the report counts "fixed since baseline" so you can re-baseline downward.
