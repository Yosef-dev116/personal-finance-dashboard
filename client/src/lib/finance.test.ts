import { describe, expect, it } from "vitest";
import {
  buildFinancialSummaryInsights,
  buildMonthlyReports,
  formatCurrency,
  formatSignedAmount,
  sortTransactions,
  type Transaction,
} from "./finance";

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "id",
    amount: 10,
    category: "Category",
    date: "2026-01-01",
    type: "expense",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("formatCurrency", () => {
  it("formats a positive number as USD", () => {
    expect(formatCurrency(42.5)).toBe("$42.50");
  });

  it("formats zero", () => {
    expect(formatCurrency(0)).toBe("$0.00");
  });

  it("formats a numeric string", () => {
    expect(formatCurrency("18")).toBe("$18.00");
  });
});

describe("formatSignedAmount", () => {
  it("prefixes income with a plus sign", () => {
    expect(formatSignedAmount(50, "income")).toBe("+$50.00");
  });

  it("prefixes expense with a minus sign", () => {
    expect(formatSignedAmount(50, "expense")).toBe("-$50.00");
  });

  it("treats negative input as its absolute value", () => {
    expect(formatSignedAmount(-50, "expense")).toBe("-$50.00");
  });
});

describe("sortTransactions", () => {
  const list = [
    tx({ id: "a", date: "2026-01-05", amount: 30, category: "Zebra" }),
    tx({ id: "b", date: "2026-01-01", amount: 10, category: "Apple" }),
    tx({ id: "c", date: "2026-01-10", amount: 20, category: "Mango" }),
  ];

  it("sorts newest first by default", () => {
    expect(sortTransactions(list, "newest").map((t) => t.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("sorts oldest first", () => {
    expect(sortTransactions(list, "oldest").map((t) => t.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("sorts by highest amount", () => {
    expect(sortTransactions(list, "highest").map((t) => t.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("sorts by lowest amount", () => {
    expect(sortTransactions(list, "lowest").map((t) => t.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("sorts by category A-Z", () => {
    expect(sortTransactions(list, "category").map((t) => t.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("does not mutate the input array", () => {
    const original = [...list];
    sortTransactions(list, "oldest");
    expect(list).toEqual(original);
  });

  it("returns an empty array for an empty list", () => {
    expect(sortTransactions([], "newest")).toEqual([]);
  });

  it("keeps a stable order for tied amounts", () => {
    const tied = [
      tx({ id: "x", amount: 10, date: "2026-01-01" }),
      tx({ id: "y", amount: 10, date: "2026-01-02" }),
    ];
    expect(sortTransactions(tied, "highest").map((t) => t.id)).toEqual([
      "x",
      "y",
    ]);
  });
});

describe("buildMonthlyReports", () => {
  it("returns an empty list for no transactions", () => {
    expect(buildMonthlyReports([])).toEqual([]);
  });

  it("groups income-only transactions with zero expenses", () => {
    const [report] = buildMonthlyReports([
      tx({ date: "2026-02-01", amount: 100, type: "income" }),
    ]);

    expect(report.income).toBe(100);
    expect(report.expenses).toBe(0);
    expect(report.net).toBe(100);
    expect(report.largestExpense).toBeNull();
    expect(report.highestCategory).toBeNull();
  });

  it("groups expense-only transactions with zero income", () => {
    const [report] = buildMonthlyReports([
      tx({ date: "2026-02-01", amount: 40, type: "expense", category: "Rent" }),
    ]);

    expect(report.income).toBe(0);
    expect(report.expenses).toBe(40);
    expect(report.net).toBe(-40);
    expect(report.largestExpense?.category).toBe("Rent");
    expect(report.highestCategory).toEqual({ name: "Rent", amount: 40 });
  });

  it("splits transactions across months, newest month first", () => {
    const reports = buildMonthlyReports([
      tx({ date: "2026-01-15", amount: 10, type: "income" }),
      tx({ date: "2026-02-15", amount: 20, type: "income" }),
    ]);

    expect(reports.map((r) => r.key)).toEqual(["2026-02", "2026-01"]);
  });

  it("picks the largest expense within a month", () => {
    const [report] = buildMonthlyReports([
      tx({ date: "2026-03-01", amount: 15, type: "expense", category: "Gas" }),
      tx({
        date: "2026-03-02",
        amount: 45,
        type: "expense",
        category: "Groceries",
      }),
    ]);

    expect(report.largestExpense?.category).toBe("Groceries");
    expect(report.count).toBe(2);
  });
});

describe("buildFinancialSummaryInsights", () => {
  it("returns placeholder insights for an empty list", () => {
    const insights = buildFinancialSummaryInsights([]);
    expect(insights).toHaveLength(5);
    expect(insights[0]).toContain("$0.00");
  });

  it("reports a positive net balance when income-only", () => {
    const insights = buildFinancialSummaryInsights([
      tx({ amount: 100, type: "income" }),
    ]);
    expect(insights[0]).toContain("earning more than you're spending");
    expect(insights[2]).toBe("You haven't recorded any expenses yet.");
  });

  it("reports a negative net balance when expense-only", () => {
    const insights = buildFinancialSummaryInsights([
      tx({ amount: 100, type: "expense", category: "Rent" }),
    ]);
    expect(insights[0]).toContain("spending more than you're earning");
    expect(insights[2]).toContain("Rent");
  });

  it("singularizes the transaction count for exactly one transaction", () => {
    const insights = buildFinancialSummaryInsights([tx({})]);
    expect(insights[4]).toBe("You've recorded 1 transaction.");
  });
});
