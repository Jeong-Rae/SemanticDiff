package sd;

import java.util.List;

record DiffResponse(String before, String after, String mode, String message, List<Change> changes, List<Row> rows) {
    record Row(Integer left, Integer right, String kind) {}

    static DiffResponse unavailable(String message) {
        return new DiffResponse("", "", "binary", message, List.of(), List.of());
    }
}
