# Product Requirements Document (PRD) — PathPulse

- **Version:** 1.0 (MVP)
- **Status:** Approved for Architecture & Design
- **Owner:** Solo Developer / Technical Lead
- **Target Release Window:** 4–6 Weeks (Vertical Slice First)

---

## 1. Problem Statement
Students and fresh graduates in India face fragmented, ad-heavy, and outdated career guidance portals. Existing roadmap platforms (such as `roadmap.sh`) excel at showing *what* to learn, but omit **market demand velocity, competition saturation, financial ROI, and verified exam/course pathways**. Conversely, traditional career portals rely on static articles and paid college lead-generation rather than transparent data.

## 2. Product Vision & Core Value Proposition
PathPulse is a **data-driven Career Intelligence Platform** combining interactive skill/education roadmaps with an automated Data Engineering and ML backend. Every career viability indicator, historical demand curve, ROI estimate, and AI recommendation is backed by auditable datasets, reproducible formulas, and explicit source citations.

## 3. Target User Personas

### Persona A: The Decision-Stage Student ("Aarav", Class 11–12 PCM)
- **Goal:** Understand clear degree routes after Class 12 (B.Tech/B.E., B.Sc CS/DS, BCA, Polytechnic), required entrance exams, realistic cost ranges, and long-term career outcomes.
- **Pain Point:** Conflicting advice from coaching centers, relatives, and unverified blogs; zero visibility into whether a degree path is growing or saturating.

### Persona B: The Job-Seeking Graduate ("Riya", Final-Year / Fresh Tech Grad)
- **Goal:** Transition from a general degree (e.g., ECE, CS, IT) into a high-growth tech/data role with a clear skill roadmap, targeted portfolio projects, and honest visibility into hiring competition.
- **Pain Point:** Overwhelmed by buzzwords; unsure which skills bridge her current background to a specific job role or whether a niche is contracting.

---

## 4. MVP Functional Requirements (In-Scope)

### FR-1: Dual-Audience Interactive Roadmaps
- **FR-1.1:** Top-level mode switch cleanly separating **Student Pathways** (Class 10/12 PCM -> Exams -> Degrees -> Specializations) and **Graduate / Job Roles** (Role Trees -> Core Skills -> Tools -> Portfolio Projects).
- **FR-1.2:** Interactive pan/zoom tree graphs built with React Flow. Clicking any node opens a structured side drawer without losing graph position.
- **FR-1.3:** MVP Content Scope:
  - **Student Section:** Class 10/12 PCM foundation, 4 core degree routes (B.Tech/B.E., B.Sc CS/Data Science, BCA, Polytechnic Diploma), and major exams (JEE Main/Advanced, GATE, CUET, major state CETs).
  - **Graduate Section:** 15–20 core STEM/Tech roles (e.g., Data Analyst, Data Scientist, AI/ML Engineer, Data Engineer, Backend Engineer, Frontend Engineer, Full-Stack Developer, DevOps/Cloud Engineer, Embedded Systems/VLSI Engineer, QA Automation Engineer, Cybersecurity Analyst, BI Developer, Mobile Developer, MLOps Engineer, Product Analyst).

### FR-2: Glass-Box Market Momentum Tiers (Green / Orange / Red)
- **FR-2.1:** Every degree specialization and job role displays a **Market Momentum Badge** computed programmatically by the ETL scoring engine (never hardcoded):
  - **Green — High Growth & Resilient:** Strong hiring momentum, favorable demand-to-supply balance, resilient salary trajectory.
  - **Orange — Volatile / Skill-Dependent:** High competition saturation or rapid tooling shifts; viable primarily with strong specialization or portfolio proof.
  - **Red — Contracting / Pivot Recommended:** Declining entry-level demand or high automation displacement risk; UI must suggest adjacent upskilling or pivot paths rather than labeling a field "dead."
- **FR-2.2:** Clicking any badge opens an **Explainability Breakdown Modal** showing the exact weighted sub-scores (Hiring Growth, Supply/Competition Pressure, Entry Salary Trajectory, Automation Resilience, Data Confidence), raw inputs, and `last_verified` timestamp.
- **FR-2.3:** Every badge pairs color with a distinct icon and text label to satisfy WCAG AA colorblind accessibility.

### FR-3: Historical Demand & Time-Series Forecasting
- **FR-3.1:** Each job role and major specialization includes an interactive timeline graph showing historical demand observations over available years plus a forward trend forecast.
- **FR-3.2:** Graphs must display:
  - Actual historical data points (clearly distinguished from projections).
  - Forecast trend line with a shaded **95% confidence interval**.
  - Visible model backtest accuracy metric (MAPE or RMSE on a time-ordered holdout split).
  - Clickable source attribution and data coverage dates.

### FR-4: Structured Course, Exam, College & ROI Explorer
- **FR-4.1:** Clicking a student pathway node displays verified briefs: eligibility criteria, exam schedule window, typical fee range (Public vs. Private tier), top Indian hub cities, and foundational project ideas.
- **FR-4.2:** **ROI & Payback Calculator:** Allows users to select a degree/upskilling tier (e.g., Govt College vs. Private College vs. Self-Paced/Bootcamp) and estimates **months-to-payback** based on verified tuition ranges and entry-level median salary bands.

### FR-5: Skill-Gap & Career Pivot Simulator (Graduate Mode)
- **FR-5.1:** Users select their current background (e.g., B.E. ECE) and check off skills they already know (e.g., Python, SQL, Git).
- **FR-5.2:** Selecting a target job roadmap visually highlights **Completed Nodes**, **Missing Bridge Skills**, recommended **Starter Projects**, and an estimated preparation window.

### FR-6: Unified Search & Filtering
- **FR-6.1:** Global search bar supporting fuzzy lookup across courses, exams, job roles, skills, and colleges/hubs with instant categorization and badge previews.

### FR-7: Citation-Locked AI Career Advisor (RAG)
- **FR-7.1:** Conversational query drawer grounded strictly in the PathPulse PostgreSQL + `pgvector` knowledge base.
- **FR-7.2:** Every factual claim (fees, exam eligibility, salary bands, scores) must cite the exact database record ID and source URL.
- **FR-7.3:** **Strict Refusal Rule:** If a user asks about a college cutoff, fee, or career not present in the verified database, the assistant must explicitly state that the data is not yet verified rather than guessing.

### FR-8: Data Freshness & Community Flagging
- **FR-8.1:** Every node displays a `Last Verified: YYYY-MM-DD` label and a one-click **"Flag Outdated Info"** form that logs an issue record in the database for maintainer review.

---

## 5. Non-Functional Requirements (Quality & Audit Gates)
- **Cross-Platform Delivery:** Responsive Web App packaged as an installable Progressive Web App (PWA) supporting mobile browsers, laptops, and Windows/macOS desktop installation from one codebase.
- **Performance:** Roadmap graph initial render under 2.0 seconds on standard 4G/broadband; cached API reads under 300 ms (p95).
- **Data Integrity:** Zero silent mock data. Every ingested row must pass Pandera schema checks and carry `source_url`, `collected_at`, and `is_mock`. Any demo dataset triggers a persistent UI banner.
- **Testability:** Automated CI running linting, type checks, backend unit/integration tests (targeting at least 80% coverage on scoring and API logic), Playwright E2E smoke tests, and a 20-question RAG citation/hallucination eval suite.

---

## 6. Explicit Non-Goals (Deferred to v2)
- Non-STEM streams (Commerce, Medical, Arts, Law) and international university admissions.
- Exhaustive directory of 1,000+ individual colleges or live state counseling seat matrices.
- Native iOS/Android/Windows binaries (covered by PWA in v1; optional Tauri wrapper in v2).
- User-generated discussion forums, public wiki editing, or paid job-board API integrations.
- Psychometric personality quizzes.

---

## 7. MVP Success & Portfolio Readiness Criteria
1. Live deployed HTTPS URL accessible on desktop and mobile (installable as PWA).
2. Automated GitHub Actions ETL + ML scoring pipeline successfully refreshing PostgreSQL data with reproducible logs.
3. All 15–20 graduate roles and 4–5 student pathways populated with verified public-source provenance (`is_mock = false` at launch).
4. Passing CI status badge across Python (`pytest`, `ruff`, `mypy`), Frontend (`tsc`, `eslint`, Playwright), and RAG evaluation (at least 95% citation adherence and 100% refusal on unanswerable test prompts).