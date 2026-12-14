---
trigger: always_on
---

# PathPulse Always-On Engineering Invariants

1. Always read `AGENTS.md`, `docs/rules.md`, `docs/architecture.md`, and `docs/memory.md` before modifying code.
2. Execute only ONE ticket at a time from `docs/tasks.md` using the Plan -> Trace -> Act -> Verify loop.
3. Never insert silent mock data: every database/dataset record must include `source_url`, `collected_at`, and `is_mock`.
4. Never claim lint, typecheck, or tests passed without actually running the commands and inspecting terminal output.
5. Update `docs/memory.md` after every completed ticket or architectural decision.