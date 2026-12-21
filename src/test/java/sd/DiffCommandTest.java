package sd;

import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.Files.writeString;
import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class DiffCommandTest {
    @TempDir Path root;
    private final ByteArrayOutputStream output = new ByteArrayOutputStream();
    private final ByteArrayOutputStream errors = new ByteArrayOutputStream();
    private DiffCommand cli;

    @BeforeEach
    void setup() throws Exception {
        git("init", "-q");
        cli = new DiffCommand(root, new PrintStream(output), new PrintStream(errors));
    }

    @Test
    void linksEditsToMovesAndKeepsSummarySourceFree() throws Exception {
        var file = root.resolve("A.java");
        writeString(file, "class A {\n void first() { run(1); }\n void last() { stop(); }\n}\n");
        git("add", ".");
        writeString(file, "class A {\n void last() { stop(); }\n void first() { run(2); }\n}\n");
        String summary = invoke(0, "diff", "--summary", "--json", "--color=always");
        assertThat(summary).doesNotContain("run(", "lines", "\033");
        var report = JsonParser.parseString(summary).getAsJsonObject();
        assertThat(report.get("schemaVersion").getAsInt()).isOne();
        var changes = report.getAsJsonArray("files").get(0).getAsJsonObject().getAsJsonArray("changes");
        assertThat(changes.size()).isEqualTo(2);
        var first = changes.get(0).getAsJsonObject();
        var second = changes.get(1).getAsJsonObject();
        boolean moved = first.get("kind").getAsString().equals("move");
        assertThat((moved ? second : first).get("parentId")).isEqualTo((moved ? first : second).get("id"));
        assertThat(invoke(0, "diff", "--symbol", "A.first", "-U0"))
                .contains("@@ >~ METHOD A.first() -2,1 +3,1 @@", "- void first()", "+ void first()")
                .doesNotContain("last()", "LITERAL");
        assertThat(invoke(1, "diff", "--kind=update", "--exit-code", "--json", "--unified=0"))
                .contains("\"parentId\":null", "run(2)").doesNotContain("stop()");
        assertThat(invoke(0, "diff", "--quiet", "--symbol=missing")).isEmpty();
    }

    @Test
    void comparesTheRightVersionsFromSubdirectories() throws Exception {
        var folder = Files.createDirectory(root.resolve("src"));
        var file = folder.resolve("some file.txt");
        writeString(file, "original");
        git("add", ".");
        git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "init");
        writeString(file, "staged");
        git("add", ".");
        writeString(file, "working");
        cli = new DiffCommand(folder, new PrintStream(output), new PrintStream(errors));
        assertThat(invoke(0, "diff", "--", "some file.txt")).contains("-staged", "+working");
        assertThat(invoke(0, "diff", "--cached")).contains("-original", "+staged");
        assertThat(invoke(0, "diff", "HEAD")).contains("-original", "+working");
        assertThat(invoke(0, "diff", "--staged", "--name-only")).isEqualTo("src/some file.txt\n");
        assertThat(invoke(1, "diff", "--quiet")).isEmpty();
        assertThat(invoke(0, "diff", "--exit-code", "--", "other")).isEmpty();
    }

    @Test
    void reportsBinaryAndTextFallback() throws Exception {
        Files.write(root.resolve("raw"), new byte[]{0, 1});
        writeString(root.resolve("Bad.java"), "class Bad { int x = ;");
        git("add", ".");
        assertThat(invoke(0, "diff", "--cached", "--stat", "--json"))
                .contains("\"mode\":\"binary\"", "\"mode\":\"text\"").doesNotContain("changes");
    }

    @Test
    void distinguishesUsageAndGitErrors() {
        assertThat(invoke(2, "diff", "HEAD", "--cached")).isEmpty();
        assertThat(invoke(2, "diff", "--kind=oops")).isEmpty();
        assertThat(invoke(2, "diff", "-U-1")).isEmpty();
        assertThat(invoke(3, "diff", "HEAD", "--json")).isEmpty();
        assertThat(errors.toString(UTF_8)).contains("sd:");
    }

    @Test
    void optsIntoIndentation() throws Exception {
        var file = root.resolve("A.java");
        writeString(file, "class A {\n int x;\n}");
        git("add", ".");
        writeString(file, "class A {\n    int x;\n}");
        assertThat(invoke(0, "diff", "--summary")).doesNotContain("= LINE");
        assertThat(invoke(0, "diff", "--summary", "--include-format")).contains("= LINE L2 → L2");
    }

    private String invoke(int expected, String... args) {
        output.reset();
        errors.reset();
        int code = cli.run(args);
        assertThat(code).as(errors.toString(UTF_8)).isEqualTo(expected);
        return output.toString(UTF_8);
    }

    private void git(String... args) throws Exception {
        var command = new ProcessBuilder("git").directory(root.toFile()).inheritIO();
        command.command().addAll(List.of(args));
        assertThat(command.start().waitFor()).isZero();
    }
}
