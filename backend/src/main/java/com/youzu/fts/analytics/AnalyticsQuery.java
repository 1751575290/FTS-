package com.youzu.fts.analytics;

import com.youzu.fts.datasets.DataQuery;
import java.util.List;
import java.util.UUID;

public record AnalyticsQuery(List<String> companyIds,String periodFrom,String periodTo,String currency,UUID releaseId,
                             List<DataQuery.Filter> filters,List<DataQuery.Sort> sort,Integer page,Integer pageSize,
                             List<String> metricIds,String dimension,String comparison,String asOfDate) {
    public DataQuery data() { return new DataQuery(companyIds,periodFrom,periodTo,currency,releaseId,filters,sort,page,pageSize); }
}
