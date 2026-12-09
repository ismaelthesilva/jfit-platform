# Upstream: openGym

JFit is based on [openGym](https://github.com/DuarteSantos8/openGym) by Duarte Santos (AGPL-3.0).
This file records which upstream commit JFit's code was last synced with, so upstream changes can
be brought over as a patch.

| | |
|---|---|
| Upstream repository | https://github.com/DuarteSantos8/openGym |
| Last synced upstream commit | `e4a68a94c4` (2026-11-15, "Sister apps doc: openNutrition is in private beta, not public yet") |

JFit's history starts fresh, so `git merge upstream/main` does not work (unrelated histories).
To take upstream changes:

```bash
git remote add upstream https://github.com/DuarteSantos8/openGym.git   # once
git fetch upstream
# Everything upstream changed since the last synced commit, except JFit's own files and the
# third-party exercise media, which must never be brought over:
git diff e4a68a94c4 upstream/main -- . ':!catalogue/media' ':!README.md' ':!NOTICE.md' ':!docker-compose.yml' ':!.github' ':!.gitlab-ci.yml' > /tmp/upstream.patch
git apply --3way /tmp/upstream.patch
# resolve conflicts, run the tests, then update the commit hash above to upstream/main's.
```

Keep openGym's internal identifiers (`opengym://`, bundle ids, `textSource`, `OPENGYM_*`) as they
are: renaming them makes every future upstream patch conflict.
