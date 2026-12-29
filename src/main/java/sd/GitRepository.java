package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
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

    List<Worktree> worktrees() throws IOException, InterruptedException {
        var output = new String(run(root, List.of("worktree", "list", "--porcelain", "-z")), UTF_8);
        return Arrays.stream(output.split("\0\0"))
                .filter(entry -> entry.startsWith("worktree "))
                .map(Worktree::parse)
                .filter(tree -> tree.head() != null && Files.isDirectory(Path.of(tree.path())))
                .toList();
    }

    List<Commit> log(String head, int offset, int limit) throws IOException, InterruptedException {
        if (head.matches("0+")) return List.of();
        String output = new String(run(root, List.of("log", "-z", "--format=%H%x00%h%x00%s",
                "--skip=" + offset, "-n", Integer.toString(limit), head, "--")), UTF_8);
        String[] fields = output.split("\0", -1);
        var commits = new ArrayList<Commit>();
        for (int i = 0; i + 2 < fields.length; i += 3) {
            commits.add(new Commit(fields[i], fields[i + 1], fields[i + 2]));
        }
        return commits;
    }

    record Commit(String id, String shortId, String subject) {}

    record Worktree(String path, String branch, String head) {
        static Worktree parse(String entry) {
            var fields = entry.split("\0");
            String path = fields[0].substring("worktree ".length());
            String branch = "HEAD";
            String head = null;
            for (String field : fields) {
                if (field.startsWith("branch refs/heads/")) branch = field.substring("branch refs/heads/".length());
                if (field.startsWith("HEAD ")) head = field.substring("HEAD ".length());
            }
            return new Worktree(path, branch, head);
        }
    }

    List<GitChange> changes(ComparisonBase base) throws IOException, InterruptedException {
        var args = new ArrayList<String>();
        if (base.commit() != null && base.against() == null) {
            args.addAll(List.of("diff-tree", "--find-renames", "--root", "--diff-merges=first-parent", "--no-commit-id", "-r"));
        } else {
            args.add("diff");
        }
        args.addAll(List.of("--raw", "--numstat", "--no-abbrev", "-z",
                "--no-ext-diff", "--no-textconv", "--no-color"));
        switch (base.mode()) {
            case "staged" -> args.add("--cached");
            case "head" -> args.add("HEAD");
            case "commit" -> {
                if (base.against() != null) args.add(base.against() + "^{commit}");
                args.add(base.commit() + "^{commit}");
            }
        }
        args.add("--");
        return GitDiffParser.parse(run(root, args));
    }

    byte[] before(GitChange change) throws IOException, InterruptedException {
        return change.isAddition() ? new byte[0] : blob(change.oldHash());
    }

    byte[] after(ComparisonBase base, GitChange change) throws IOException, InterruptedException {
        if (change.isDeletion()) return new byte[0];
        if (base.usesBlob()) return blob(change.hash());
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
