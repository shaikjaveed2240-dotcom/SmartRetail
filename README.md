# SmartRetail AI – Promotion & Inventory Planner

An enterprise retail decision-support platform that aligns **customer segmentation**, **ML demand forecasting**, **product affinity mining**, **inventory risk detection**, and **constraint-verified promotion optimization**.

## Architecture

- **Frontend**: React 19, Vite, Tailwind CSS v4, React Router, Recharts, Axios, PapaParse, Lucide Icons
- **Backend**: Node.js + Express (`server.ts`) with Firebase Admin ID token verification
- **Database**: Cloud SQL for PostgreSQL + Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`)
- **Machine Learning Engine (`src/ml/`)**:
  - **Customer Segmentation (`kmeans.ts`)**: K-Means++ clustering with Z-score feature scaling (Recency, Frequency, Monetary, AOV, Discount Usage, Category Preference) and Silhouette Score evaluation.
  - **Demand Forecasting (`randomForest.ts`)**: Chronological 80/20 train/test Random Forest Regression (lagged demand, rolling averages, seasonality, pricing, promotional activity) evaluated with MAE, RMSE, and R², with an explicit moving-average baseline fallback when historical data is insufficient.
  - **Product Affinity (`apriori.ts`)**: Apriori frequent itemset & association rule mining over real transaction baskets (`Support`, `Confidence`, `Lift`).
  - **Promotion Optimization Engine (`optimizer.ts`)**: Weighted scoring (`0.30 * Customer Preference + 0.25 * Demand Opportunity + 0.25 * Inventory Suitability + 0.20 * Profitability`) evaluating 5%–25% discount tiers against minimum profit margin and available inventory constraints.

## Environment Variables

Configure via `.env` or AI Studio Secrets:
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` (runtime database connection)
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (Drizzle schema migrations)
- `GEMINI_API_KEY`, `APP_URL`

## Scripts

```bash
npm install
npm run dev      # Starts Express + Vite full-stack app on port 3000
npm run build    # Builds Vite production frontend
npm run lint     # Runs TypeScript type checking
```

## Synthetic Sample Data Notice

Upon first authenticated launch into an empty database, `src/services/seedService.ts` seeds a clearly labeled synthetic retail dataset (`is_synthetic = true`) containing 220 customers, 54 products across 6 categories, 1,250 transactions, inventory records, and 12 historical promotions, then runs the K-Means, Random Forest, Apriori, and Promotion Optimizer pipelines. Users can upload custom CSV datasets or reset the synthetic demo dataset at any time under **Data Management**.
