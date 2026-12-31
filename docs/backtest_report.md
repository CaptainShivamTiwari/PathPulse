# PathPulse ETL, Market Momentum & Backtest Report

## 1. Dataset Coverage & Methodology

- **Manifest Sources:** 44
- **Graph Entities:** 100 nodes, 223 edges, 67 ROI profiles, 162 demand history rows
- **Scored Graduate Roles:** 27 (`green`: 12, `orange`: 13, `red`: 2)
- **Mean / Max Holdout MAPE:** 4.99% / 9.49%
- **Provenance Mock Flag (`any is_mock`):** `false`

### Methodology Note
- **Market Momentum (`v1.0`):** Deterministic weighted composite `0.30*G + 0.25*C + 0.20*S + 0.15*A + 0.10*D` with `[-10%, +25%]` 3-year demand CAGR normalization, `green` guardrail (`momentum >= 70.0` and `G >= 55.0`), and mandatory `pivot_node_ids` for `red` (`< 45.0`) roles.
- **Demand Forecasting (`ridge_linear_v1`):** Ridge Regression (`alpha = 1.0`) fit on centered annual periods (`2020–2025`, `n = 6`), evaluated via strict time-ordered 2-year holdout backtest (`2024–2025`) before refitting on all 6 years for 1–3 year projections (`2026–2028`) with Student-*t* 95% prediction intervals.
- **Data Anchors & Estimation Disclosure:** All curated records reference canonical public authorities registered in `pipeline/raw/sources_manifest.json` (NCERT/CBSE, NTA JEE/CUET, NIMCET, GATE, State CETs, AICTE, UGC, NIRF, IITM BS DS, NCS India, Stack Overflow Survey, GitHub Octoverse, WEF Future of Jobs, and official docs). Indexed 2020–2025 demand series (`index_base_100`) and fresher INR P25/Med/P75 bands are curated composite estimates anchored to these published reports rather than verbatim raw government CSV tables.

## 2. Market Momentum v1.0 Scores

| Node ID | Score | Tier | G | C | S | A | D | Pivot Targets | is_mock |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :---: |
| `role_ai_ml_engineer` | 83.03 | `green` (High Growth & Resilient) | 76.46 | 84.98 | 76.74 | 90.00 | 100.00 | — | `false` |
| `role_genai_llm_engineer` | 81.63 | `green` (High Growth & Resilient) | 70.04 | 82.88 | 80.86 | 91.50 | 100.00 | — | `false` |
| `role_mlops_engineer` | 81.33 | `green` (High Growth & Resilient) | 73.66 | 85.65 | 71.61 | 90.00 | 100.00 | — | `false` |
| `role_vlsi_verification_engineer` | 76.52 | `green` (High Growth & Resilient) | 60.72 | 82.94 | 68.87 | 92.00 | 100.00 | — | `false` |
| `role_devsecops_engineer` | 75.67 | `green` (High Growth & Resilient) | 63.61 | 83.28 | 60.60 | 91.00 | 100.00 | — | `false` |
| `role_sre_platform_engineer` | 75.35 | `green` (High Growth & Resilient) | 62.54 | 82.17 | 63.50 | 89.00 | 100.00 | — | `false` |
| `role_data_engineer` | 75.25 | `green` (High Growth & Resilient) | 65.89 | 83.47 | 58.60 | 86.00 | 100.00 | — | `false` |
| `role_cybersecurity_analyst` | 75.07 | `green` (High Growth & Resilient) | 65.83 | 83.65 | 53.81 | 91.00 | 100.00 | — | `false` |
| `role_devops_cloud_engineer` | 74.79 | `green` (High Growth & Resilient) | 64.12 | 83.12 | 58.60 | 87.00 | 100.00 | — | `false` |
| `role_embedded_vlsi_engineer` | 74.11 | `green` (High Growth & Resilient) | 60.64 | 82.20 | 59.34 | 90.00 | 100.00 | — | `false` |
| `role_data_scientist` | 71.78 | `green` (High Growth & Resilient) | 60.79 | 76.72 | 58.04 | 85.00 | 100.00 | — | `false` |
| `role_backend_engineer` | 70.56 | `green` (High Growth & Resilient) | 60.05 | 73.33 | 59.55 | 82.00 | 100.00 | — | `false` |
| `role_analytics_engineer` | 69.74 | `orange` (Volatile / Skill-Dependent) | 59.25 | 73.23 | 55.29 | 84.00 | 100.00 | — | `false` |
| `role_fullstack_developer` | 68.26 | `orange` (Volatile / Skill-Dependent) | 58.86 | 70.94 | 54.71 | 79.50 | 100.00 | — | `false` |
| `role_embedded_firmware_iot` | 65.43 | `orange` (Volatile / Skill-Dependent) | 52.24 | 66.37 | 51.31 | 86.00 | 100.00 | — | `false` |
| `role_risk_quantitative_analyst` | 64.97 | `orange` (Volatile / Skill-Dependent) | 50.55 | 61.79 | 59.55 | 83.00 | 100.00 | — | `false` |
| `role_product_analyst` | 60.85 | `orange` (Volatile / Skill-Dependent) | 50.72 | 57.63 | 46.53 | 79.50 | 100.00 | — | `false` |
| `role_performance_test_engineer` | 59.16 | `orange` (Volatile / Skill-Dependent) | 48.69 | 56.08 | 47.18 | 74.00 | 100.00 | role_sre_platform_engineer | `false` |
| `role_mobile_developer` | 58.06 | `orange` (Volatile / Skill-Dependent) | 48.18 | 54.71 | 43.41 | 75.00 | 100.00 | — | `false` |
| `role_supply_chain_analyst` | 57.99 | `orange` (Volatile / Skill-Dependent) | 46.55 | 54.09 | 45.90 | 75.50 | 100.00 | — | `false` |
| `role_qa_automation_engineer` | 57.44 | `orange` (Volatile / Skill-Dependent) | 49.13 | 55.51 | 39.36 | 73.00 | 100.00 | — | `false` |
| `role_bi_developer` | 54.71 | `orange` (Volatile / Skill-Dependent) | 45.37 | 51.25 | 36.68 | 73.00 | 100.00 | role_data_engineer | `false` |
| `role_frontend_engineer` | 54.57 | `orange` (Volatile / Skill-Dependent) | 46.40 | 48.67 | 42.53 | 66.50 | 100.00 | — | `false` |
| `role_data_analyst` | 51.51 | `orange` (Volatile / Skill-Dependent) | 41.39 | 47.44 | 34.77 | 78.50 | 85.00 | — | `false` |
| `role_cloud_support_engineer` | 51.17 | `orange` (Volatile / Skill-Dependent) | 44.39 | 47.83 | 31.10 | 64.50 | 100.00 | role_devops_cloud_engineer | `false` |
| `role_legacy_sysadmin_l1` | 21.50 | `red` (Contracting / Pivot Recommended) | 9.43 | 12.55 | 8.56 | 25.50 | 100.00 | role_cloud_support_engineer, role_sre_platform_engineer | `false` |
| `role_manual_qa_tester` | 21.28 | `red` (Contracting / Pivot Recommended) | 7.73 | 11.63 | 9.29 | 28.00 | 100.00 | role_qa_automation_engineer, role_data_analyst | `false` |

## 3. Time-Series Holdout Backtest & 3-Year Ridge Forecast

| Node ID | Model | n | Holdout MAPE | RMSE | MAE | 2026 Forecast (95% CI) | 2028 Forecast (95% CI) |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `role_ai_ml_engineer` | `ridge_linear_v1` | 6 | 9.49% | 21.64 | 21.00 | 252.25 [235.14..269.36] | 303.06 [281.76..324.37] |
| `role_analytics_engineer` | `ridge_linear_v1` | 6 | 5.36% | 9.16 | 9.00 | 186.01 [179.17..192.85] | 214.25 [205.73..222.77] |
| `role_backend_engineer` | `ridge_linear_v1` | 6 | 5.75% | 9.98 | 9.75 | 187.91 [180.49..195.32] | 216.85 [207.62..226.08] |
| `role_bi_developer` | `ridge_linear_v1` | 6 | 2.44% | 3.32 | 3.25 | 142.36 [139.15..145.57] | 156.09 [152.09..160.09] |
| `role_cloud_support_engineer` | `ridge_linear_v1` | 6 | 2.29% | 3.07 | 3.00 | 139.45 [136.45..142.46] | 152.24 [148.50..155.98] |
| `role_cybersecurity_analyst` | `ridge_linear_v1` | 6 | 6.98% | 13.34 | 13.00 | 208.74 [198.74..218.74] | 244.68 [232.23..257.14] |
| `role_data_analyst` | `ridge_linear_v1` | 6 | 0.53% | 0.79 | 0.70 | 140.46 [133.00..147.91] | 152.96 [143.67..162.25] |
| `role_data_engineer` | `ridge_linear_v1` | 6 | 6.61% | 12.78 | 12.50 | 212.69 [203.22..222.16] | 249.80 [238.00..261.59] |
| `role_data_scientist` | `ridge_linear_v1` | 6 | 5.62% | 10.01 | 9.75 | 192.50 [184.92..200.07] | 222.87 [213.44..232.31] |
| `role_devops_cloud_engineer` | `ridge_linear_v1` | 6 | 6.44% | 12.02 | 11.75 | 203.97 [195.07..212.88] | 238.24 [227.15..249.33] |
| `role_devsecops_engineer` | `ridge_linear_v1` | 6 | 5.74% | 10.70 | 10.50 | 205.15 [196.91..213.39] | 239.66 [229.40..249.92] |
| `role_embedded_firmware_iot` | `ridge_linear_v1` | 6 | 4.21% | 6.36 | 6.25 | 161.23 [156.44..166.01] | 181.31 [175.35..187.27] |
| `role_embedded_vlsi_engineer` | `ridge_linear_v1` | 6 | 5.86% | 10.26 | 10.00 | 188.90 [181.17..196.63] | 218.23 [208.60..227.85] |
| `role_frontend_engineer` | `ridge_linear_v1` | 6 | 1.42% | 2.02 | 2.00 | 152.30 [146.58..158.02] | 168.95 [161.83..176.07] |
| `role_fullstack_developer` | `ridge_linear_v1` | 6 | 5.42% | 9.20 | 9.00 | 183.42 [176.56..190.28] | 210.86 [202.31..219.40] |
| `role_genai_llm_engineer` | `ridge_linear_v1` | 6 | 7.19% | 15.10 | 14.75 | 232.69 [221.41..243.98] | 276.42 [262.36..290.48] |
| `role_legacy_sysadmin_l1` | `ridge_linear_v1` | 6 | 4.96% | 3.86 | 3.75 | 69.74 [66.71..72.77] | 59.68 [55.91..63.46] |
| `role_manual_qa_tester` | `ridge_linear_v1` | 6 | 7.01% | 5.39 | 5.25 | 68.98 [64.44..73.53] | 58.50 [52.83..64.16] |
| `role_mlops_engineer` | `ridge_linear_v1` | 6 | 8.73% | 19.02 | 18.50 | 240.75 [226.06..255.44] | 287.56 [269.27..305.86] |
| `role_mobile_developer` | `ridge_linear_v1` | 6 | 2.85% | 4.08 | 4.00 | 151.08 [147.24..154.92] | 167.64 [162.86..172.43] |
| `role_performance_test_engineer` | `ridge_linear_v1` | 6 | 3.58% | 5.09 | 5.00 | 150.26 [146.40..154.11] | 166.69 [161.89..171.49] |
| `role_product_analyst` | `ridge_linear_v1` | 6 | 3.79% | 5.63 | 5.50 | 157.10 [152.69..161.51] | 175.77 [170.28..181.26] |
| `role_qa_automation_engineer` | `ridge_linear_v1` | 6 | 3.94% | 5.64 | 5.50 | 149.92 [145.70..154.15] | 166.36 [161.09..171.62] |
| `role_risk_quantitative_analyst` | `ridge_linear_v1` | 6 | 4.00% | 5.86 | 5.75 | 155.41 [151.04..159.79] | 173.60 [168.15..179.06] |
| `role_sre_platform_engineer` | `ridge_linear_v1` | 6 | 5.72% | 10.43 | 10.25 | 200.54 [192.68..208.39] | 233.51 [223.73..243.29] |
| `role_supply_chain_analyst` | `ridge_linear_v1` | 6 | 3.17% | 4.35 | 4.25 | 143.25 [139.85..146.65] | 157.44 [153.21..161.67] |
| `role_vlsi_verification_engineer` | `ridge_linear_v1` | 6 | 5.67% | 9.92 | 9.75 | 191.17 [183.74..198.59] | 221.17 [211.92..230.42] |
