# Financial & FinOps Governance Brief — PathPulse

- **Version:** 1.0
- **Purpose:** Guarantee zero surprise cloud or LLM API costs during MVP development and initial public launch, while establishing production cost-control habits (FinOps).

> *Note: Free-tier provider limits and LLM token prices change periodically; verify current quotas in each provider's dashboard before production cutover.*

---

## 1. Infrastructure Cost Budget (MVP Zero-Cost Target)

| Layer | Selected Service | Target Tier | Estimated Monthly Cost (MVP) | Key Guardrail / Limit to Monitor |
| :--- | :--- | :--- | :---: | :--- |
| **Frontend + PWA Hosting** | Vercel (or Cloudflare Pages) | Hobby / Free | $0 | Bandwidth & build-minute caps |
| **Backend FastAPI Service** | Render (or Railway / Fly.io) | Free / Trial | $0 | Cold-start sleep behavior & monthly instance hours |
| **Database + Vector Store** | Supabase or Neon (PostgreSQL + `pgvector`) | Free Tier | $0 | ~500 MB storage cap & row/compute-hour limits |
| **Scheduled ETL & CI/CD** | GitHub Actions | Free (Public Repo) | $0 | Keep ETL batch runtime under 5 min/run |
| **LLM Inference (RAG)** | Gemini API / OpenRouter / Groq Free or Low-Cost Tier | Free / Pay-as-you-go | $0 – $5 | Hard daily token cap + mandatory response caching |

**Target MVP Monthly Run-Rate:** **$0 – $5 / month** (under 500 INR/month hard ceiling).

---

## 2. Unit Economics: LLM Token Budget (RAG Advisor)
Assuming a typical RAG query consumes ~1,500 input tokens (system prompt + top-5 retrieved DB chunks + user question) and ~400 output tokens:
- **Per 1,000 uncached queries:** ~1.5M input tokens + ~0.4M output tokens.
- On low-cost/flash-class models (typically ~$0.10–$0.30 per 1M input tokens and ~$0.40–$1.00 per 1M output tokens), 1,000 uncached queries cost roughly **$0.30–$0.90**.
- With **Semantic + Exact Query Caching** (target 60%+ cache hit rate on recurring questions like *"Is Data Science saturated in India?"*), effective cost drops below **$0.35 per 1,000 queries**.

---

## 3. Mandatory Cost-Control Architecture Rules
1. **Precompute Everything Possible:** Market Momentum scores, regression forecasts, and ROI tables are computed offline in batch Python ETL jobs and stored in PostgreSQL. **Zero LLM calls and zero ML model training happen on normal page loads.**
2. **Database Query Caching:** Cache identical or normalized RAG queries in a PostgreSQL `rag_cache` table with a 7-day TTL (invalidated automatically when the monthly ETL updates data).
3. **Hard Rate Limiting:** Enforce IP-based rate limits in FastAPI (`slowapi` or middleware):
   - Standard read endpoints: 60 requests / minute / IP.
   - `/api/v1/advisor/query` (LLM endpoint): **10 requests / hour / IP** and **100 global requests / day** circuit breaker during MVP.
4. **Hard Billing Cap:** Configure a strict monthly spending alert and hard cutoff in the LLM API console before deploying the public URL.

---

## 4. Scale-Up Trigger Thresholds (Post-MVP)
Upgrade from free tiers only when sustained traffic hits these measurable thresholds:
- **Database Upgrade (~$19–$25/mo):** Database size exceeds 350 MB or active concurrent connections exceed free-tier pool limits.
- **Backend Upgrade (~$7/mo):** Always-on instance needed to eliminate cold starts once daily active users exceed ~100/day.