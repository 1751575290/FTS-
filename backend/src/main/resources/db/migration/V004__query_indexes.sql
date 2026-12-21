-- Keep default page identities ordered across multiple pinned versions. Immutable JSON is read
-- only after the page is selected, and is deliberately excluded from all covering indexes.
CREATE INDEX IF NOT EXISTS fts_row_scope_page
    ON fts_data_row(dataset,company_id,row_number,id)
    INCLUDE (partition_version_id,period,currency);

-- Common financial summaries, classification checks and period trends can use this narrow
-- projection. Variable-length names and original/source JSON remain in the heap.
CREATE INDEX IF NOT EXISTS fts_row_financial_cover
    ON fts_data_row(partition_version_id)
    INCLUDE (dataset,company_id,period,currency,unit,category,amount,original_currency,original_amount);
