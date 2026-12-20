package sd;

enum ComparisonBase {
    WORK, STAGED, HEAD;

    static ComparisonBase parse(String value) {
        return switch (value) {
            case "work" -> WORK;
            case "staged" -> STAGED;
            case "head" -> HEAD;
            default -> throw new IllegalArgumentException("비교 기준을 확인해 주세요.");
        };
    }
}
