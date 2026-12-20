package sd;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.DisplayNameGeneration;
import org.junit.jupiter.api.DisplayNameGenerator;
import org.junit.jupiter.api.Test;

@DisplayName("소스 변경 비교")
@DisplayNameGeneration(DisplayNameGenerator.ReplaceUnderscores.class)
class DiffTest {
    @Test
    void 메서드를_이동하면_변경_전후의_원본_위치를_연결합니다() {
        String before = "class A {\n void first() { run(); }\n void last() { stop(); }\n}";
        String after = "class A {\n void last() { stop(); }\n void first() { run(); }\n}";

        var changes = new JavaChanges(before, after).analyze();

        assertThat(changes).filteredOn(change -> change.kind().equals("move")).singleElement().satisfies(move -> {
            String original = before.substring(move.before().start(), move.before().end());
            String moved = after.substring(move.after().start(), move.after().end());
            assertThat(moved).isEqualTo(original);
            assertThat(move.after().line()).isNotEqualTo(move.before().line());
        });
    }

    @Test
    void 클래스를_추가하면_하위_선언을_하나로_묶습니다() {
        String source = "package org.example;\nclass Sample { int a; void run() {} }";

        var changes = new JavaChanges("", source).analyze();

        assertThat(changes).singleElement().satisfies(change -> {
            assertThat(change.kind()).isEqualTo("insert");
            assertThat(change.after()).isEqualTo(new Change.Range(21, source.length(), 2, 2));
        });
    }

    @Test
    void 자바_구문이_깨져도_텍스트_변경을_확인할_수_있습니다() {
        byte[] before = "class A {}".getBytes(UTF_8);
        byte[] after = "class A { int x = ;".getBytes(UTF_8);

        var result = SourceDiff.compare("A.java", before, after);

        assertThat(result.mode()).isEqualTo("text");
        assertThat(result.rows()).containsExactly(new DiffResponse.Row(1, 1, "update"));
    }

    @Test
    void 레코드_구성_요소가_바뀌면_구조_변경이나_텍스트_비교로_표시합니다() {
        byte[] before = "record A(int value) {}".getBytes(UTF_8);
        byte[] after = "record A(long count) {}".getBytes(UTF_8);

        var result = SourceDiff.compare("A.java", before, after);

        assertThat(result.mode().equals("text") || !result.changes().isEmpty()).isTrue();
    }

    @Test
    void 자바_21_패턴_스위치_안의_변경을_분석합니다() {
        String source = """
                class A {
                    int size(Object value) {
                        return switch (value) {
                            case String s -> s.length();
                            default -> 0;
                        };
                    }
                }
                """;

        var result = SourceDiff.compare("A.java", source.getBytes(UTF_8),
                source.replace("-> 0", "-> 1").getBytes(UTF_8));

        assertThat(result.mode()).isEqualTo("ast");
        assertThat(result.changes()).anyMatch(change -> change.kind().equals("update")
                && change.after() != null && change.after().line() == 5);
    }

    @Test
    void 일반_텍스트에서_추가한_줄과_기존_줄을_구분합니다() {
        byte[] before = "one\ntwo\n".getBytes(UTF_8);
        byte[] after = "one\nnew\ntwo\n".getBytes(UTF_8);

        var result = SourceDiff.compare("notes.txt", before, after);

        assertThat(result.rows()).containsExactly(new DiffResponse.Row(1, 1, "equal"),
                new DiffResponse.Row(null, 2, "insert"), new DiffResponse.Row(2, 3, "equal"));
    }
}
