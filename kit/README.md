# jtx-panel-kit, a copy

Commit `526d676fbc94718b02e65835825c311116a5ef80` of `jtx-panel-kit`: its `src/` and `LICENSE`, **with local changes** in
`core/guards.ts`, `core/keys.ts`, `core/session.ts` and `view/PortPicker.tsx` (27 Dec 2026, from this page's safety reviews).
They are upstream since kit `9cbf0ca`, where the strict rule is an option: taking that kit or a later one here needs
`{ ownOnly: true }` on the Session in `src/model.ts` (`new Session(...)`), or the page loses it. `--check` below fails
until then.

Don't edit it here. Change the kit, commit there, then run `sh tools/take-kit.sh PATH_TO_KIT COMMIT`, which replaces the copy and
this line. `sh tools/take-kit.sh PATH_TO_KIT --check` says whether the copy is what the commit holds.
