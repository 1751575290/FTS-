package com.youzu.fts.datasets;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class PayrollReader {
    private final AggregateReader reader;
    private final DatasetCatalog catalog;
    private final NamedParameterJdbcTemplate jdbc;

    public PayrollReader(AggregateReader reader, DatasetCatalog catalog, NamedParameterJdbcTemplate jdbc) {
        this.reader=reader;
        this.catalog=catalog;
        this.jdbc=jdbc;
    }

    private record Key(String period,String company) {}
    private record Staff(String companyName, BigDecimal people, UUID rowId, UUID version) {}
    public record Row(String period,String companyId,String companyName,String currency,String unit,
                      String amount,String headcount,String perPerson, UUID staffRowId, UUID staffVersionId) {}

    private QuerySql.Compiled compile(UUID user,String dataset,DataQuery query) {
        var scope=reader.validate(user,dataset,query);
        return QuerySql.compile(catalog.dataset(dataset),query,scope.companyIds(),scope.versionIds());
    }

    public List<Row> read(UUID user,DataQuery salary,boolean wholeCompany) {
        var amounts=compile(user,"expense",salary);
        Map<Key,Staff> counts=new HashMap<>();
        if(wholeCompany && salary.versionIds()==null) {
            var staff=compile(user,"expense_staff",new DataQuery(salary.companyIds(),salary.periodFrom(),
                    salary.periodTo(),null,salary.releaseId(),List.of(),List.of(),1,50,null));
            jdbc.query("SELECT d.id,d.partition_version_id,c.name,d.period,d.company_id,d.values_json->>'headcount' AS people FROM fts_data_row d JOIN fts_company c ON c.id=d.company_id WHERE "+staff.where(),
                staff.parameters(),rs->{counts.put(new Key(rs.getString("period"),rs.getString("company_id")),new Staff(rs.getString("name"),rs.getBigDecimal("people"),rs.getObject("id",UUID.class),rs.getObject("partition_version_id",UUID.class)));});
        }
        var seen=new HashSet<Key>();
        var rows=jdbc.query("""
                SELECT d.period,d.company_id,c.name,d.currency,d.unit,
                       CASE WHEN COUNT(*)=COUNT(d.amount) THEN SUM(d.amount) END AS salary
                FROM fts_data_row d JOIN fts_company c ON c.id=d.company_id WHERE
                """+amounts.where()+" GROUP BY d.period,d.company_id,c.name,d.currency,d.unit ORDER BY d.period,d.company_id,d.currency,d.unit",
                amounts.parameters(),(rs,i)->{
                    var key=new Key(rs.getString("period"),rs.getString("company_id"));
                    seen.add(key);
                    var staff=counts.get(key);
                    var people=staff==null?null:staff.people();
                    var value=rs.getBigDecimal("salary");
                    var average=value==null || people==null || people.signum()<=0 ? null :
                            value.divide(people,2,RoundingMode.HALF_UP).toPlainString();
                    return new Row(key.period(),key.company(),rs.getString("name"),rs.getString("currency"),rs.getString("unit"),
                            value==null?null:value.toPlainString(),people==null?null:people.toPlainString(),average,
                            staff==null?null:staff.rowId(),staff==null?null:staff.version());
                });
        counts.forEach((key,staff)->{
            if(!seen.contains(key)) rows.add(new Row(key.period(),key.company(),staff.companyName(),null,null,null,
                    staff.people().toPlainString(),null,staff.rowId(),staff.version()));
        });
        rows.sort(Comparator.comparing(Row::period).thenComparing(Row::companyId));
        return rows;
    }
}
