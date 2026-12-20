package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.util.List;
import org.eclipse.jgit.diff.RawText;
import sd.DiffResponse.Row;

record SourceDiff(String before, String after, List<Row> rows) {
    static DiffResponse compare(String path, byte[] left, byte[] right) {
        if (RawText.isBinary(left) || RawText.isBinary(right)) return DiffResponse.unavailable("바이너리 파일입니다.");
        boolean java = path.endsWith(".java");
        try {
            var diff = new SourceDiff(decode(left), decode(right), LineAlignment.align(left, right, java));
            return java ? diff.analyzeJava() : diff.text("텍스트 비교");
        } catch (CharacterCodingException e) {
            return DiffResponse.unavailable("UTF-8로 읽을 수 없는 파일입니다.");
        }
    }

    private static String decode(byte[] source) throws CharacterCodingException {
        return UTF_8.newDecoder().decode(ByteBuffer.wrap(source)).toString();
    }

    private DiffResponse analyzeJava() {
        try {
            var changes = new JavaChanges(before, after).analyze();
            if (changes.isEmpty() && hasContentEdits()) {
                return text("AST에서 변경 위치를 찾지 못해 텍스트로 표시합니다.");
            }
            return new DiffResponse(before, after, "ast", "", changes, rows);
        } catch (RuntimeException | StackOverflowError e) {
            return text("Java 구조 분석에 실패해 텍스트로 표시합니다.");
        }
    }

    private boolean hasContentEdits() {
        return rows.stream().anyMatch(row -> !row.kind().equals("equal") && !row.kind().equals("format"));
    }

    private DiffResponse text(String message) {
        return new DiffResponse(before, after, "text", message, List.of(), rows);
    }
}
