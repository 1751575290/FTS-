package com.youzu.fts.datasets;

import com.youzu.fts.common.ApiException;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** All SQL identifiers originate from checked fixed manifests or this explicit map. */
final class QuerySql {
    record Compiled(String where,String order,Map<String,Object> parameters) {}
    private static final Map<String,String> TYPED=Map.ofEntries(
        Map.entry("companyId","company_id"),Map.entry("reportingCompanyId","company_id"),
        Map.entry("ledger","ledger"),Map.entry("period","period"),Map.entry("asOfDate","as_of_date"),
        Map.entry("amountCurrency","currency"),Map.entry("accountCode","account_code"),
        Map.entry("accountName","account_name"),Map.entry("counterpartyId","counterparty_id"),
        Map.entry("counterpartyName","counterparty_name"),Map.entry("projectId","project_id"),
        Map.entry("projectName","project_name"),Map.entry("departmentId","department_id"),
        Map.entry("departmentName","department_name"),Map.entry("fundId","fund_id"),
        Map.entry("category","category"),Map.entry("amount","amount"),
        Map.entry("originalAmount","original_amount"),Map.entry("fxRate","fx_rate"),Map.entry("unit","unit"));
    static boolean expenseLevel(DatasetCatalog.Definition definition,String key) {
        return definition.id().equals("expense") && (ExpenseDepartments.LEVELS.containsKey(key) || java.util.Set.of("expenseAccountLevel2","expenseAccountLevel3").contains(key));
    }
    static String expression(DatasetCatalog.Definition definition,String key) {
        if(expenseLevel(definition,key)) {
            var depth=ExpenseDepartments.LEVELS.get(key);
            if(depth!=null)return "NULLIF(array_to_string((string_to_array(d.department_name,'-'))[1: "+depth+"],'-'),'')";
            int position=key.equals("expenseAccountLevel2")?3:4;
            // The approved source path is code\first\second\third. Malformed paths stay unknown.
            return "CASE WHEN split_part(d.account_name,chr(92),1)=d.account_code THEN NULLIF(split_part(d.account_name,chr(92),"+position+"),'') END";
        }
        if(definition.id().equals("revenue_cost") && key.equals("projectGroup")) return "LEFT(NULLIF(BTRIM(d.project_id),''),5)";
        if(definition.id().equals("revenue_cost") && key.equals("projectCode")) return "NULLIF(BTRIM(d.project_id),'')";
        var field=definition.field(key);
        if(TYPED.containsKey(key)) return "d."+TYPED.get(key);
        String value="d.values_json->>'"+key+"'";
        return switch(field.path("type").asText()) {
            case "decimal","integer" -> "NULLIF("+value+",'')::numeric";
            case "date" -> "NULLIF("+value+",'')::date";
            default -> "("+value+")";
        };
    }
    static Compiled compile(DatasetCatalog.Definition definition,DataQuery query,List<String> companies,List<UUID> versions) {
        if(query.page()<1 || query.pageSize()<1 || query.pageSize()>100 || query.page()>1_000_000) invalid("页码或每页条数无效");
        if(query.filters().size()>30 || query.sort().size()>5) invalid("筛选或排序条件过多");
        validatePeriod(query.periodFrom()); validatePeriod(query.periodTo());
        if(query.periodFrom()!=null && query.periodTo()!=null && query.periodFrom().compareTo(query.periodTo())>0) invalid("开始期间不能晚于结束期间");
        Map<String,Object> parameters=new LinkedHashMap<>();
        parameters.put("dataset",definition.id()); parameters.put("companies",companies); parameters.put("versions",versions);
        var predicates=new ArrayList<String>(); predicates.add("d.dataset=:dataset");
        predicates.add(companies.isEmpty() || versions.isEmpty()?"FALSE":"d.company_id IN (:companies) AND d.partition_version_id IN (:versions)");
        boolean snapshot=false,monthly=false;
        for(var key:definition.manifest().path("partitionFields")) { snapshot|=key.asText().equals("asOfDate");monthly|=key.asText().equals("period"); }
        String reportingPeriod=snapshot?"to_char(d.as_of_date,'YYYY-MM')":"d.period";
        boolean periodDataset=monthly || snapshot;
        if(query.periodFrom()!=null && periodDataset) { predicates.add(reportingPeriod+">=:periodFrom"); parameters.put("periodFrom",query.periodFrom()); }
        if(query.periodTo()!=null && periodDataset) { predicates.add(reportingPeriod+"<=:periodTo"); parameters.put("periodTo",query.periodTo()); }
        if(query.currency()!=null && !query.currency().isBlank()) { predicates.add("d.currency=:currency"); parameters.put("currency",text(query.currency())); }
        for(int index=0;index<query.filters().size();index++) {
            var filter=query.filters().get(index);
            if(filter==null || filter.field()==null || filter.operator()==null) invalid("筛选条件不完整");
            String expression=expression(definition,filter.field()); String parameter="filter"+index;
            String type=expenseLevel(definition,filter.field()) || definition.id().equals("revenue_cost") && java.util.Set.of("projectGroup","projectCode").contains(filter.field())?"string":definition.field(filter.field()).path("type").asText();
            switch(filter.operator()) {
                case "eq" -> {
                    if(filter.value()==null) predicates.add(expression+" IS NULL");
                    else { predicates.add(expression+"=:"+parameter); parameters.put(parameter,value(type,filter.value())); }
                }
                case "in" -> {
                    if(!(filter.value() instanceof Collection<?> list) || list.isEmpty() || list.size()>100) invalid("多选筛选须包含1至100个值");
                    Collection<?> list=(Collection<?>)filter.value();
                    predicates.add(expression+" IN (:"+parameter+")"); parameters.put(parameter,list.stream().map(v->value(type,v)).toList());
                }
                case "contains" -> {
                    if(!type.equals("string")) invalid("包含查询仅支持文本字段");
                    String literal=text(filter.value()).replace("\\","\\\\").replace("%","\\%").replace("_","\\_");
                    predicates.add(expression+" ILIKE :"+parameter+" ESCAPE '\\'"); parameters.put(parameter,"%"+literal+"%");
                }
                case "gte","lte" -> {
                    predicates.add(expression+(filter.operator().equals("gte")?">=:":"<=:")+parameter); parameters.put(parameter,value(type,filter.value()));
                }
                default -> invalid("不支持的筛选运算符");
            }
        }
        var order=new ArrayList<String>();
        for(var sort:query.sort()) {
            if(sort==null || !("asc".equalsIgnoreCase(sort.direction()) || "desc".equalsIgnoreCase(sort.direction()))) invalid("不支持的排序方向");
            order.add(expression(definition,sort.field())+" "+sort.direction().toUpperCase(java.util.Locale.ROOT)+" NULLS LAST");
        }
        if(order.isEmpty()) order.add("d.row_number ASC");
        order.add("d.id ASC");
        return new Compiled(String.join(" AND ",predicates),String.join(",",order),parameters);
    }
    private static Object value(String type,Object value) {
        if(value==null) { invalid("筛选值不能为空"); }
        if(type.equals("decimal") || type.equals("integer")) {
            try {
                String text=text(value); if(text.length()>100) invalid("数字超出允许精度");
                BigDecimal number=new BigDecimal(text);
                if(number.precision()>38 || Math.abs((long)number.scale())>38) invalid("数字超出允许精度");
                if(type.equals("integer") && number.stripTrailingZeros().scale()>0) invalid("此字段需要整数");
                return number;
            } catch(NumberFormatException ex) { throw new ApiException(400,"INVALID_QUERY","筛选金额格式无效"); }
        }
        if(type.equals("period")) validatePeriod(text(value));
        if(type.equals("date")) try { return java.sql.Date.valueOf(java.time.LocalDate.parse(text(value))); } catch(IllegalArgumentException | java.time.DateTimeException ex) { invalid("日期格式无效"); }
        return text(value);
    }
    private static String text(Object value) {
        if(value==null || value instanceof Collection<?> || value instanceof Map<?,?>) { invalid("筛选值类型无效"); }
        String result=String.valueOf(value); if(result.length()>1000) invalid("筛选文本过长"); return result;
    }
    static void validatePeriod(String period) {
        if(period==null) return;
        try { if(!period.matches("[0-9]{4}-[0-9]{2}")) invalid("期间格式必须为YYYY-MM"); YearMonth.parse(period); }
        catch(java.time.DateTimeException ex) { invalid("期间年月无效"); }
    }
    private static void invalid(String message) { throw new ApiException(400,"INVALID_QUERY",message); }
}
