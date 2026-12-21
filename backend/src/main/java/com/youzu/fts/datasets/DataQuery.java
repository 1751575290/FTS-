package com.youzu.fts.datasets;

import java.util.List;
import java.util.UUID;

public record DataQuery(List<String> companyIds,String periodFrom,String periodTo,String currency,UUID releaseId,
                        List<Filter> filters,List<Sort> sort,Integer page,Integer pageSize,List<UUID> versionIds,
                        RevenueSource revenueSource) {
    public record RevenueSource(String metric,List<UUID> ruleVersionIds) {}
    public record Filter(String field,String operator,Object value) {}
    public record Sort(String field,String direction) {}
    public DataQuery {
        companyIds=companyIds==null?List.of():companyIds;
        filters=filters==null?List.of():filters;
        sort=sort==null?List.of():sort;
        page=page==null?1:page; pageSize=pageSize==null?50:pageSize;
    }
    public DataQuery(List<String> companyIds,String periodFrom,String periodTo,String currency,UUID releaseId,
                     List<Filter> filters,List<Sort> sort,Integer page,Integer pageSize,List<UUID> versionIds) {
        this(companyIds,periodFrom,periodTo,currency,releaseId,filters,sort,page,pageSize,versionIds,null);
    }
    public DataQuery(List<String> companyIds,String periodFrom,String periodTo,String currency,UUID releaseId,
                     List<Filter> filters,List<Sort> sort,Integer page,Integer pageSize) {
        this(companyIds,periodFrom,periodTo,currency,releaseId,filters,sort,page,pageSize,null);
    }
    public static DataQuery empty() { return new DataQuery(null,null,null,null,null,null,null,null,null); }
}
