export type TransactionType = "income" | "expense";

export type SortOption = "newest" | "oldest" | "highest" | "lowest" | "category";

export interface Transaction {
  id: string;
  amount: number | string;
  category: string;
  date: string;
  type?: TransactionType | string;
  createdAt?: string;
}

export interface MonthlyReport {
  key: string;
  label: string;
  shortLabel: string;
  income: number;
  expenses: number;
  net: number;
  count: number;
  largestExpense: Transaction | null;
  highestCategory: { name: string; amount: number } | null;
}

export function getTransactionType(
  transaction: Pick<Transaction, "type"> | null | undefined,
): TransactionType {
  return transaction?.type === "income" ? "income" : "expense";
}

export function sortTransactions(
  list: Transaction[],
  sortBy: SortOption,
): Transaction[] {
  const sorted = [...list];

  switch (sortBy) {
    case "oldest":
      return sorted.sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );
    case "highest":
      return sorted.sort((a, b) => Number(b.amount) - Number(a.amount));
    case "lowest":
      return sorted.sort((a, b) => Number(a.amount) - Number(b.amount));
    case "category":
      return sorted.sort((a, b) =>
        (a.category || "").localeCompare(b.category || "", undefined, {
          sensitivity: "base",
        }),
      );
    case "newest":
    default:
      return sorted.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
  }
}

export function formatCurrency(value: number | string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(value));
}

export function formatSignedAmount(
  amount: number | string,
  type: TransactionType,
): string {
  const absolute = formatCurrency(Math.abs(Number(amount) || 0));
  return type === "income" ? `+${absolute}` : `-${absolute}`;
}

export function getNetBalanceClass(net: number): string {
  if (net > 0) return "amount-income";
  if (net < 0) return "amount-expense";
  return "amount-neutral";
}

export function formatNetBalance(net: number): string {
  const value = Number(net) || 0;
  if (value === 0) return formatCurrency(0);
  return formatSignedAmount(Math.abs(value), value > 0 ? "income" : "expense");
}

export function getMonthKey(dateString: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(dateString)) {
    return dateString.slice(0, 7);
  }

  const date = new Date(dateString);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export function formatShortMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "2-digit",
  });
}

interface MonthlyGroup {
  key: string;
  label: string;
  shortLabel: string;
  transactions: Transaction[];
  income: number;
  expenses: number;
}

export function buildMonthlyReports(transactions: Transaction[]): MonthlyReport[] {
  const groups: Record<string, MonthlyGroup> = {};

  for (const transaction of transactions) {
    const key = getMonthKey(transaction.date);
    const type = getTransactionType(transaction);
    const amount = Number(transaction.amount);

    if (!groups[key]) {
      groups[key] = {
        key,
        label: formatMonthLabel(key),
        shortLabel: formatShortMonthLabel(key),
        transactions: [],
        income: 0,
        expenses: 0,
      };
    }

    groups[key].transactions.push(transaction);

    if (type === "income") {
      groups[key].income += amount;
    } else {
      groups[key].expenses += amount;
    }
  }

  return Object.keys(groups)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => {
      const group = groups[key];
      const expensesOnly = group.transactions.filter(
        (transaction) => getTransactionType(transaction) === "expense",
      );

      const largestExpense = expensesOnly.length
        ? expensesOnly.reduce((largest, transaction) =>
            Number(transaction.amount) > Number(largest.amount)
              ? transaction
              : largest,
          )
        : null;

      const categoryTotals: Record<string, number> = {};
      for (const transaction of expensesOnly) {
        const category = transaction.category || "Other";
        categoryTotals[category] =
          (categoryTotals[category] || 0) + Number(transaction.amount);
      }

      const highestCategoryEntry = Object.entries(categoryTotals).sort(
        (a, b) => b[1] - a[1],
      )[0];
      const net = group.income - group.expenses;

      return {
        key: group.key,
        label: group.label,
        shortLabel: group.shortLabel,
        income: group.income,
        expenses: group.expenses,
        net,
        count: group.transactions.length,
        largestExpense,
        highestCategory: highestCategoryEntry
          ? {
              name: highestCategoryEntry[0],
              amount: highestCategoryEntry[1],
            }
          : null,
      };
    });
}

export function buildFinancialSummaryInsights(
  transactions: Transaction[],
): string[] {
  const count = transactions.length;

  if (!count) {
    return [
      "Your net balance is $0.00 — add income and expenses to see how you're tracking.",
      "You haven't recorded any income or expenses yet.",
      "There's no largest expense to highlight yet.",
      "No spending category stands out yet.",
      "You've recorded 0 transactions.",
    ];
  }

  let totalIncome = 0;
  let totalExpenses = 0;
  let largestExpense: Transaction | null = null;
  const categoryTotals: Record<string, number> = {};

  for (const transaction of transactions) {
    const type = getTransactionType(transaction);
    const amount = Number(transaction.amount) || 0;

    if (type === "income") {
      totalIncome += amount;
      continue;
    }

    totalExpenses += amount;

    if (!largestExpense || amount > Number(largestExpense.amount)) {
      largestExpense = transaction;
    }

    const category = transaction.category || "Other";
    categoryTotals[category] = (categoryTotals[category] || 0) + amount;
  }

  const netBalance = totalIncome - totalExpenses;

  let netInsight: string;
  if (netBalance > 0) {
    netInsight = `You're earning more than you're spending — your net balance is ${formatNetBalance(netBalance)}.`;
  } else if (netBalance < 0) {
    netInsight = `You're spending more than you're earning — your net balance is ${formatNetBalance(netBalance)}.`;
  } else {
    netInsight = "Your income and expenses are perfectly balanced right now.";
  }

  const incomeVsExpenseInsight =
    totalIncome === 0 && totalExpenses === 0
      ? "You haven't recorded any income or expenses yet."
      : `You've earned ${formatCurrency(totalIncome)} in income versus ${formatCurrency(totalExpenses)} in expenses.`;

  const largestExpenseInsight = largestExpense
    ? `Your largest expense was ${formatCurrency(Number(largestExpense.amount))} on ${
        largestExpense.category || "Other"
      }.`
    : "You haven't recorded any expenses yet.";

  const highestCategoryEntry = Object.entries(categoryTotals).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const highestCategoryInsight = highestCategoryEntry
    ? `${highestCategoryEntry[0]} is your highest expense category at ${formatCurrency(highestCategoryEntry[1])}.`
    : "No spending category stands out yet.";

  const countLabel = count === 1 ? "transaction" : "transactions";
  const countInsight = `You've recorded ${count} ${countLabel}.`;

  return [
    netInsight,
    incomeVsExpenseInsight,
    largestExpenseInsight,
    highestCategoryInsight,
    countInsight,
  ];
}
