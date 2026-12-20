package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.util.ArrayList;
import java.util.List;
import org.eclipse.jgit.diff.Edit;
import org.eclipse.jgit.diff.HistogramDiff;
import org.eclipse.jgit.diff.RawText;
import org.eclipse.jgit.diff.RawTextComparator;

record DiffResponse(String before, String after, String mode, String message, List<Change> changes, List<Row> rows) {
    record Row(Integer left, Integer right, String kind) {}

    static DiffResponse unavailable(String message) {
        return new DiffResponse("", "", "binary", message, List.of(), List.of());
    }

    static DiffResponse compare(String path, byte[] left, byte[] right) {
        if (RawText.isBinary(left) || RawText.isBinary(right)) return unavailable("바이너리 파일입니다.");
        String before;
        String after;
        try {
            before = UTF_8.newDecoder().decode(ByteBuffer.wrap(left)).toString();
            after = UTF_8.newDecoder().decode(ByteBuffer.wrap(right)).toString();
        } catch (CharacterCodingException e) {
            return unavailable("UTF-8로 읽을 수 없는 파일입니다.");
        }
        boolean java = path.endsWith(".java");
        var rows = align(new RawText(left), new RawText(right), java);
        String message = "텍스트 비교";
        if (java) {
            try {
                var changes = Change.analyze(before, after);
                if (changes.isEmpty() && rows.stream().anyMatch(row ->
                        !row.kind.equals("equal") && !row.kind.equals("format"))) {
                    return new DiffResponse(before, after, "text",
                            "AST에서 변경 위치를 찾지 못해 텍스트로 표시합니다.", changes, rows);
                }
                return new DiffResponse(before, after, "ast", "", changes, rows);
            } catch (RuntimeException | StackOverflowError e) {
                message = "Java 구조 분석에 실패해 텍스트로 표시합니다.";
            }
        }
        return new DiffResponse(before, after, "text", message, List.of(), rows);
    }

    private static List<Row> align(RawText left, RawText right, boolean java) {
        var rows = new ArrayList<Row>();
        int a = 0;
        int b = 0;
        for (var edit : new HistogramDiff().diff(RawTextComparator.DEFAULT, left, right)) {
            while (a < edit.getBeginA()) rows.add(new Row(++a, ++b, "equal"));
            while (a < edit.getEndA() && b < edit.getEndB()) {
                String original = left.getString(a);
                String changed = right.getString(b);
                boolean indentation = java && !original.equals(changed)
                        && original.strip().equals(changed.strip());
                rows.add(new Row(++a, ++b, indentation ? "format" : "update"));
            }
            // HistogramDiff can anchor on the last of several identical closing braces.
            // Close the edited block first, then show the adjacent insertion or deletion.
            int endA = edit.getEndA();
            int endB = edit.getEndB();
            if (java && edit.getType() == Edit.Type.REPLACE
                    && (a < endA || b < endB) && endA < left.size() && endB < right.size()
                    && left.getString(a).strip().equals("}")
                    && RawTextComparator.DEFAULT.equals(left, a, right, b)
                    && RawTextComparator.DEFAULT.equals(left, endA, right, endB)) {
                rows.add(new Row(++a, ++b, "equal"));
                endA++;
                endB++;
            }
            while (a < endA) rows.add(new Row(++a, null, "delete"));
            while (b < endB) rows.add(new Row(null, ++b, "insert"));
        }
        while (a < left.size()) rows.add(new Row(++a, ++b, "equal"));
        return rows;
    }
}
