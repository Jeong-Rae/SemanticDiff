package sd;

record Change(String kind, String label, Range before, Range after) {
    record Range(int start, int end, int line, int endLine) {}
}
