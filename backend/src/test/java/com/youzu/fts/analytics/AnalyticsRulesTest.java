package com.youzu.fts.analytics;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class AnalyticsRulesTest {
    private final ObjectMapper mapper=new ObjectMapper();
    private final AnalyticsRules rules=new AnalyticsRules(null,mapper);
    @Test void activationCannotTruncateAnOutOfRangeSignOrDefaultAnExplicitNullClassificationField() {
        ObjectNode valid=mapper.valueToTree(Map.of("revenueCategories",List.of("销售"),"costCategories",List.of("支出"),"revenueSign",1,"costSign",-1));
        assertThat(rules.configurationIssues("revenue-classification",valid)).isEmpty();
        var overflow=valid.deepCopy();
        overflow.put("costSign",4294967297L);
        assertThat(rules.configurationIssues("revenue-classification",overflow)).isNotEmpty();
        var unknown=valid.deepCopy();
        unknown.putNull("classificationField");
        assertThat(rules.configurationIssues("revenue-classification",unknown)).isNotEmpty();
    }
    @Test void publicationReadinessChecksConfigurationBeyondActiveStatus() {
        assertThat(rules.configurationIssues("revenue-classification",mapper.valueToTree(Map.of("revenueCategories",List.of("收入"),"costCategories",List.of("收入"),"revenueSign",1,"costSign",1)))).isNotEmpty();
        assertThat(rules.configurationIssues("cost-source",mapper.valueToTree(Map.of("dataset","expense")))).isNotEmpty();
        assertThat(rules.configurationIssues("investment-pnl",mapper.valueToTree(Map.of("accountCodes",List.of("6001","600101"),"sign",1)))).isNotEmpty();
        assertThat(rules.configurationIssues("investment-pnl",mapper.valueToTree(Map.of("accountCodes",List.of("600101","600102"),"sign",-1)))).isEmpty();
    }
}
