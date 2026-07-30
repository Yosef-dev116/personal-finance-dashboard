import { randomUUID } from "node:crypto";
import cors from "cors";
import dotenv from "dotenv";
import express, { type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import OpenAI from "openai";
import { pool } from "./db.js";

dotenv.config();

type TransactionType = "income" | "expense";

interface Transaction {
  id: string;
  amount: number;
  category: string;
  date: string;
  type: TransactionType;
  createdAt: string;
}

const ALLOWED_TYPES = new Set<TransactionType>(["income", "expense"]);

function normalizeTransaction<T extends { type?: unknown }>(
  transaction: T,
): T & { type: TransactionType } {
  return {
    ...transaction,
    type: ALLOWED_TYPES.has(transaction.type as TransactionType)
      ? (transaction.type as TransactionType)
      : "expense",
  };
}

function parseTransactionType(type: unknown): TransactionType | null {
  if (type === undefined || type === null || type === "") {
    return "expense";
  }

  if (!ALLOWED_TYPES.has(type as TransactionType)) {
    return null;
  }

  return type as TransactionType;
}

const app = express();
const port = process.env.PORT || 4000;

app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }));
app.use(express.json());

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

// /analyze is unauthenticated and calls the paid OpenAI API, so it needs
// its own abuse/cost guardrail independent of the CRUD routes.
const analyzeRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many analysis requests. Please try again later." },
});

app.get("/transactions", async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT
        id,
        amount,
        category,
        date,
        type,
        created_at AS "createdAt"
      FROM transactions
      ORDER BY date DESC;
    `);

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch transactions." });
  }
});

app.post("/transactions", async (req: Request, res: Response) => {
  const { amount, category, date, type } = req.body;
  const transactionType = parseTransactionType(type);

  if (!amount || Number(amount) <= 0) {
    return res.status(400).json({ error: "Amount must be greater than 0." });
  }

  if (!category || typeof category !== "string") {
    return res.status(400).json({ error: "Category is required." });
  }

  if (!date || Number.isNaN(Date.parse(date))) {
    return res.status(400).json({ error: "A valid date is required." });
  }

  if (!transactionType) {
    return res
      .status(400)
      .json({ error: 'Type must be either "income" or "expense".' });
  }

  const transaction: Transaction = {
    id: randomUUID(),
    amount: Number(amount),
    category: category.trim(),
    date,
    type: transactionType,
    createdAt: new Date().toISOString(),
  };

  try {
    await pool.query(
      `
      INSERT INTO transactions (
        id,
        amount,
        category,
        date,
        type,
        created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6);
    `,
      [
        transaction.id,
        transaction.amount,
        transaction.category,
        transaction.date,
        transaction.type,
        transaction.createdAt,
      ],
    );

    res.status(201).json(transaction);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to save transaction." });
  }
});

app.put("/transactions/:id", async (req: Request, res: Response) => {
  const { amount, category, date, type } = req.body;
  const transactionType = parseTransactionType(type);

  if (!amount || Number(amount) <= 0) {
    return res.status(400).json({ error: "Amount must be greater than 0." });
  }

  if (!category || typeof category !== "string") {
    return res.status(400).json({ error: "Category is required." });
  }

  if (!date || Number.isNaN(Date.parse(date))) {
    return res.status(400).json({ error: "A valid date is required." });
  }

  if (!transactionType) {
    return res
      .status(400)
      .json({ error: 'Type must be either "income" or "expense".' });
  }

  try {
    const result = await pool.query(
      `
      UPDATE transactions
      SET
        amount = $1,
        category = $2,
        date = $3,
        type = $4
      WHERE id = $5
      RETURNING
        id,
        amount,
        category,
        date,
        type,
        created_at AS "createdAt";
    `,
      [Number(amount), category.trim(), date, transactionType, req.params.id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update transaction." });
  }
});

app.delete("/transactions/:id", async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      "DELETE FROM transactions WHERE id = $1 RETURNING id;",
      [req.params.id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete transaction." });
  }
});

app.post("/analyze", analyzeRateLimit, async (req: Request, res: Response) => {
  const submittedTransactions = req.body.transactions;

  if (
    !Array.isArray(submittedTransactions) ||
    submittedTransactions.length === 0
  ) {
    return res
      .status(400)
      .json({ error: "Provide at least one transaction to analyze." });
  }

  if (!openai) {
    return res.status(500).json({
      error:
        "OPENAI_API_KEY is missing. Add it to server/.env to enable analysis.",
    });
  }

  try {
    const normalized = submittedTransactions.map(normalizeTransaction);

    const totalIncome = normalized.reduce((sum: number, transaction) => {
      return transaction.type === "income"
        ? sum + Number(transaction.amount || 0)
        : sum;
    }, 0);

    const totalExpenses = normalized.reduce((sum: number, transaction) => {
      return transaction.type === "expense"
        ? sum + Number(transaction.amount || 0)
        : sum;
    }, 0);

    const netBalance = totalIncome - totalExpenses;

    const expenseCategorySummary = normalized
      .filter((transaction) => transaction.type === "expense")
      .reduce((summary: Record<string, number>, transaction) => {
        const key = transaction.category || "Other";
        summary[key] = (summary[key] || 0) + Number(transaction.amount || 0);
        return summary;
      }, {});

    const incomeCategorySummary = normalized
      .filter((transaction) => transaction.type === "income")
      .reduce((summary: Record<string, number>, transaction) => {
        const key = transaction.category || "Other";
        summary[key] = (summary[key] || 0) + Number(transaction.amount || 0);
        return summary;
      }, {});

    const prompt = [
      "You are a practical personal finance coach.",
      "Review the user's income and expense history and provide concise, useful advice.",
      "Give:",
      "1. A one-sentence overview",
      "2. Three actionable recommendations",
      "3. One spending or income pattern worth watching",
      `Total income: ${totalIncome.toFixed(2)}`,
      `Total expenses: ${totalExpenses.toFixed(2)}`,
      `Net balance: ${netBalance.toFixed(2)}`,
      `Income category summary: ${JSON.stringify(incomeCategorySummary)}`,
      `Expense category summary: ${JSON.stringify(expenseCategorySummary)}`,
      `Transactions (include type): ${JSON.stringify(normalized)}`,
    ].join("\n");

    const response = await openai.responses.create({
      model: "gpt-4.1-mini",
      input: prompt,
    });

    res.json({
      advice: response.output_text || "No advice was generated.",
    });
  } catch (error) {
    console.error("OpenAI analysis failed:", error);
    res.status(500).json({ error: "Failed to analyze finances." });
  }
});

const isMainModule =
  process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMainModule) {
  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

export { app };
