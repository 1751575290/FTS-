package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.auth.CurrentUser;
import com.youzu.fts.datasets.DatasetCatalog.Definition;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ImportValidation {
    public record Issue(String severity,String code,String sheet,int row,int column,String field,String label,String sourceValue,String message,String suggestion) {}
    public record Row(int row,String sheet,Map<String,Object> sourceValues,Map<String,Object> normalizedValues,List<WorkbookRows.Cell> cells,List<Issue> issues,String companyId,Map<String,Object> partition,String hash) {
        public boolean hasErrors(){return issues.stream().anyMatch(i->i.severity().equals("ERROR"));}
        public boolean hasWarnings(){return issues.stream().anyMatch(i->i.severity().equals("WARNING"));}
    }
    private final JdbcTemplate jdbc;private final ImportJson json;
    public ImportValidation(JdbcTemplate jdbc,ImportJson json){this.jdbc=jdbc;this.json=json;}
    public JsonNode snapshot(CurrentUser user){return snapshot(user,"");}
    JsonNode snapshot(CurrentUser user,String dataset){
        String targetType=switch(dataset){case "account_chart"->"accounts";case "fund_master"->"funds";default->"";};
        var masters=new LinkedHashMap<String,Map<String,Object>>();
        var references=new LinkedHashMap<String,Map<String,String>>();
        var mappings=new ArrayList<Map<String,Object>>();
        var companies=jdbc.queryForList("SELECT id FROM fts_company WHERE active",String.class);
        for(String company:user.companyIds()) {
            for(var row:jdbc.queryForList("SELECT DISTINCT ON(type,record_id) type,record_id,id,data,version,name FROM fts_master_record WHERE company_id=? ORDER BY type,record_id,version DESC",company)) {
                // A reference-set import writes the canonical record even for a new partition.
                // Keep this separate from the active lookup below, which may contain partition IDs.
                if(targetType.equals(row.get("type")))
                    masters.computeIfAbsent(company,key->new LinkedHashMap<>()).put(row.get("record_id").toString(),
                        Map.of("name",row.get("name"),"version",row.get("version")));
                if(json.read(row.get("data")).path("active").asText("true").equals("false"))continue;
                if(row.get("type").equals("mappings")){mappings.add(Map.of("companyId",company,"versionId",row.get("id").toString(),"recordId",row.get("record_id"),"data",json.read(row.get("data"))));continue;}
                references.computeIfAbsent(company+"|"+row.get("type"),key->new LinkedHashMap<>()).put(String.valueOf(row.get("record_id")),String.valueOf(row.get("id")));
            }
            for(var row:jdbc.queryForList("SELECT d.dataset,d.values_json,d.partition_version_id FROM fts_data_row d JOIN fts_data_partition p ON p.active_version_id=d.partition_version_id WHERE d.company_id=? AND d.dataset IN ('account_chart','fund_master')",company)) {
                boolean account=row.get("dataset").equals("account_chart");String id=json.read(row.get("values_json")).path(account?"accountCode":"fundId").asText();
                references.computeIfAbsent(company+(account?"|accounts":"|funds"),key->new LinkedHashMap<>()).put(id,String.valueOf(row.get("partition_version_id")));
            }
        }
        return json.read(json.write(Map.of("companies",companies,"grantedCompanies",user.companyIds(),"references",references,"mappings",mappings,"masters",masters)));
    }
    private record Normalized(Map<String,Object> raw,Map<String,Object> values,List<Issue> issues,List<JsonNode> fields) {}
    private Normalized normalizeFields(Definition definition,String sheet,int row,List<WorkbookRows.Cell> cells,JsonNode supplied) {
        Map<String,Object> raw=new LinkedHashMap<>(),values=new LinkedHashMap<>();List<Issue> issues=new ArrayList<>();List<JsonNode> fields=new ArrayList<>();definition.fields().forEach(fields::add);
        Map<Integer,WorkbookRows.Cell> byColumn=new LinkedHashMap<>();cells.forEach(cell->byColumn.put(cell.column(),cell));
        for(WorkbookRows.Cell cell:cells)raw.put(cell.column()<=fields.size()?fields.get(cell.column()-1).path("key").asText():"sourceC"+cell.column(),cell.value());
        for(int i=0;i<fields.size();i++) {
            JsonNode field=fields.get(i);String key=field.path("key").asText(),label=field.path("label").asText();WorkbookRows.Cell cell=byColumn.get(i+1);
            String value=cell==null?null:cell.value(),original=value;
            if(present(value)&&supplied.hasNonNull(key)&&!value.equals(supplied.path(key).asText()))issue(issues,"SOURCE_CONTEXT_CONFLICT",sheet,row,i+1,key,label,original,"上传上下文与已提供的源字段冲突；保留源值","选择一致上下文或人工更正来源");
            if(!present(value)&&supplied.hasNonNull(key))value=supplied.path(key).asText();
            if(field.has("sourceConstant")){String constant=field.path("sourceConstant").asText();if(present(value)&&!value.equals(constant))issue(issues,"SOURCE_CONSTANT_CONFLICT",sheet,row,i+1,key,label,original,"填报值与源表头明确的固定口径冲突","核对来源口径后修订模板值");value=constant;}
            if(cell!=null&&cell.type().equals("e")){issue(issues,"SOURCE_CELL_ERROR",sheet,row,i+1,key,label,original,"源单元格包含Excel错误","更正源值后重新上传");value=null;}
            if(cell!=null&&cell.formula()!=null&&!present(cell.cachedValue())){issue(issues,"FORMULA_CACHE_MISSING",sheet,row,i+1,key,label,original,"公式缓存缺失；系统不执行公式","在可信来源中计算并保存缓存，或填入确认值");value=null;}
            if(present(value))try {
                switch(field.path("type").asText()) {
                    case "decimal" -> {BigDecimal decimal=new BigDecimal(value);long integerDigits=Math.max((long)decimal.precision()-decimal.scale(),0);if(decimal.precision()>38||decimal.scale()>18||integerDigits>38)throw new DecimalLimit();value=decimal.toPlainString();}
                    case "period" -> {if(!value.matches("\\d{4}-\\d{2}"))throw new IllegalArgumentException();YearMonth.parse(value);}
                    case "date" -> LocalDate.parse(value);
                    case "integer" -> value=String.valueOf(new BigDecimal(value).intValueExact());
                    case "boolean" -> {if(!Set.of("true","false").contains(value))throw new IllegalArgumentException();}
                    default -> {}
                }
                if(value.length()>32767){issue(issues,"UNSUPPORTED_CELL_OUTPUT",sheet,row,i+1,key,label,original,"文本超过Excel单元格长度限制，完整原值保留","缩短数据字段并保留附属证据");value=null;}
                int maximum=dimensionLimit(key,definition.id());if(value!=null&&value.length()>maximum){issue(issues,"VALUE_TOO_LONG",sheet,row,i+1,key,label,original,"字段超出固定存储长度限制："+maximum,"使用已确认编码或修订字段内容");value=null;}
            }catch(DecimalLimit limit){issue(issues,"DECIMAL_LIMIT",sheet,row,i+1,key,label,original,"十进制精度最多38位，小数最多18位，整数最多38位；不舍入","确认业务精度后提供受支持值");value=null;}
            catch(RuntimeException invalid){issue(issues,"INVALID_"+field.path("type").asText().toUpperCase(),sheet,row,i+1,key,label,original,"字段格式不符合固定模板","按照模板说明更正格式");value=null;}
            boolean conditional=field.has("requiredWhenPresent")&&present(raw.get(field.path("requiredWhenPresent").asText()));
            if((field.path("required").asBoolean()||conditional)&&!present(value))issue(issues,"REQUIRED_FIELD",sheet,row,i+1,key,label,original,"必填字段或对应指标币种缺失","填写明确值，不以零代替缺失");
            if(present(value)&&field.has("allowedValues")){boolean found=false;for(var allowed:field.path("allowedValues"))if(allowed.asText().equals(value))found=true;if(!found)issue(issues,"UNSUPPORTED_VALUE",sheet,row,i+1,key,label,original,"值不在固定允许范围","按照模板说明选择允许值");}
            values.put(key,present(value)?value:null);
        }
        return new Normalized(raw,values,issues,fields);
    }
    public void indexChartReference(Set<String> index,Definition definition,String sheet,int row,List<WorkbookRows.Cell> cells,JsonNode supplied){
        var normalized=normalizeFields(definition,sheet,row,cells,supplied);String key=chartKey(normalized.values(),text(normalized.values(),"accountCode"));
        if(normalized.issues().isEmpty()&&key!=null)index.add(key);
    }
    public Row validate(Definition definition,String sheet,int row,List<WorkbookRows.Cell> cells,JsonNode supplied,JsonNode snapshot,Set<String> chartCodes,Set<String> seen) {
        var normalized=normalizeFields(definition,sheet,row,cells,supplied);var raw=normalized.raw();var values=normalized.values();var issues=normalized.issues();var fields=normalized.fields();
        if(cells.stream().anyMatch(c->c.column()>fields.size()&&(present(c.value())||c.formula()!=null)))issue(issues,"UNMAPPED_COLUMN",sheet,row,fields.size()+1,"","",null,"额外列有值或公式，未静默删除","使用完整且匹配版本的固定模板");
        String company=text(values,values.containsKey("companyId")?"companyId":"reportingCompanyId");
        boolean known=contains(snapshot.path("companies"),company),granted=contains(snapshot.path("grantedCompanies"),company);
        if(present(company)&&!known)issue(issues,"UNKNOWN_COMPANY",sheet,row,column(fields,values.containsKey("companyId")?"companyId":"reportingCompanyId"),"companyId","公司",company,"公司编码未确认","由主数据管理员确认编码后重新上传");
        if(known&&!granted)issue(issues,"COMPANY_FORBIDDEN",sheet,row,column(fields,values.containsKey("companyId")?"companyId":"reportingCompanyId"),"companyId","公司",company,"无权导入该公司数据","确认公司授权");
        if(known&&granted) {
            if(Set.of("account_chart","fund_master").contains(definition.id())){
                boolean chart=definition.id().equals("account_chart");
                String field=chart?"accountCode":"fundId",code=text(values,field);
                if(present(code)){
                    var previous=snapshot.path("masters").path(company).path(code);
                    if(previous.has("version")){
                        String label=chart?"科目":"基金";
                        issues.add(new Issue("WARNING","MASTER_REPLACEMENT",sheet,row,column(fields,field),field,label+"编码",code,
                            "将覆盖"+label+" "+code+" · "+previous.path("name").asText()+"（第 "+previous.path("version").asInt()+" 版）",
                            "请核对同公司同编码的主数据，确认后生效"));
                    }
                }
            }
            if(definition.id().equals("account_chart"))validateChart(values,chartCodes,issues,sheet,row,fields);
            else reference(values,"accountCode","accounts","UNKNOWN_ACCOUNT",company,snapshot,issues,sheet,row,fields);
            for(var entry:Map.of("projectId","projects","departmentId","departments","counterpartyId","counterparties","investeeId","counterparties","fundId","funds").entrySet())if(!(definition.id().equals("fund_master")&&entry.getKey().equals("fundId")))reference(values,entry.getKey(),entry.getValue(),"UNKNOWN_REFERENCE",company,snapshot,issues,sheet,row,fields);
        }
        if(Set.of("account_chart","fund_master").contains(definition.id())){String reference=definition.id().equals("account_chart")?text(values,"accountCode"):text(values,"fundId");if(present(reference)&&!seen.add("reference|"+company+"|"+reference))issue(issues,"DUPLICATE_REFERENCE",sheet,row,column(fields,definition.id().equals("account_chart")?"accountCode":"fundId"),definition.id().equals("account_chart")?"accountCode":"fundId","参考编码",reference,"同批参考编码重复，不能选择其中一条","核对并保留唯一明确记录");}
        String account=text(values,"accountCode"),name=text(values,"accountName");if(present(account)&&present(name)&&name.matches("^[0-9]+\\\\.*")&&!name.substring(0,name.indexOf('\\')).equals(account))issue(issues,"ACCOUNT_CODE_CONFLICT",sheet,row,column(fields,"accountCode"),"accountCode","科目编码",account,"科目编码与显示路径不一致；两者均保留","人工核对原始科目");
        if(definition.id().equals("expense_staff")) {
            String count=text(values,"headcount");
            if(present(count) && !count.matches("[0-9]+(?:\\.0+)?"))
                issue(issues,"INVALID_HEADCOUNT",sheet,row,3,"headcount","全体人数",count,"人数必须为非负整数","请核对全体人数");
            if(!seen.add("staff|"+company+"|"+text(values,"period")))
                issue(issues,"DUPLICATE_HEADCOUNT",sheet,row,3,"headcount","全体人数",count,"同公司同月人数重复","每家公司每月仅保留一行");
        }
        TaxImportRules.validate(definition,values,seen,issues,sheet,row);
        Map<String,Object> partition=new LinkedHashMap<>();partition.put("dataset",definition.id());for(var field:definition.manifest().path("partitionFields")){String key=field.asText();if(!present(values.get(key))){partition=null;break;}partition.put(key,values.get(key));}
        String hash=ImportJson.hash(json.write(values));if(!seen.add(hash))issues.add(new Issue("WARNING","DUPLICATE_FACT",sheet,row,1,"","",null,"发现内容相同的候选行，未删除","确认是否是合法重复业务"));
        return new Row(row,sheet,raw,values,List.copyOf(cells),List.copyOf(issues),known?company:null,partition,hash);
    }
    private void reference(Map<String,Object> values,String field,String type,String code,String company,JsonNode snapshot,List<Issue> issues,String sheet,int row,List<JsonNode> fields){
        String value=text(values,field);if(!present(value))return;Set<String> targets=new HashSet<>();boolean invalidMapping=false;
        for(var mapping:snapshot.path("mappings")){var data=mapping.path("data");if(!mapping.path("companyId").asText().equals(company)||!data.path("status").asText().equals("ACTIVE")||!data.path("field").asText().equals(field)||!data.path("sourceValue").asText().equals(value))continue;
            if(!data.path("targetType").asText().equals(type)){issue(issues,"MAPPING_TYPE_CONFLICT",sheet,row,column(fields,field),field,field,value,"已批准映射的目标类型与字段不匹配","修订版本化映射的targetType");invalidMapping=true;}else targets.add(data.path("targetId").asText());
        }
        if(invalidMapping)return;if(targets.size()>1){issue(issues,"MAPPING_CONFLICT",sheet,row,column(fields,field),field,field,value,"同一来源编码存在多个已批准目标，未自动选择","修订映射版本使目标唯一");return;}
        if(targets.size()==1){String target=targets.iterator().next();if(!snapshot.path("references").path(company+"|"+type).has(target)){issue(issues,"UNKNOWN_MAPPING_TARGET",sheet,row,column(fields,field),field,field,value,"映射目标未在已确认主数据中找到","先确认目标主数据再应用映射");return;}values.put(field,target);value=target;}
        if(!snapshot.path("references").path(company+"|"+type).has(value))issue(issues,code,sheet,row,column(fields,field),field,field,value,"编码未在已确认主数据中找到","通过精确编码或已批准映射确认后重新上传");
    }
    private static int dimensionLimit(String field,String dataset){if(Set.of("account_chart","fund_master").contains(dataset)){if(Set.of("accountCode","fundId").contains(field))return 80;if(Set.of("accountName","fundName").contains(field))return 200;}return switch(field){case "companyId","reportingCompanyId"->80;case "ledger","accountCode","counterpartyId","departmentId","referenceSetId"->100;case "currency","amountCurrency","unit","cashCurrency","netAssetsCurrency","revenueCurrency","netProfitCurrency"->40;case "projectId","fundId","category","fundCategory","accountType"->160;default->32767;};}
    private String chartKey(Map<String,Object> values,String code){String company=text(values,"reportingCompanyId"),referenceSet=text(values,"referenceSetId");return present(company)&&present(referenceSet)&&present(code)?json.write(List.of(company,referenceSet,code)):null;}
    private void validateChart(Map<String,Object> values,Set<String> codes,List<Issue> issues,String sheet,int row,List<JsonNode> fields){String code=text(values,"accountCode");if(!present(code))return;if(!code.matches("[0-9]{4}(?:[0-9]{2}){0,4}")){issue(issues,"INVALID_ACCOUNT_CODE",sheet,row,column(fields,"accountCode"),"accountCode","科目编码",code,"科目编码须符合4/6/8/10/12位层级","保留前导零并核对五级编码");return;}String parent=code.length()==4?null:code.substring(0,code.length()-2);String parentKey=chartKey(values,parent);if(parent!=null&&(parentKey==null||!codes.contains(parentKey)))issue(issues,"MISSING_ACCOUNT_PARENT",sheet,row,column(fields,"accountCode"),"accountCode","科目编码",code,"同一公司和参考集中缺少上级科目","补齐该公司、该参考集的完整层级，不借用其他分区科目");if(present(values.get("parentAccountCode"))&&!values.get("parentAccountCode").equals(parent))issue(issues,"ACCOUNT_PARENT_CONFLICT",sheet,row,column(fields,"parentAccountCode"),"parentAccountCode","上级科目",text(values,"parentAccountCode"),"上级编码与层级模式不一致","核对后重新提交");values.put("parentAccountCode",parent);values.put("accountLevel",String.valueOf((code.length()-2)/2));}
    static boolean present(Object value){return value!=null&&!String.valueOf(value).isBlank();}
    static String text(Map<String,?> values,String key){Object value=values.get(key);return value==null?null:String.valueOf(value);}
    private static boolean contains(JsonNode array,String value){if(value==null)return false;for(var item:array)if(item.asText().equals(value))return true;return false;}
    private static int column(List<JsonNode> fields,String key){for(int i=0;i<fields.size();i++)if(fields.get(i).path("key").asText().equals(key))return i+1;return 1;}
    public static void issue(List<Issue> issues,String code,String sheet,int row,int column,String field,String label,String value,String message,String suggestion){issues.add(new Issue("ERROR",code,sheet,row,column,field,label,value,message,suggestion));}
    private static class DecimalLimit extends RuntimeException {}
}
