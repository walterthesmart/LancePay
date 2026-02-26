import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyAuthToken } from "@/lib/auth";
import {
  fetchFullTransactionHistory,
  streamFullTransactionHistory,
} from "@/lib/stellar";
import { TransactionHistoryPDF } from "@/lib/transaction-pdf";
import { pdf } from "@react-pdf/renderer";
import React from "react";
import { logger } from "@/lib/logger";

// --- Types ---

/**
 * Filters parsed from the incoming request query parameters.
 */
export interface ExportFilters {
  startDate?: Date;
  endDate?: Date;
  types?: string[];
  statuses?: string[];
  minAmount?: number;
  maxAmount?: number;
  currencies?: string[];
}

/**
 * Shape of a merged (Stellar + internal) transaction after enrichment.
 */
interface MergedTransaction {
  date: Date;
  hash: string;
  type: string;
  amount: number;
  currency: string;
  isIncoming: boolean;
  description: string;
  clientName: string;
  invoiceNumber: string;
  status: string;
  metadata?: {
    from: string;
    to: string;
    memo: string;
  };
}

// --- Helpers ---

/** Escape a value for safe CSV output. */
function csvEscape(value: string | number | null | undefined) {
  const str = String(value || "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Parse advanced filter parameters from the URL search params.
 * Supports: startDate, endDate, type (comma-separated), status (comma-separated),
 * minAmount, maxAmount, currency (comma-separated).
 */
export function parseFilters(searchParams: URLSearchParams): ExportFilters {
  const filters: ExportFilters = {};

  // Custom date range
  const startDateParam = searchParams.get("startDate");
  const endDateParam = searchParams.get("endDate");
  if (startDateParam) {
    const parsed = new Date(startDateParam);
    if (!isNaN(parsed.getTime())) filters.startDate = parsed;
  }
  if (endDateParam) {
    const parsed = new Date(endDateParam);
    if (!isNaN(parsed.getTime())) filters.endDate = parsed;
  }

  // Transaction types (comma-separated)
  const typesParam = searchParams.get("type");
  if (typesParam) {
    filters.types = typesParam
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  }

  // Status filter (comma-separated)
  const statusParam = searchParams.get("status");
  if (statusParam) {
    filters.statuses = statusParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Amount range
  const minAmount = searchParams.get("minAmount");
  const maxAmount = searchParams.get("maxAmount");
  if (minAmount) {
    const parsed = parseFloat(minAmount);
    if (!isNaN(parsed)) filters.minAmount = parsed;
  }
  if (maxAmount) {
    const parsed = parseFloat(maxAmount);
    if (!isNaN(parsed)) filters.maxAmount = parsed;
  }

  // Currency filter (comma-separated)
  const currencyParam = searchParams.get("currency");
  if (currencyParam) {
    filters.currencies = currencyParam
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
  }

  return filters;
}

/**
 * Apply in-memory filters (type, status, amount range, currency) to merged transactions.
 */
export function applyFilters(
  transactions: MergedTransaction[],
  filters: ExportFilters,
): MergedTransaction[] {
  let filtered = transactions;

  // Filter by transaction type
  if (filters.types && filters.types.length > 0) {
    filtered = filtered.filter((tx) => filters.types!.includes(tx.type));
  }

  // Filter by status
  if (filters.statuses && filters.statuses.length > 0) {
    filtered = filtered.filter((tx) => filters.statuses!.includes(tx.status));
  }

  // Filter by minimum amount
  if (filters.minAmount !== undefined) {
    filtered = filtered.filter((tx) => tx.amount >= filters.minAmount!);
  }

  // Filter by maximum amount
  if (filters.maxAmount !== undefined) {
    filtered = filtered.filter((tx) => tx.amount <= filters.maxAmount!);
  }

  // Filter by currency
  if (filters.currencies && filters.currencies.length > 0) {
    filtered = filtered.filter((tx) =>
      filters.currencies!.includes(tx.currency),
    );
  }

  return filtered;
}

// --- Route Handler ---

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const format = (searchParams.get("format") || "csv").toLowerCase();
    const includeMetadata = searchParams.get("includeMetadata") === "true";

    // Auth
    const authToken = request.headers
      .get("authorization")
      ?.replace("Bearer ", "");
    if (!authToken)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const claims = await verifyAuthToken(authToken);
    if (!claims)
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });

    const user = await prisma.user.findUnique({
      where: { privyId: claims.userId },
      include: { wallet: true },
    });

    if (!user || !user.wallet)
      return NextResponse.json(
        { error: "User or wallet not found" },
        { status: 404 },
      );

    // Parse all filters from query params
    const filters = parseFilters(searchParams);

    const dateRangeStr =
      filters.startDate && filters.endDate
        ? `${filters.startDate.toLocaleDateString()} - ${filters.endDate.toLocaleDateString()}`
        : "All Time";

    // ------------------------------------------------------------------
    // CSV — streaming for large exports
    // ------------------------------------------------------------------
    if (format === "csv") {
      const headers = [
        "Date",
        "Type",
        "Direction",
        "Amount",
        "Currency",
        "Description",
        "Client",
        "Invoice #",
        "Status",
        "Transaction Hash",
      ];

      if (includeMetadata) {
        headers.push("From Address", "To Address", "Memo");
      }

      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue(headers.join(",") + "\n");

          // Pre-fetch internal transactions for enrichment
          const whereClause: any = { userId: user.id };
          if (filters.startDate || filters.endDate) {
            whereClause.createdAt = {};
            if (filters.startDate)
              whereClause.createdAt.gte = filters.startDate;
            if (filters.endDate) whereClause.createdAt.lte = filters.endDate;
          }

          const internalTxs = await prisma.transaction.findMany({
            where: whereClause,
            include: { invoice: true },
          });
          const internalTxMap = new Map(
            internalTxs.map((tx) => [tx.txHash, tx]),
          );

          for await (const record of streamFullTransactionHistory(
            user.wallet!.address,
            filters.startDate,
            filters.endDate,
          )) {
            const txHash = record.transaction_hash;
            const internalTx = internalTxMap.get(txHash);

            const isIncoming = record.to === user.wallet?.address;
            const amount = Number(record.amount || 0);
            const currency =
              record.asset_code ||
              (record.asset_type === "native" ? "XLM" : "USDC");

            let description = "Transfer";
            let clientName = "";
            let invoiceNumber = "";

            if (internalTx) {
              description = internalTx.invoice?.description || internalTx.type;
              clientName = internalTx.invoice?.clientName || "";
              invoiceNumber = internalTx.invoice?.invoiceNumber || "";
            } else {
              if (record.type === "payment") {
                description = isIncoming
                  ? `Payment from ${record.from.slice(0, 4)}...`
                  : `Payment to ${record.to.slice(0, 4)}...`;
              } else if (record.type === "create_account") {
                description = "Account Funded";
              }
            }

            const status = record.transaction_successful
              ? "completed"
              : "failed";
            const txType = internalTx?.type || record.type;

            // Apply in-memory filters for streaming rows
            if (filters.types && filters.types.length > 0) {
              if (!filters.types.includes(txType)) continue;
            }
            if (filters.statuses && filters.statuses.length > 0) {
              if (!filters.statuses.includes(status)) continue;
            }
            if (filters.minAmount !== undefined && amount < filters.minAmount) {
              continue;
            }
            if (filters.maxAmount !== undefined && amount > filters.maxAmount) {
              continue;
            }
            if (filters.currencies && filters.currencies.length > 0) {
              if (!filters.currencies.includes(currency)) continue;
            }

            const row: (string | number)[] = [
              new Date(record.created_at).toISOString(),
              txType,
              isIncoming ? "Incoming" : "Outgoing",
              amount.toFixed(2),
              currency,
              description,
              clientName,
              invoiceNumber,
              status,
              txHash,
            ];

            if (includeMetadata) {
              row.push(record.from, record.to, record.memo || "");
            }

            controller.enqueue(row.map(csvEscape).join(",") + "\n");
          }
          controller.close();
        },
      });

      return new NextResponse(stream, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="transactions-${dateRangeStr.replace(/\s/g, "_")}.csv"`,
        },
      });
    }

    // ------------------------------------------------------------------
    // JSON & PDF — need full transaction list in memory
    // ------------------------------------------------------------------

    // 1. Fetch Stellar History (paginated)
    const stellarTxs = await fetchFullTransactionHistory(
      user.wallet.address,
      filters.startDate,
      filters.endDate,
    );

    // 2. Fetch Internal History (to merge metadata)
    const whereClause: any = { userId: user.id };
    if (filters.startDate || filters.endDate) {
      whereClause.createdAt = {};
      if (filters.startDate) whereClause.createdAt.gte = filters.startDate;
      if (filters.endDate) whereClause.createdAt.lte = filters.endDate;
    }

    const internalTxs = await prisma.transaction.findMany({
      where: whereClause,
      include: { invoice: true },
    });
    const internalTxMap = new Map(internalTxs.map((tx) => [tx.txHash, tx]));

    // 3. Merge & Format
    const mergedTransactions: MergedTransaction[] = stellarTxs.map((record) => {
      const txHash = record.transaction_hash;
      const internalTx = internalTxMap.get(txHash);

      const isIncoming = record.to === user.wallet?.address;
      const amount = Number(record.amount || 0);
      const currency =
        record.asset_code ||
        (record.asset_type === "native" ? "XLM" : "USDC");

      let description = "Transfer";
      let clientName = "";
      let invoiceNumber = "";

      if (internalTx) {
        description = internalTx.invoice?.description || internalTx.type;
        clientName = internalTx.invoice?.clientName || "";
        invoiceNumber = internalTx.invoice?.invoiceNumber || "";
      } else {
        if (record.type === "payment") {
          description = isIncoming
            ? `Payment from ${record.from.slice(0, 8)}...`
            : `Payment to ${record.to.slice(0, 8)}...`;
        } else if (record.type === "create_account") {
          description = "Account Funded";
        }
      }

      return {
        date: new Date(record.created_at),
        hash: txHash,
        type: internalTx?.type || record.type,
        amount,
        currency,
        isIncoming,
        description,
        clientName,
        invoiceNumber,
        status: record.transaction_successful ? "completed" : "failed",
        metadata: includeMetadata
          ? {
            from: record.from,
            to: record.to,
            memo: record.memo || "",
          }
          : undefined,
      };
    });

    // 4. Apply advanced filters (type, status, amount, currency)
    const filteredTransactions = applyFilters(mergedTransactions, filters);

    // 5. Sort by date descending
    filteredTransactions.sort((a, b) => b.date.getTime() - a.date.getTime());

    // 6. Calculate summary
    let totalIncoming = 0;
    let totalOutgoing = 0;

    filteredTransactions.forEach((tx) => {
      if (tx.currency === "USDC" || tx.currency === "XLM") {
        if (tx.isIncoming) totalIncoming += tx.amount;
        else totalOutgoing += tx.amount;
      }
    });

    // ------------------------------------------------------------------
    // JSON format
    // ------------------------------------------------------------------
    if (format === "json") {
      return NextResponse.json({
        dateRange: dateRangeStr,
        filters: {
          types: filters.types || [],
          statuses: filters.statuses || [],
          minAmount: filters.minAmount,
          maxAmount: filters.maxAmount,
          currencies: filters.currencies || [],
        },
        summary: {
          totalTransactions: filteredTransactions.length,
          totalIncoming,
          totalOutgoing,
          netVolume: totalIncoming - totalOutgoing,
        },
        transactions: filteredTransactions.map((tx) => ({
          date: tx.date.toISOString(),
          hash: tx.hash,
          type: tx.type,
          direction: tx.isIncoming ? "Incoming" : "Outgoing",
          amount: tx.amount,
          currency: tx.currency,
          description: tx.description,
          clientName: tx.clientName,
          invoiceNumber: tx.invoiceNumber,
          status: tx.status,
          ...(tx.metadata ? { metadata: tx.metadata } : {}),
        })),
      });
    }

    // ------------------------------------------------------------------
    // PDF format
    // ------------------------------------------------------------------
    if (format === "pdf") {
      const pdfData = {
        dateRange: dateRangeStr,
        generatedAt: new Date().toISOString(),
        user: {
          name: user.name || "User",
          email: user.email,
        },
        filters: {
          types: filters.types?.join(", ") || "All",
          statuses: filters.statuses?.join(", ") || "All",
          amountRange:
            filters.minAmount !== undefined || filters.maxAmount !== undefined
              ? `${filters.minAmount ?? 0} - ${filters.maxAmount ?? "∞"} USDC`
              : "All",
          currencies: filters.currencies?.join(", ") || "All",
        },
        summary: {
          totalIncoming,
          totalOutgoing,
          netVolume: totalIncoming - totalOutgoing,
          currency: "USDC",
        },
        transactions: filteredTransactions.map((tx) => ({
          date: tx.date.toISOString(),
          type: tx.type,
          description:
            tx.description + (tx.clientName ? ` (${tx.clientName})` : ""),
          amount: tx.amount,
          currency: tx.currency,
          status: tx.status,
          isIncoming: tx.isIncoming,
        })),
      };

      const stream = await pdf(
        React.createElement(TransactionHistoryPDF, {
          data: pdfData,
        }) as unknown as any,
      ).toBuffer();

      return new NextResponse(stream as any, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="transactions-${dateRangeStr.replace(/\s/g, "_")}.pdf"`,
        },
      });
    }

    return NextResponse.json({ error: "Invalid format. Use csv, json, or pdf." }, { status: 400 });
  } catch (error: any) {
    logger.error({ err: error }, "Export Error:");
    const errorMessage =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Internal Server Error";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
