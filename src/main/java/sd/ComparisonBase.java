package sd;

record ComparisonBase(String mode, String commit, String against) {
    static final ComparisonBase WORK = new ComparisonBase("work", null, null);
    static final ComparisonBase STAGED = new ComparisonBase("staged", null, null);
    static final ComparisonBase HEAD = new ComparisonBase("head", null, null);

    static ComparisonBase parse(String value) {
        return parse(value, null, null);
    }

    static ComparisonBase parse(String value, String commit, String against) {
        return switch (value) {
            case "work" -> WORK;
            case "staged" -> STAGED;
            case "head" -> HEAD;
            case "commit" -> new ComparisonBase(value, commitId(commit), against == null ? null : commitId(against));
            default -> throw new IllegalArgumentException("비교 기준을 확인해 주세요.");
        };
    }

    boolean usesBlob() {
        return mode.equals("staged") || mode.equals("commit");
    }

    private static String commitId(String value) {
        if (value == null || !value.matches("[0-9a-f]{40}|[0-9a-f]{64}")) {
            throw new IllegalArgumentException("커밋을 확인해 주세요.");
        }
        return value;
    }
}
