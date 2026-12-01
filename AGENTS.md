# Release version policy

Before preparing an update for push or release, ask the repository owner whether the frontend version should change and, if so, what exact version to use. Do not infer a version bump. If the owner already specified an exact version for the current update, use it without asking again. Keep the root version in `package.json` and both root version entries in `package-lock.json` in sync; do not change dependencies for a version-only bump.
