package com.youzu.fts.common;

public record Paging(int page, int pageSize) {
    public Paging {
        if (page < 1 || pageSize < 1 || pageSize > 100 || page > 1_000_000)
            throw new ApiException(400,"INVALID_PAGE","页码从 1 开始，每页最多 100 条");
    }
    public int offset() { return (page - 1) * pageSize; }
}
