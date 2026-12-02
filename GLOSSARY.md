# Glossary

- **Montroop**: the product. The CLI is `troop`.
- **Mon**: one of your agents, with one chat that never ends. In code: an agent (`Agent`, `Team`).
- **Instructions for all mons**: the owner's one text that every mon's system prompt carries, not a submon's. In code: the rules (`Team.rules`, `/api/rules`, the settings tool's `rules`).
- **Submon**: a worker a mon starts for one task with its `subagent` tool. In code: a subagent, kept as a session (`Session`) that a holder runs.
