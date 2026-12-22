package com.youzu.fts.datasets;

import com.youzu.fts.common.ApiException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/** Complete SQL totals are independent of the bounded chart result. */
@Service
public class AggregateReader {
    public record Group(String dimension,String currency,String unit,BigDecimal value,long count,long missing) {}
    public record Result(QueryScope.Selection scope,List<Group> totals,List<Group> dimensions,List<Group> trend,boolean truncated) {}
    /** Internal exact classifications; never supplied as SQL by a client. */
    public record CompanyClassification(String company,String field,List<String> values,int sign) {}
    private final NamedParameterJdbcTemplate jdbc;
    private final DatasetCatalog catalog;
    private final QueryScope scopes;
    public AggregateReader(NamedParameterJdbcTemplate jdbc,DatasetCatalog catalog,QueryScope scopes) {
        this.jdbc=jdbc;this.catalog=catalog;this.scopes=scopes;
    }
    public QueryScope.Selection validate(UUID owner,String dataset,DataQuery query) {
        var scope=scopes.resolveAs(owner,dataset,query,null);
        QuerySql.compile(catalog.dataset(dataset),query,scope.companyIds(),scope.versionIds());
        return scope;
    }
    public String latestPeriod(UUID owner,String dataset,DataQuery query) {
        var scope=scopes.resolveAs(owner,dataset,query,null);
        var sql=QuerySql.compile(catalog.dataset(dataset),query,scope.companyIds(),scope.versionIds());
        return jdbc.queryForObject("SELECT MAX(d.period) FROM fts_data_row d WHERE "+sql.where(),sql.parameters(),String.class);
    }
    public DataQuery snapshot(UUID owner,String dataset,DataQuery query,java.time.LocalDate cutoff) {
        var withoutPeriod=new DataQuery(query.companyIds(),null,null,query.currency(),query.releaseId(),query.filters(),query.sort(),query.page(),query.pageSize(),query.versionIds());
        var scope=scopes.resolveAs(owner,dataset,withoutPeriod,null);
        record Owner(String company,String ledger,String fund) {}
        record Snapshot(java.time.LocalDate date,List<UUID> versions) {}
        var latest=new LinkedHashMap<Owner,Snapshot>();
        if(!scope.versionIds().isEmpty()) {
            var partitions=jdbc.queryForList("SELECT v.id,p.company_id,p.ledger,p.fund_id,p.as_of_date FROM fts_partition_version v JOIN fts_data_partition p ON p.id=v.partition_id WHERE v.id IN (:versions) AND p.as_of_date<=:cutoff",Map.of("versions",scope.versionIds(),"cutoff",java.sql.Date.valueOf(cutoff)));
            for(var p:partitions) {
                var key=new Owner((String)p.get("company_id"),(String)p.get("ledger"),(String)p.get("fund_id"));
                var date=((java.sql.Date)p.get("as_of_date")).toLocalDate();var prior=latest.get(key);
                if(prior==null || date.isAfter(prior.date())) latest.put(key,new Snapshot(date,new ArrayList<>(List.of((UUID)p.get("id")))));
                else if(date.equals(prior.date())) prior.versions().add((UUID)p.get("id"));
            }
        }
        return new DataQuery(scope.companyIds(),null,null,query.currency(),query.releaseId(),query.filters(),List.of(),1,50,latest.values().stream().flatMap(s->s.versions().stream()).toList());
    }
    public Result read(UUID owner,String dataset,DataQuery query,String field,String dimension) {
        return readClassified(owner,dataset,query,field,dimension,null);
    }
    public Result readClassified(UUID owner,String dataset,DataQuery query,String field,String dimension,List<CompanyClassification> classifications) {
        return readClassified(owner,dataset,query,field,dimension,classifications,false);
    }
    public Result readClassified(UUID owner,String dataset,DataQuery query,String field,String dimension,List<CompanyClassification> classifications,boolean dimensionAscending) {
        return readClassified(owner,dataset,query,field,dimension,classifications,dimensionAscending,200);
    }
    public Result readClassified(UUID owner,String dataset,DataQuery query,String field,String dimension,List<CompanyClassification> classifications,boolean dimensionAscending,int groupLimit) {
        if(groupLimit!=200 && groupLimit!=10000)throw new IllegalArgumentException("Invalid internal aggregate bound");
        var definition=catalog.dataset(dataset);
        var scope=scopes.resolveAs(owner,dataset,query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        String amount=QuerySql.expression(definition,field);
        if(!Set.of("decimal","integer").contains(definition.field(field).path("type").asText())) throw new ApiException(400,"INVALID_MEASURE","指标字段须为数值");
        if(classifications!=null) {
            var params=new LinkedHashMap<>(sql.parameters());var selectors=new ArrayList<String>();var cases=new ArrayList<String>();
            var companies=new HashSet<String>();
            for(int i=0;i<classifications.size();i++) {
                var classification=classifications.get(i);
                if(!scope.companyIds().contains(classification.company()) || !companies.add(classification.company()) || classification.values().isEmpty() || Math.abs(classification.sign())!=1)
                    throw new IllegalArgumentException("Invalid internal company classification");
                String predicate=classificationPredicate(definition,classification,params,Integer.toString(i));
                params.put("ruleSign"+i,classification.sign());
                selectors.add(predicate);cases.add("WHEN "+predicate+" THEN :ruleSign"+i);
            }
            sql=new QuerySql.Compiled(sql.where()+" AND ("+(selectors.isEmpty()?"FALSE":String.join(" OR ",selectors))+")",sql.order(),params);
            if(!cases.isEmpty()) amount="("+amount+" * CASE "+String.join(" ",cases)+" ELSE NULL END)";
        }
        String dimensionSql=dimension==null?null:dimension(definition,dimension);
        boolean snapshot=definition.manifest().path("partitionFields").toString().contains("\"asOfDate\"");
        String trendSql=snapshot?"d.as_of_date::text":"d.period";
        var grouped=combinedGroups(sql,amount,dimensionSql,trendSql,dimensionAscending && !"period".equals(dimension),groupLimit);
        var totals=new ArrayList<Group>();var dimensions=new ArrayList<Group>();var trend=new ArrayList<Group>();
        for(var row:grouped) switch(row.kind()) {
            case "TOTAL" -> totals.add(row.group());
            case "DIMENSION" -> dimensions.add(row.group());
            case "TREND" -> trend.add(row.group());
            default -> throw new IllegalStateException("Unknown aggregate group kind");
        }
        if(groupLimit>200 && (dimensions.size()>groupLimit || trend.size()>groupLimit))
            throw new ApiException(422,"ANALYSIS_GROUP_LIMIT","分析分组过多，请缩小公司或期间范围后排序");
        return new Result(scope,totals,limit(dimensions,groupLimit),limit(trend,groupLimit),dimensions.size()>groupLimit || trend.size()>groupLimit);
    }
    private static String classificationPredicate(DatasetCatalog.Definition definition,CompanyClassification rule,
                                                  Map<String,Object> params,String suffix) {
        params.put("ruleCompany"+suffix,rule.company());
        params.put("ruleValues"+suffix,rule.values());
        return "(d.company_id=:ruleCompany"+suffix+" AND "+QuerySql.expression(definition,rule.field())+" IN (:ruleValues"+suffix+"))";
    }
    public record RevenueUnit(String company,String ledger,String currency,String unit) {}
    public Map<RevenueUnit,Set<String>> revenueMonths(UUID owner,DataQuery query) {
        var scope=scopes.resolveAs(owner,"revenue_cost",query,null);
        var sql=QuerySql.compile(catalog.dataset("revenue_cost"),query,scope.companyIds(),scope.versionIds());
        var months=new HashMap<RevenueUnit,Set<String>>();
        jdbc.query("SELECT DISTINCT d.company_id,d.ledger,d.currency,d.unit,d.period FROM fts_data_row d WHERE "+sql.where(),
                sql.parameters(),rs->{
                    var unit=new RevenueUnit(rs.getString("company_id"),rs.getString("ledger"),rs.getString("currency"),rs.getString("unit"));
                    months.computeIfAbsent(unit,k->new HashSet<>()).add(rs.getString("period"));
                });
        return months;
    }
    public record ProjectKey(String group,String currency,String unit) {}
    public record ChildCounts(int revenue,int cost,int combined) {
        public int forMetric(String metric) {
            return switch(metric) { case "revenue" -> revenue; case "cost" -> cost; default -> combined; };
        }
    }
    public Map<ProjectKey,ChildCounts> projectChildCounts(UUID owner,DataQuery query,
            List<CompanyClassification> revenues,List<CompanyClassification> costs) {
        var definition=catalog.dataset("revenue_cost");
        var scope=scopes.resolveAs(owner,"revenue_cost",query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        var params=new LinkedHashMap<>(sql.parameters());
        var income=new StringJoiner(" OR ").setEmptyValue("FALSE");
        var cost=new StringJoiner(" OR ").setEmptyValue("FALSE");
        for(int i=0;i<revenues.size();i++)income.add(classificationPredicate(definition,revenues.get(i),params,"R"+i));
        for(int i=0;i<costs.size();i++)cost.add(classificationPredicate(definition,costs.get(i),params,"C"+i));
        var counts=new HashMap<ProjectKey,ChildCounts>();
        // Group by the same tuple as expansion, including a missing region. A pair in both
        // classifications contributes only once to profit and margin.
        String statement="""
            WITH children AS (
                SELECT %s AS parent,d.currency,d.unit,%s AS child,
                       bool_or(%s) AS income,bool_or(%s) AS cost
                FROM fts_data_row d WHERE %s GROUP BY 1,2,3,4
            )
            SELECT parent,currency,unit,count(*) FILTER (WHERE income) AS revenue_count,
                   count(*) FILTER (WHERE cost) AS cost_count,count(*) AS combined_count
            FROM children WHERE parent IS NOT NULL AND (income OR cost) GROUP BY parent,currency,unit
            """.formatted(dimension(definition,"projectGroup"),dimension(definition,"projectRegion"),income,cost,sql.where());
        jdbc.query(statement,params,rs->{
            var key=new ProjectKey(rs.getString("parent"),rs.getString("currency"),rs.getString("unit"));
            counts.put(key,new ChildCounts(rs.getInt("revenue_count"),rs.getInt("cost_count"),rs.getInt("combined_count")));
        });
        return counts;
    }
    public long unclassified(UUID owner,String dataset,DataQuery query,String field,List<String> known) {
        var definition=catalog.dataset(dataset);var scope=scopes.resolveAs(owner,dataset,query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        var params=new LinkedHashMap<>(sql.parameters());params.put("known",known);
        String expression=QuerySql.expression(definition,field);
        return jdbc.queryForObject("SELECT COUNT(*) FROM fts_data_row d WHERE "+sql.where()+" AND ("+expression+" IS NULL OR "+expression+" NOT IN (:known))",params,Long.class);
    }
    public List<Group> maximumGroup(UUID owner,String dataset,DataQuery query,String field,String dimension) {
        var definition=catalog.dataset(dataset);var scope=scopes.resolveAs(owner,dataset,query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        String amount=QuerySql.expression(definition,field),dimensionSql=dimension(definition,dimension);
        // Full grouping, without top-N, keeps the concentration numerator independent of chart truncation.
        return jdbc.query("SELECT currency,unit,MAX(value) AS value,SUM(n) AS n,SUM(missing) AS missing FROM (SELECT d.currency,d.unit,SUM("+amount+") AS value,COUNT(*) AS n,COUNT(*)-COUNT("+amount+")+COUNT(*) FILTER (WHERE "+amount+"<0 OR "+dimensionSql+" IS NULL) AS missing FROM fts_data_row d WHERE "+sql.where()+" GROUP BY d.currency,d.unit,"+dimensionSql+") complete_groups GROUP BY currency,unit",sql.parameters(),(rs,n)->group(rs,false));
    }
    private String dimension(DatasetCatalog.Definition definition,String key) {
        if(QuerySql.expenseLevel(definition,key))return QuerySql.expression(definition,key);
        if(definition.id().equals("revenue_cost") && key.equals("projectGroup"))return QuerySql.expression(definition,"projectGroup");
        if(definition.id().equals("revenue_cost") && key.equals("projectRegion"))
            return "jsonb_build_array("+QuerySql.expression(definition,"projectCode")+","+QuerySql.expression(definition,"mappedRegion")+")::text";
        if(Set.of("decimal","integer").contains(definition.field(key).path("type").asText())) throw new ApiException(400,"INVALID_DIMENSION","分类维度不能为金额或数量");
        return QuerySql.expression(definition,key);
    }
    public Map<String,String> projectLabels(UUID owner,DataQuery query,boolean merged) {
        var definition=catalog.dataset("revenue_cost");var scope=scopes.resolveAs(owner,"revenue_cost",query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        String key=merged?QuerySql.expression(definition,"projectGroup"):"NULLIF(BTRIM(d.project_id),'')";
        var labels=new HashMap<String,String>();
        jdbc.query("SELECT "+key+" AS code,COALESCE(MIN(NULLIF(d.project_name,'')) FILTER (WHERE BTRIM(d.project_id)="+key+"),MIN(NULLIF(d.project_name,''))) AS name FROM fts_data_row d WHERE "+sql.where()+" GROUP BY "+key,sql.parameters(),rs->{
            String code=rs.getString("code");if(code!=null)labels.put(code,rs.getString("name"));
        });
        return labels;
    }
    public record MonthlyGroup(String period,Group group) {}
    public record ExpenseBucket(String dimension,String currency,String unit) {}
    public record ExpenseSource(String company,String ledger) {}
    public Map<ExpenseBucket,Set<ExpenseSource>> expenseSources(UUID owner,DataQuery query,String field) {
        var definition=catalog.dataset("expense");
        var scope=scopes.resolveAs(owner,"expense",query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        String dim=field==null?"NULL::text":dimension(definition,field);
        var sources=new HashMap<ExpenseBucket,Set<ExpenseSource>>();
        jdbc.query("SELECT DISTINCT "+dim+" AS dimension,d.currency,d.unit,d.company_id,d.ledger FROM fts_data_row d WHERE "+sql.where(),
            sql.parameters(),rs->{
                var bucket=new ExpenseBucket(rs.getString("dimension"),rs.getString("currency"),rs.getString("unit"));
                sources.computeIfAbsent(bucket,k->new HashSet<>()).add(new ExpenseSource(rs.getString("company_id"),rs.getString("ledger")));
            });
        return sources;
    }
    public List<MonthlyGroup> expenseMonthly(UUID owner,DataQuery query,String dimension) {
        var definition=catalog.dataset("expense");var scope=scopes.resolveAs(owner,"expense",query,null);
        var sql=QuerySql.compile(definition,query,scope.companyIds(),scope.versionIds());
        String dim=dimension(definition,dimension);
        var result=jdbc.query("SELECT d.period,"+dim+" AS dimension,d.currency,d.unit,SUM(d.amount) AS value,COUNT(*) AS n,COUNT(*)-COUNT(d.amount) AS missing FROM fts_data_row d WHERE "+sql.where()+" GROUP BY d.period,"+dim+",d.currency,d.unit ORDER BY d.period,dimension,d.currency,d.unit LIMIT 10001",sql.parameters(),(rs,n)->new MonthlyGroup(rs.getString("period"),group(rs,true)));
        if(result.size()>10000)throw new ApiException(422,"ANALYSIS_GROUP_LIMIT","月度分组过多，请缩小期间或公司范围");
        return result;
    }
    private record GroupRow(String kind,Group group) {}
    private List<GroupRow> combinedGroups(QuerySql.Compiled sql,String amount,String dimension,String trend,boolean dimensionAscending,int groupLimit) {
        String dimensionSelect=dimension==null?"":dimension+" AS group_dimension,";
        String baseDimensions="d.currency,d.unit,"+(dimension==null?"":dimension+",")+trend;
        String groupKind=dimension==null
            ?"CASE WHEN GROUPING(group_trend)=0 THEN 'TREND' ELSE 'TOTAL' END"
            :"CASE WHEN GROUPING(group_trend)=0 THEN 'TREND' WHEN GROUPING(group_dimension)=0 THEN 'DIMENSION' ELSE 'TOTAL' END";
        String sets="(currency,unit),(currency,unit,group_trend)"+(dimension==null?"":",(currency,unit,group_dimension)");
        // A regular first-stage GROUP BY retains parallel aggregation of facts. The rollup reads only
        // these complete, unbounded subtotals; grouping bits distinguish a real NULL dimension.
        String query="""
            WITH base AS MATERIALIZED (
                SELECT d.currency,d.unit,%s%s AS group_trend,SUM(%s) AS value,
                       COUNT(*) AS n,COUNT(*)-COUNT(%s) AS missing
                FROM fts_data_row d WHERE %s GROUP BY %s
            ), rolled AS (
                SELECT %s AS group_kind,currency,unit,%s AS group_dimension,group_trend,
                       SUM(value) AS value,SUM(n)::bigint AS n,SUM(missing)::bigint AS missing
                FROM base GROUP BY GROUPING SETS (%s)
            ), ranked AS (
                SELECT *,ROW_NUMBER() OVER (PARTITION BY group_kind
                    ORDER BY CASE WHEN group_kind='DIMENSION' THEN value END %s NULLS LAST,
                             value DESC NULLS LAST,currency,unit,group_dimension,group_trend) AS group_rank
                FROM rolled
            )
            SELECT group_kind,currency,unit,group_dimension,group_trend,value,n,missing
            FROM ranked WHERE group_kind='TOTAL' OR group_rank<=%d
            ORDER BY group_kind,group_rank
            """.formatted(dimensionSelect,trend,amount,amount,sql.where(),baseDimensions,
                groupKind,dimension==null?"NULL::text":"group_dimension",sets,dimensionAscending?"ASC":"DESC",groupLimit+1);
        return jdbc.query(query,sql.parameters(),(rs,index)->{
            String kind=rs.getString("group_kind");
            String key=kind.equals("TOTAL")?null:rs.getString(kind.equals("DIMENSION")?"group_dimension":"group_trend");
            return new GroupRow(kind,new Group(key,rs.getString("currency"),rs.getString("unit"),rs.getBigDecimal("value"),rs.getLong("n"),rs.getLong("missing")));
        });
    }
    private Group group(ResultSet rs,boolean dimension) throws SQLException {
        return new Group(dimension?rs.getString("dimension"):null,rs.getString("currency"),rs.getString("unit"),rs.getBigDecimal("value"),rs.getLong("n"),rs.getLong("missing"));
    }
    private static List<Group> limit(List<Group> groups,int bound) { return groups.size()>bound?List.copyOf(groups.subList(0,bound)):groups; }
}
