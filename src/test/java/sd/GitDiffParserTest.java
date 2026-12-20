package sd;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class GitDiffParserTest {
    @Test
    void keepsCountsAlignedAcrossRenamesAndBinaryFiles() {
        var output = String.join("\0",
                ":100644 100644 a b R095", "old.java", "new.java",
                ":100644 100644 c d M", "image.png",
                ":100644 100644 e f M", "한글\t파일.txt",
                "3\t2\t", "old.java", "new.java",
                "-\t-\timage.png", "7\t1\t한글\t파일.txt", "");

        var changes = GitDiffParser.parse(output.getBytes(UTF_8));
        assertThat(changes).extracting(GitChange::path).containsExactly("new.java", "image.png", "한글\t파일.txt");
        assertThat(changes.getFirst().file().oldPath()).isEqualTo("old.java");
        assertThat(changes).extracting(change -> change.file().added()).containsExactly(3, 0, 7);
        assertThat(changes).extracting(change -> change.file().deleted()).containsExactly(2, 0, 1);
    }
}
