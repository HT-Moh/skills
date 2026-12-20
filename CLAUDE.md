# Repo conventions

Skills live in bucket folders under the repo root:

- `engineering/` — codebase audit, refactoring, and planning tools (create-implementation-plan,
  create-specification, dead-code-sweep, refactor-to-quality, update-implementation-plan)
- `marketing/` — landing-page, positioning, and growth audits (viral-audit)
- `productivity/` — daily non-code workflow tools (browserless, essentialism, firecrawl,
  google-power-search, retrospective, stop-slop)
- `research/` — customer research and idea validation (validate-startup-ideas)
- `social/` — posting & scheduling to social networks (linkedin-post)

The repo ships 14 skills, the same set `.claude-plugin/plugin.json` lists.

Add a bucket folder when a new skill doesn't fit an existing one. Keep bucket names to a
single lowercase word.

## Rules

- Every skill is a folder `<bucket>/<skill-name>/` with a required `SKILL.md` (YAML
  frontmatter `name` + `description`, then instructions). Optional siblings: `README.md`,
  `references/`, `evals/`.
- The skill's `name` frontmatter must equal its folder name.
- Every skill carries `metadata.author: Mohamed Habbat (https://github.com/HT-Moh)`. A skill
  vendored from someone else keeps *their* `author` — add `upstream:` (repo + license) and
  `maintainer:` instead. Never overwrite a third party's attribution.
- Every skill must be listed in the top-level `README.md` and in `.claude-plugin/plugin.json`.
- `.claude-plugin/marketplace.json` lists the root plugin (`source: "./"`), so the repo doubles as a
  marketplace: `/plugin install skills --marketplace HT-Moh/skills`. Run `claude plugin validate .`
  after touching either manifest.
- Every skill ships a `README.md` with an `## Install` section (clone, symlink, restart).
- A model-invoked `description` stays under 600 characters. `tests/test_repo_skills.py` enforces
  these rules; run `python3 -m pytest -q tests` before committing a skill.
- Every skill ships `evals/evals.json` (skill-creator schema: at least 3 cases, each with 3+
  checkable `expectations`). A model-invoked skill also ships `evals/trigger_evals.json`: 20
  queries, 10 `should_trigger` true and 10 near-miss false. Measure triggering only when you
  add or change a `description`: run the skill-creator plugin's `run_eval.py` on that file from
  an empty project folder. Not a per-commit step.
- Each bucket folder has a `README.md` listing its skills, one line each, name linked to
  the skill's `SKILL.md`.

## Invocation

Every skill is **model-invoked** (no `disable-model-invocation`) or **user-invoked**
(`disable-model-invocation: true`).

- **Model-invoked** — reachable by model *or* user. `description` is model-facing: keep
  rich trigger phrasing ("Use when the user wants…, mentions…") so auto-invocation fires.
  Pays context load (the description sits in the window every turn) — so prune it hard:
  one trigger per distinct branch, no synonyms restating the same branch.
- **User-invoked** — reachable only by the human typing its name. `description` becomes a
  one-line human summary; strip trigger lists. Zero context load. Nothing but the human
  can reach it — so no other skill can fire it.

Of the 14 current skills, 11 are model-invoked and 3 are user-invoked
(create-implementation-plan, create-specification, update-implementation-plan). If
user-invoked skills multiply past what you can remember, add a **router** skill
(user-invoked, names the others and when to reach for each). Not needed at three.

## Writing skills well

A skill exists to make the agent take the same *process* every run (predictability). When
adding or editing one:

- **No-op test.** For each sentence: does it change behavior vs the model's default? If
  not, delete it. A weak instruction ("be thorough") is a no-op — fix with a stronger word
  ("relentless"), not more words.
- **Completion criteria.** End each step on a checkable, exhaustive done-condition
  ("every modified file accounted for", not "produce a list"). Vague bounds let the agent
  declare done early and skip ahead.
- **Leading words.** Anchor behavior on a compact concept already in the model's
  pretraining (e.g. *vital few*, *fog of war*) repeated as a token, not a sentence.
- **Progressive disclosure.** Keep steps in `SKILL.md`; push bulky reference into sibling
  files (`references/`) behind a pointer. Inline what every path needs; disclose what only
  some paths reach.
