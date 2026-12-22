package com.youzu.fts.analytics;

import com.youzu.fts.datasets.DataQuery;

public record ExpenseQuery(DataQuery scope,String view,String dimension,String specialty,String order) {
    public ExpenseQuery {
        scope=scope==null?DataQuery.empty():scope;
        view=view==null?"overview":view;
        dimension=dimension==null?"expenseAccountLevel3":dimension;
        specialty=specialty==null?"职工薪酬":specialty;
        order=order==null?"none":order;
    }
}
