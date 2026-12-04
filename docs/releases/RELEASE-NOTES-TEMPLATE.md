# Mobile release notes template

Copy to `docs/releases/notes/mobile-<version>.md` for every mobile release
(store build or web update that changes mobile behaviour). Build the change
list from the Conventional Commit PR titles merged since the previous release:

```bash
git log --merges --pretty='- %s' <previous-release-tag>..HEAD
```

Group `feat:` under Added, `fix:` under Fixed, everything else user-visible
under Changed. Leave out `chore:`/`ci:`/`test:` items.

```markdown
# Mobile <version> (iOS build <n>, Android build <n>)

**Release date:** YYYY-MM-DD
**Release owner:** @<handle>
**Deployment path:** store build / web update
**Backend API version:** <API_VERSION>  — min supported app version: <x.y.z>

## Added
- 

## Fixed
- 

## Changed
- 

## Known issues
- 

## Store "What's new" text (max 4000 chars, user friendly)
- 
```
