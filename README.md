# Restock Radar

A daily operations report for a small online brand. It joins sales, stock and ad files from Amazon, TikTok Shop, Faire and Shopify, predicts demand, says what to reorder, flags wasted ad spend, and writes a short morning brief in English and Chinese.

![Dashboard](docs/dashboard.png)

The brand and all data are made up. The channel files use invented formats that differ from each other the way real exports do.

## How it works

1. **Load and clean** (`src/load.ts`). Each channel has its own columns, date style and money style. Bad rows are kept in a table for review, never dropped silently.
2. **Report with SQL** (`sql/`). Weekly sales, week-over-week change, product ranking, ad results and missing days.
3. **Forecast** (`src/forecast.ts`). Tests four methods on past sales and uses the one that missed by the least.
4. **Advise** (`src/analyze.ts`). Finds products that will run out, how much to order, ads that lose money, ads for products that cannot be sold, and sudden sales drops.
5. **Write the brief** (`src/brief.ts`). An AI model (Anthropic or OpenAI) combines the facts into a few sentences. Code then checks the text against the facts.
6. **Automate** (`n8n/morning-brief.json`). An n8n workflow runs the report every morning and prepares the email.

## Why the AI cannot make up numbers

The code works out every number. The AI only writes sentences, and each sentence must list the facts it used. A draft is rejected if it:

- has a number, date, product or channel that is not in the facts it lists
- leaves out an urgent fact
- names a fact that does not exist

Facts the AI chose to skip are listed under the brief by code.

The AI gets one chance to fix a rejected draft. After that, a plain template is used. The check cannot catch everything: a sentence could still use a right number in a wrong way, so a person should read the brief.

Orders are only saved when a person clicks Approve. They go to a CSV file. Nothing is sent to a supplier.

## Run it

Needs Node.js 22.18 or newer.

```bash
npm install
npm start
```

Open http://127.0.0.1:5052. This works without an API key and uses the template brief.

To have AI write the brief, copy `.env.example` to `.env`, add a key, and restart.

| Command | What it does |
| --- | --- |
| `npm run report` | Runs the report and prints the brief |
| `npm run test-forecast` | Compares the forecasting methods |
| `npm run test-ai` | Writes 10 AI briefs and counts how many pass the check |
| `npm test` | Runs the tests |
| `npm run make-data` | Rebuilds the sample data |

### n8n

1. Start the dashboard with `npm start`.
2. In another terminal, run `npx n8n` and open the address it shows.
3. Create a workflow, choose **Import from File**, and pick `n8n/morning-brief.json`.
4. Click **Execute workflow** to try it.
5. To get the email, open **Save as Gmail draft**, connect your Google account, and enable the step. Then activate the workflow.

## Forecast results

Average miss per product when predicting 42 days of sales:

| Method | All 8 periods | Older 5 | Newest 3 |
| --- | --- | --- | --- |
| Last 28 days | 24% | 19% | 30% |
| Last 56 days | 24% | 19% | 31% |
| Smoothing | 20% | 14% | 29% |
| **Last year's pattern** (used) | **15%** | 16% | **13%** |

The first version chose the method using the older, calmer periods only. It picked smoothing, which then missed the holiday rush by 29%. The choice now uses every period, so there is no untouched period left to test on.

The sample data repeats the same seasons each year, which helps the winning method. Real sales would be harder to predict.

## AI brief results

The AI wrote the same day's brief 10 times in each round:

| Round | Passed first try | Passed second try | Used the template |
| --- | --- | --- | --- |
| 1. First version | 9 | 1 | 0 |
| 2. After fixing what the check could not see | 4 | 4 | 2 |
| 3. After fixing the headline rule and length limit | 8 | 2 | 0 |

Round 1 looked best, but reading the briefs showed two problems the check cannot see. The AI skipped some facts without saying so, and it turned "consider pausing" into "pause". Now the code lists skipped facts under the brief, and the instructions tell the AI to keep suggestions as suggestions. In rounds 2 and 3, no brief ordered an ad to be paused.

All 10 briefs from round 3 are in `docs/ai-briefs.json`. They all describe one sample day, so other days still need testing.

## Limits

- It reads files. It does not connect to Amazon, TikTok Shop, Faire, Shopify or an ERP yet.
- Days missing from a file count as days without sales, which lowers the forecast a little. So does a listing that was down.
- It needs about 20 months of sales history.
- Channel fees, costs and the 28-day delivery time are made-up settings in `data/settings.json`.
- The Gmail step and the OpenAI option have not been tested with real accounts.
- The Chinese text should be reviewed by a fluent speaker.
