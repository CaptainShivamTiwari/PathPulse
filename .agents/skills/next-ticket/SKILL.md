---
name: next-ticket
description: Orchestrates PathPulse single-ticket execution from docs/tasks.md using the Plan -> Trace -> Act -> Verify loop and routes work to the matching specialized role skill.
---

# Next Ticket Skill — PathPulse

Use this skill whenever the user asks to pick up, plan, or implement the next ticket in PathPulse.

## Procedure
1. **Load Mandatory Context:** Read `AGENTS.md`, `.agents/rules/core-rules.md`, `docs/prd.md`, `docs/rules.md`, `docs/architecture.md`, `docs/design.md`, `docs/memory.md`, and `docs/tasks.md`.
2. **Select Exactly ONE Ticket:**
   - Find the first unchecked `- [ ] **T-XX ...**` item in `docs/tasks.md`.
   - Enforce Phase ordering: complete all **Phase 0** and **Phase 1 (Data Analyst Vertical Slice #1)** tickets before starting Phase 2–4 tickets.
   - Never batch multiple tickets in one execution pass.
3. **Load the Role Skill:** Read the corresponding `.agents/skills/<role>/SKILL.md` listed on the ticket (`architect`, `data-engineer`, `backend-dev`, `frontend-dev`, or `qa-reviewer`). For multi-role tickets (e.g., `backend-dev` + `frontend-dev`), read both role skills and respect each layer's boundaries.
4. **Execute Plan -> Trace -> Act -> Verify:**
   - **Plan:** State the ticket ID (`T-XX`), list exact files to create/modify, and pause for user confirmation if the ticket introduces architectural or schema changes.
   - **Act:** Implement only the scoped ticket requirements.
   - **Trace:** Check off `- [x] **T-XX ...**` in `docs/tasks.md` ONLY after verification passes, and update `docs/memory.md` (Active Ticket, Completed Artifacts/Tickets, and any new ADRs or resolved items).
   - **Verify:** Run all applicable lint, typecheck, and test commands from `docs/rules.md`, inspect full terminal output, and report exact observed results.
