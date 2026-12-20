package sd;

import static java.nio.file.Files.writeString;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ReviewSessionTest {
    @Test
    void reviewsIndexAndWorkingTreeIndependently(@TempDir Path root) throws Exception {
        git(root, "init", "-q");
        Path file = root.resolve("notes.txt");
        writeString(file, "staged");
        git(root, "add", ".");
        writeString(file, "edited");
        var session = new ReviewSession(GitRepository.open(root));

        session.warmUp();
        var work = session.listFiles(ComparisonBase.WORK);
        var staged = session.listFiles(ComparisonBase.STAGED);
        var addition = session.openFile(ComparisonBase.STAGED, staged.files().getFirst().id(), staged.token());
        assertThat(addition.before()).isEmpty();
        assertThat(addition.after()).isEqualTo("staged");

        String id = work.files().getFirst().id();
        var edit = session.openFile(ComparisonBase.WORK, id, work.token());
        assertThat(edit.before()).isEqualTo("staged");
        assertThat(edit.after()).isEqualTo("edited");

        writeString(file, "second");
        session.listFiles(ComparisonBase.WORK);
        assertThat(session.openFile(ComparisonBase.WORK, id, work.token()).after()).isEqualTo("second");
        assertThatThrownBy(() -> session.openFile(ComparisonBase.WORK, "missing", work.token()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static void git(Path root, String... args) throws Exception {
        var command = new ProcessBuilder("git").directory(root.toFile()).inheritIO();
        command.command().addAll(java.util.List.of(args));
        assertThat(command.start().waitFor()).isZero();
    }
}
