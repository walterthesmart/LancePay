import { describe, it, expect } from "vitest";
import {
    parseFilters,
    applyFilters,
    ExportFilters,
} from "@/app/api/transactions/export/route";

// ---------------------------------------------------------------------------
// parseFilters
// ---------------------------------------------------------------------------
describe("parseFilters", () => {
    it("returns empty filters when no params are set", () => {
        const params = new URLSearchParams();
        const filters = parseFilters(params);

        expect(filters.startDate).toBeUndefined();
        expect(filters.endDate).toBeUndefined();
        expect(filters.types).toBeUndefined();
        expect(filters.statuses).toBeUndefined();
        expect(filters.minAmount).toBeUndefined();
        expect(filters.maxAmount).toBeUndefined();
        expect(filters.currencies).toBeUndefined();
    });

    it("parses custom date range", () => {
        const params = new URLSearchParams({
            startDate: "2025-01-01",
            endDate: "2025-12-31",
        });
        const filters = parseFilters(params);

        expect(filters.startDate).toEqual(new Date("2025-01-01"));
        expect(filters.endDate).toEqual(new Date("2025-12-31"));
    });

    it("ignores invalid dates", () => {
        const params = new URLSearchParams({
            startDate: "not-a-date",
            endDate: "also-bad",
        });
        const filters = parseFilters(params);

        expect(filters.startDate).toBeUndefined();
        expect(filters.endDate).toBeUndefined();
    });

    it("parses comma-separated types", () => {
        const params = new URLSearchParams({ type: "payment,withdrawal,refund" });
        const filters = parseFilters(params);

        expect(filters.types).toEqual(["payment", "withdrawal", "refund"]);
    });

    it("trims whitespace from type values", () => {
        const params = new URLSearchParams({ type: " payment , withdrawal " });
        const filters = parseFilters(params);

        expect(filters.types).toEqual(["payment", "withdrawal"]);
    });

    it("parses comma-separated statuses", () => {
        const params = new URLSearchParams({ status: "completed,failed" });
        const filters = parseFilters(params);

        expect(filters.statuses).toEqual(["completed", "failed"]);
    });

    it("parses amount range", () => {
        const params = new URLSearchParams({
            minAmount: "100",
            maxAmount: "5000",
        });
        const filters = parseFilters(params);

        expect(filters.minAmount).toBe(100);
        expect(filters.maxAmount).toBe(5000);
    });

    it("ignores non-numeric amounts", () => {
        const params = new URLSearchParams({
            minAmount: "abc",
            maxAmount: "xyz",
        });
        const filters = parseFilters(params);

        expect(filters.minAmount).toBeUndefined();
        expect(filters.maxAmount).toBeUndefined();
    });

    it("parses comma-separated currencies", () => {
        const params = new URLSearchParams({ currency: "USDC,XLM" });
        const filters = parseFilters(params);

        expect(filters.currencies).toEqual(["USDC", "XLM"]);
    });

    it("handles a fully-specified query", () => {
        const params = new URLSearchParams({
            startDate: "2025-06-01",
            endDate: "2025-06-30",
            type: "payment",
            status: "completed",
            minAmount: "50",
            maxAmount: "1000",
            currency: "USDC",
        });
        const filters = parseFilters(params);

        expect(filters.startDate).toEqual(new Date("2025-06-01"));
        expect(filters.endDate).toEqual(new Date("2025-06-30"));
        expect(filters.types).toEqual(["payment"]);
        expect(filters.statuses).toEqual(["completed"]);
        expect(filters.minAmount).toBe(50);
        expect(filters.maxAmount).toBe(1000);
        expect(filters.currencies).toEqual(["USDC"]);
    });
});

// ---------------------------------------------------------------------------
// applyFilters
// ---------------------------------------------------------------------------
describe("applyFilters", () => {
    const makeTx = (overrides: Partial<{
        type: string;
        status: string;
        amount: number;
        currency: string;
    }> = {}) => ({
        date: new Date("2025-06-15"),
        hash: "abc123",
        type: overrides.type ?? "payment",
        amount: overrides.amount ?? 500,
        currency: overrides.currency ?? "USDC",
        isIncoming: true,
        description: "Test tx",
        clientName: "",
        invoiceNumber: "",
        status: overrides.status ?? "completed",
    });

    it("returns all transactions when no filters are active", () => {
        const txs = [makeTx(), makeTx({ type: "withdrawal" })];
        const result = applyFilters(txs, {});

        expect(result).toHaveLength(2);
    });

    it("filters by transaction type", () => {
        const txs = [
            makeTx({ type: "payment" }),
            makeTx({ type: "withdrawal" }),
            makeTx({ type: "refund" }),
        ];
        const result = applyFilters(txs, { types: ["payment", "refund"] });

        expect(result).toHaveLength(2);
        expect(result.map((t) => t.type)).toEqual(["payment", "refund"]);
    });

    it("filters by status", () => {
        const txs = [
            makeTx({ status: "completed" }),
            makeTx({ status: "failed" }),
            makeTx({ status: "pending" }),
        ];
        const result = applyFilters(txs, { statuses: ["completed"] });

        expect(result).toHaveLength(1);
        expect(result[0].status).toBe("completed");
    });

    it("filters by minimum amount", () => {
        const txs = [
            makeTx({ amount: 50 }),
            makeTx({ amount: 200 }),
            makeTx({ amount: 1000 }),
        ];
        const result = applyFilters(txs, { minAmount: 100 });

        expect(result).toHaveLength(2);
    });

    it("filters by maximum amount", () => {
        const txs = [
            makeTx({ amount: 50 }),
            makeTx({ amount: 200 }),
            makeTx({ amount: 1000 }),
        ];
        const result = applyFilters(txs, { maxAmount: 200 });

        expect(result).toHaveLength(2);
    });

    it("filters by amount range (min + max)", () => {
        const txs = [
            makeTx({ amount: 50 }),
            makeTx({ amount: 200 }),
            makeTx({ amount: 1000 }),
        ];
        const result = applyFilters(txs, { minAmount: 100, maxAmount: 500 });

        expect(result).toHaveLength(1);
        expect(result[0].amount).toBe(200);
    });

    it("filters by currency", () => {
        const txs = [
            makeTx({ currency: "USDC" }),
            makeTx({ currency: "XLM" }),
            makeTx({ currency: "USDC" }),
        ];
        const result = applyFilters(txs, { currencies: ["XLM"] });

        expect(result).toHaveLength(1);
        expect(result[0].currency).toBe("XLM");
    });

    it("combines multiple filters", () => {
        const txs = [
            makeTx({ type: "payment", status: "completed", amount: 500, currency: "USDC" }),
            makeTx({ type: "withdrawal", status: "completed", amount: 300, currency: "USDC" }),
            makeTx({ type: "payment", status: "failed", amount: 500, currency: "USDC" }),
            makeTx({ type: "payment", status: "completed", amount: 50, currency: "XLM" }),
        ];

        const result = applyFilters(txs, {
            types: ["payment"],
            statuses: ["completed"],
            minAmount: 100,
            currencies: ["USDC"],
        });

        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
            type: "payment",
            status: "completed",
            amount: 500,
            currency: "USDC",
        });
    });

    it("returns empty array when nothing matches", () => {
        const txs = [makeTx({ type: "payment" })];
        const result = applyFilters(txs, { types: ["withdrawal"] });

        expect(result).toHaveLength(0);
    });
});
