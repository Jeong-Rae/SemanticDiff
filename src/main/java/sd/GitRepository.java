package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

record GitRepository(Path root) {
    static GitRepository open(Path directory) throws IOException, InterruptedException {
        var output = run(directory, List.of("rev-parse", "--show-toplevel"));
        return new GitRepository(Path.of(new String(output, UTF_8).replaceFirst("\n$", "")));
    }

    String name() {
        return root.getFileName().toString();
    }

    String branch() throws IOException, InterruptedException {
        String branch = new String(run(root, List.of("branch", "--show-current")), UTF_8).strip();
        return branch.isEmpty() ? "HEAD" : branch;
    }

    List<GitChange> changes(ComparisonBase base) throws IOException, InterruptedException {
        return changes(base, root, List.of());
    }

    List<GitChange> changes(ComparisonBase base, Path directory, List<String> paths) throws IOException, InterruptedException {
        var args = new ArrayList<>(List.of("diff", "--raw", "--numstat", "--no-abbrev", "-z",
                "--no-ext-diff", "--no-textconv", "--no-color"));
        switch (base) {
            case WORK -> {}
            case STAGED -> args.add("--cached");
            case HEAD -> args.add("HEAD");
        }
        args.add("--");
        args.addAll(paths);
        // Resolve Git pathspecs relative to the caller, keeping output repository-relative.
        if (!paths.isEmpty()) args.add(1, "--no-relative");
        return GitDiffParser.parse(run(paths.isEmpty() ? root : directory, args));
    }

    byte[] before(GitChange change) throws IOException, InterruptedException {
        return change.isAddition() ? new byte[0] : blob(change.oldHash());
    }

    byte[] after(ComparisonBase base, GitChange change) throws IOException, InterruptedException {
        if (change.isDeletion()) return new byte[0];
        if (base == ComparisonBase.STAGED) return blob(change.hash());
        return readWorkingFile(root.resolve(change.path()));
    }

    private byte[] readWorkingFile(Path file) throws IOException {
        if (!file.getParent().toRealPath().startsWith(root)) {
            throw new IOException("저장소 경로가 변경되었습니다.");
        }
        if (Files.isSymbolicLink(file)) return Files.readSymbolicLink(file).toString().getBytes(UTF_8);
        try (var stream = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
            return stream.readAllBytes();
        }
    }

    private byte[] blob(String hash) throws IOException, InterruptedException {
        return run(root, List.of("cat-file", "blob", hash));
    }

    private static byte[] run(Path cwd, List<String> args) throws IOException, InterruptedException {
        var command = new ArrayList<>(List.of("git", "--no-optional-locks"));
        command.addAll(args);
        var process = new ProcessBuilder(command).directory(cwd.toFile()).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        byte[] output = process.getInputStream().readAllBytes();
        if (process.waitFor() != 0) throw new IOException("Git 비교 대상을 읽을 수 없습니다.");
        return output;
    }
}
