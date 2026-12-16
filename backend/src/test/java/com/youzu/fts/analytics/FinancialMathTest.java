package com.youzu.fts.analytics;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class FinancialMathTest {
    @Test void exactDecimalsAndNegativeAdjustmentsRemainExact() {
        assertThat(FinancialMath.sum(List.of(new BigDecimal("0.10"),new BigDecimal("0.20"),new BigDecimal("-0.05")))).isEqualByComparingTo("0.25");
    }
    @Test void grossProfitAndMarginUseApprovedCostWithoutExpenseDoubleCounting() {
        assertThat(FinancialMath.difference(new BigDecimal("123.45"),new BigDecimal("23.45"))).isEqualByComparingTo("100.00");
        assertThat(FinancialMath.percent(new BigDecimal("60"),new BigDecimal("100"))).isEqualByComparingTo("60.0000");
    }
    @Test void noDataAndZeroDenominatorAreUnknownWhileActualZeroIsZero() {
        assertThat(FinancialMath.sum(List.of())).isNull();
        assertThat(FinancialMath.percent(BigDecimal.ONE,BigDecimal.ZERO)).isNull();
        assertThat(FinancialMath.difference(BigDecimal.ONE,null)).isNull();
        assertThat(FinancialMath.sum(List.of(BigDecimal.ZERO))).isEqualByComparingTo("0");
    }
    @Test void ratiosRoundOnlyAtPresentationPrecision() {
        assertThat(FinancialMath.percent(BigDecimal.ONE,new BigDecimal("3"))).isEqualByComparingTo("33.3333");
    }
}
