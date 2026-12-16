package com.youzu.fts.analytics;

import java.math.BigDecimal;
import java.util.Collection;
import java.math.RoundingMode;

public final class FinancialMath {
    private FinancialMath() {}
    public static BigDecimal sum(Collection<BigDecimal> amounts) {
        if (amounts.isEmpty() || amounts.stream().anyMatch(java.util.Objects::isNull)) return null;
        return amounts.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
    }
    public static BigDecimal difference(BigDecimal left, BigDecimal right) {
        return left == null || right == null ? null : left.subtract(right);
    }
    public static BigDecimal percent(BigDecimal numerator, BigDecimal denominator) {
        return numerator == null || denominator == null || denominator.signum() == 0
            ? null : numerator.multiply(new BigDecimal("100")).divide(denominator,4,RoundingMode.HALF_UP);
    }
}
