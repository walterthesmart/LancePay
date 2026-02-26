"use client";

import { useState, useCallback } from "react";

/** Transaction type options matching the Stellar + internal model. */
const TRANSACTION_TYPES = [
    { value: "payment", label: "Payment" },
    { value: "withdrawal", label: "Withdrawal" },
    { value: "advance_disbursement", label: "Advance Disbursement" },
    { value: "advance_repayment", label: "Advance Repayment" },
    { value: "escrow_deposit", label: "Escrow Deposit" },
    { value: "escrow_release", label: "Escrow Release" },
    { value: "refund", label: "Refund" },
    { value: "fee", label: "Fee" },
    { value: "transfer", label: "Transfer" },
] as const;

/** Status options. */
const STATUS_OPTIONS = [
    { value: "completed", label: "Completed" },
    { value: "pending", label: "Pending" },
    { value: "failed", label: "Failed" },
    { value: "cancelled", label: "Cancelled" },
] as const;

/** Currency options. */
const CURRENCY_OPTIONS = [
    { value: "USDC", label: "USDC" },
    { value: "XLM", label: "XLM" },
] as const;

/** Format options. */
const FORMAT_OPTIONS = [
    { value: "csv", label: "CSV (Excel)" },
    { value: "pdf", label: "PDF (Printable)" },
    { value: "json", label: "JSON (Developers)" },
] as const;

export interface ExportFilterState {
    startDate: string;
    endDate: string;
    types: string[];
    statuses: string[];
    minAmount: string;
    maxAmount: string;
    currencies: string[];
    format: string;
    includeMetadata: boolean;
}

const DEFAULT_FILTERS: ExportFilterState = {
    startDate: "",
    endDate: "",
    types: [],
    statuses: [],
    minAmount: "",
    maxAmount: "",
    currencies: [],
    format: "csv",
    includeMetadata: false,
};

interface ExportFilterModalProps {
    /** Whether the modal is currently visible. */
    open: boolean;
    /** Callback to close the modal. */
    onClose: () => void;
}

export function ExportFilterModal({ open, onClose }: ExportFilterModalProps) {
    const [filters, setFilters] = useState<ExportFilterState>({ ...DEFAULT_FILTERS });
    const [isExporting, setIsExporting] = useState(false);

    const toggleArrayValue = useCallback(
        (key: "types" | "statuses" | "currencies", value: string) => {
            setFilters((prev) => {
                const current = prev[key];
                return {
                    ...prev,
                    [key]: current.includes(value)
                        ? current.filter((v) => v !== value)
                        : [...current, value],
                };
            });
        },
        [],
    );

    const resetFilters = useCallback(() => {
        setFilters({ ...DEFAULT_FILTERS });
    }, []);

    const exportTransactions = useCallback(async () => {
        setIsExporting(true);
        try {
            const params = new URLSearchParams();
            if (filters.startDate) params.set("startDate", filters.startDate);
            if (filters.endDate) params.set("endDate", filters.endDate);
            if (filters.types.length) params.set("type", filters.types.join(","));
            if (filters.statuses.length)
                params.set("status", filters.statuses.join(","));
            if (filters.minAmount) params.set("minAmount", filters.minAmount);
            if (filters.maxAmount) params.set("maxAmount", filters.maxAmount);
            if (filters.currencies.length)
                params.set("currency", filters.currencies.join(","));
            params.set("format", filters.format);
            if (filters.includeMetadata) params.set("includeMetadata", "true");

            window.location.href = `/api/transactions/export?${params.toString()}`;
        } finally {
            setIsExporting(false);
        }
    }, [filters]);

    if (!open) return null;

    return (
        <div
            id="export-filter-overlay"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
            onClick={(e) => {
                if ((e.target as HTMLElement).id === "export-filter-overlay") onClose();
            }}
        >
            <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-gray-900 max-h-[90vh] overflow-y-auto">
                {/* Modal header */}
                <div className="mb-6 flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                        Export Transactions
                    </h3>
                    <button
                        id="export-filter-close"
                        onClick={onClose}
                        className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                {/* Date range */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Date Range
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label
                                htmlFor="export-start-date"
                                className="mb-1 block text-xs text-gray-500 dark:text-gray-400"
                            >
                                Start Date
                            </label>
                            <input
                                id="export-start-date"
                                type="date"
                                value={filters.startDate}
                                onChange={(e) =>
                                    setFilters({ ...filters, startDate: e.target.value })
                                }
                                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="export-end-date"
                                className="mb-1 block text-xs text-gray-500 dark:text-gray-400"
                            >
                                End Date
                            </label>
                            <input
                                id="export-end-date"
                                type="date"
                                value={filters.endDate}
                                onChange={(e) =>
                                    setFilters({ ...filters, endDate: e.target.value })
                                }
                                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                            />
                        </div>
                    </div>
                </fieldset>

                {/* Transaction types */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Transaction Types
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {TRANSACTION_TYPES.map(({ value, label }) => (
                            <button
                                key={value}
                                type="button"
                                id={`export-type-${value}`}
                                onClick={() => toggleArrayValue("types", value)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filters.types.includes(value)
                                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
                                        : "border-gray-300 bg-white text-gray-600 hover:border-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </fieldset>

                {/* Status */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Status
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {STATUS_OPTIONS.map(({ value, label }) => (
                            <button
                                key={value}
                                type="button"
                                id={`export-status-${value}`}
                                onClick={() => toggleArrayValue("statuses", value)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filters.statuses.includes(value)
                                        ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                        : "border-gray-300 bg-white text-gray-600 hover:border-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </fieldset>

                {/* Amount range */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Amount Range (USDC)
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                        <input
                            id="export-min-amount"
                            type="number"
                            min="0"
                            step="0.01"
                            value={filters.minAmount}
                            onChange={(e) =>
                                setFilters({ ...filters, minAmount: e.target.value })
                            }
                            placeholder="Min"
                            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                        <input
                            id="export-max-amount"
                            type="number"
                            min="0"
                            step="0.01"
                            value={filters.maxAmount}
                            onChange={(e) =>
                                setFilters({ ...filters, maxAmount: e.target.value })
                            }
                            placeholder="Max"
                            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                    </div>
                </fieldset>

                {/* Currency */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Currency
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {CURRENCY_OPTIONS.map(({ value, label }) => (
                            <button
                                key={value}
                                type="button"
                                id={`export-currency-${value}`}
                                onClick={() => toggleArrayValue("currencies", value)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filters.currencies.includes(value)
                                        ? "border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                                        : "border-gray-300 bg-white text-gray-600 hover:border-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </fieldset>

                {/* Format */}
                <fieldset className="mb-5">
                    <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                        Export Format
                    </legend>
                    <select
                        id="export-format"
                        value={filters.format}
                        onChange={(e) =>
                            setFilters({ ...filters, format: e.target.value })
                        }
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    >
                        {FORMAT_OPTIONS.map(({ value, label }) => (
                            <option key={value} value={value}>
                                {label}
                            </option>
                        ))}
                    </select>
                </fieldset>

                {/* Include metadata */}
                <label
                    htmlFor="export-include-metadata"
                    className="mb-6 flex cursor-pointer items-center gap-2"
                >
                    <input
                        id="export-include-metadata"
                        type="checkbox"
                        checked={filters.includeMetadata}
                        onChange={(e) =>
                            setFilters({ ...filters, includeMetadata: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                        Include full transaction metadata (addresses, memos)
                    </span>
                </label>

                {/* Action buttons */}
                <div className="flex gap-3">
                    <button
                        id="export-reset-filters"
                        type="button"
                        onClick={resetFilters}
                        className="flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
                    >
                        Reset
                    </button>
                    <button
                        id="export-submit"
                        type="button"
                        onClick={exportTransactions}
                        disabled={isExporting}
                        className="flex-[2] rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isExporting ? "Exporting…" : `Export ${filters.format.toUpperCase()}`}
                    </button>
                </div>
            </div>
        </div>
    );
}
