package com.youzu.fts.imports;

import com.fasterxml.jackson.databind.JsonNode;
import com.youzu.fts.datasets.DatasetCatalog.Definition;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.apache.poi.ss.util.CellReference;

/** Literal, versioned helper content shared by template generation and import validation. */
final class TemplateWorkbookLayout {
    static final String SCOPE_POLICY_VERSION="fixed-workbook-scope-v2";
    private TemplateWorkbookLayout() {}

    static List<String> headers(Definition definition) {
        List<String> result=new ArrayList<>();definition.fields().forEach(field->result.add(field.path("key").asText()));return result;
    }

    static String sample(JsonNode field) {
        if(field.has("sourceConstant"))return field.path("sourceConstant").asText();
        return switch(field.path("type").asText()) {
            case "decimal" -> "123.45";
            case "period" -> "2025-12";
            case "date" -> "2025-12-31";
            case "integer" -> "1";
            case "boolean" -> "false";
            default -> field.has("allowedValues")?field.path("allowedValues").get(0).asText():"SYNTHETIC-EXAMPLE";
        };
    }

    static List<List<String>> instructions(Definition definition,boolean legacy) {
        List<List<String>> result=new ArrayList<>();
        if(legacy)result.add(List.of(definition.manifest().path("name").asText()+" v1"));
        definition.manifest().path("instructions").forEach(note->result.add(List.of(note.asText())));
        if(legacy)for(String note:List.of("这是待校验的迁移候选数据；更正后仍需服务端验证及显式应用。","原始来源链接为未验证元数据，需原件哈希核验后才能称为已验证溯源。","超长文本的数据单元格留空并附批注，完整内容保留在来源证据中；此类问题必须更正。"))result.add(List.of(note));
        return result;
    }

    static boolean literalRow(int row,List<WorkbookRows.Cell> cells,List<String> expected) {
        Set<Integer> seen=new HashSet<>();
        for(var cell:cells) {
            if(!seen.add(cell.column())||!cell.address().equals(CellReference.convertNumToColString(cell.column()-1)+row)||cell.formula()!=null)return false;
            if(cell.column()>expected.size()) {if(cell.value()!=null&&!cell.value().isEmpty())return false;}
            else if(!expected.get(cell.column()-1).equals(cell.value()))return false;
        }
        for(int column=1;column<=expected.size();column++)if(!seen.contains(column))return false;
        return true;
    }

    static boolean allowedMetadata(Definition definition,String key,String value) {
        if(value==null)return false;
        return switch(key) {
            case "templateId" -> definition.manifest().path("id").asText().equals(value);
            case "templateVersion" -> String.valueOf(definition.version()).equals(value);
            case "sourceSha256" -> value.matches("[0-9a-f]{64}");
            case "normalizationRuleVersion" -> value.equals("legacy-v1");
            case "lineageTrust" -> value.equals("UNVERIFIED_IMPORT_METADATA");
            case "migrationStatus" -> Set.of("PROVISIONAL","INVALID").contains(value);
            default -> false;
        };
    }

    static final class Helpers {
        private final Candidate notes,legacyNotes,examples;
        Helpers(Definition definition) {
            notes=new Candidate(instructions(definition,false));legacyNotes=new Candidate(instructions(definition,true));
            List<String> samples=new ArrayList<>();definition.fields().forEach(field->samples.add(sample(field)));
            examples=new Candidate(List.of(headers(definition),samples));
        }
        void accept(String sheet,int row,List<WorkbookRows.Cell> cells) {
            if(sheet.equals("说明")){notes.accept(row,cells);legacyNotes.accept(row,cells);}
            else if(sheet.equals("示例"))examples.accept(row,cells);
        }
        List<String> invalidSheets(List<String> sheets,boolean legacyLayout) {
            List<String> invalid=new ArrayList<>();
            if(sheets.contains("说明")&&!notes.complete()&&!(legacyLayout&&legacyNotes.complete()))invalid.add("说明");
            if(sheets.contains("示例")&&!examples.complete())invalid.add("示例");
            return invalid;
        }
    }

    private static final class Candidate {
        private final List<List<String>> expected;
        private final Set<Integer> rows=new HashSet<>();
        private boolean matches=true;
        Candidate(List<List<String>> expected){this.expected=expected;}
        void accept(int row,List<WorkbookRows.Cell> cells) {
            if(row<1||row>expected.size()||!rows.add(row)||!literalRow(row,cells,expected.get(row-1)))matches=false;
        }
        boolean complete(){return matches&&rows.size()==expected.size();}
    }
}
