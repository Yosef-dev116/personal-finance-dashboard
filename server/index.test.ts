import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const queryMock = vi.fn();

vi.mock("./db.js", () => ({
  pool: { query: queryMock },
}));

const { app } = await import("./index.js");

beforeEach(() => {
  queryMock.mockReset();
});

describe("POST /transactions validation", () => {
  it("rejects a non-positive amount", async () => {
    const res = await request(app)
      .post("/transactions")
      .send({ amount: 0, category: "Food", date: "2026-01-01", type: "expense" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/greater than 0/i);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("rejects a missing category", async () => {
    const res = await request(app)
      .post("/transactions")
      .send({ amount: 10, date: "2026-01-01", type: "expense" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/category/i);
  });

  it("rejects an invalid date", async () => {
    const res = await request(app)
      .post("/transactions")
      .send({ amount: 10, category: "Food", date: "not-a-date", type: "expense" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/date/i);
  });

  it("rejects an invalid type", async () => {
    const res = await request(app).post("/transactions").send({
      amount: 10,
      category: "Food",
      date: "2026-01-01",
      type: "savings",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/income.*expense/i);
  });

  it("creates a transaction on valid input", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).post("/transactions").send({
      amount: 25.5,
      category: "Groceries",
      date: "2026-01-01",
      type: "expense",
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      amount: 25.5,
      category: "Groceries",
      date: "2026-01-01",
      type: "expense",
    });
    expect(queryMock).toHaveBeenCalledTimes(1);
  });
});

describe("PUT /transactions/:id validation", () => {
  it("rejects a non-positive amount", async () => {
    const res = await request(app)
      .put("/transactions/abc")
      .send({ amount: -5, category: "Food", date: "2026-01-01", type: "expense" });

    expect(res.status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("rejects a missing category", async () => {
    const res = await request(app)
      .put("/transactions/abc")
      .send({ amount: 10, date: "2026-01-01", type: "income" });

    expect(res.status).toBe(400);
  });

  it("rejects an invalid date", async () => {
    const res = await request(app)
      .put("/transactions/abc")
      .send({ amount: 10, category: "Food", date: "nope", type: "income" });

    expect(res.status).toBe(400);
  });

  it("rejects an invalid type", async () => {
    const res = await request(app).put("/transactions/abc").send({
      amount: 10,
      category: "Food",
      date: "2026-01-01",
      type: "bogus",
    });

    expect(res.status).toBe(400);
  });

  it("updates a transaction on valid input", async () => {
    const updated = {
      id: "abc",
      amount: 40,
      category: "Rent",
      date: "2026-01-01",
      type: "expense",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    queryMock.mockResolvedValueOnce({ rows: [updated] });

    const res = await request(app).put("/transactions/abc").send({
      amount: 40,
      category: "Rent",
      date: "2026-01-01",
      type: "expense",
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updated);
  });

  it("returns 404 when the transaction does not exist", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).put("/transactions/missing").send({
      amount: 40,
      category: "Rent",
      date: "2026-01-01",
      type: "expense",
    });

    expect(res.status).toBe(404);
  });
});
