package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

final class GitRepository {
    private final Path root;
    private final DiffCache cache = new DiffCache();
    private record Listing(String token, Map<String, Entry> entries) {}
    private final Map<String, Listing> listings = new ConcurrentHashMap<>();

    GitRepository() throws IOException, InterruptedException {
        root = Path.of(new String(run(Path.of("."), List.of("rev-parse", "--show-toplevel")), UTF_8)
                .replaceFirst("\n$", ""));
    }

    void warmUp() {
        Thread.startVirtualThread(() -> {
            try {
                for (var entry : entries("work").stream().limit(16).toList()) {
                    try {
                        compare("work", entry);
                    } catch (IOException | RuntimeException ignored) {
                        // A file may disappear. An explicit request will retry it.
                    }
                }
            } catch (IOException ignored) {
                // Startup is best effort. The files API reports repository errors.
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
    }

    FilesResponse files(String base) throws IOException, InterruptedException {
        String branch = new String(run(root, List.of("branch", "--show-current")), UTF_8).strip();
        var changes = entries(base);
        var listing = new Listing(UUID.randomUUID().toString(), changes.stream()
                .collect(Collectors.toMap(entry -> entry.file.id(), entry -> entry, (first, next) -> first)));
        listings.put(base, listing);
        return new FilesResponse(root.getFileName().toString(), branch.isEmpty() ? "HEAD" : branch,
                changes.stream().map(Entry::file).toList(), listing.token);
    }

    DiffResponse diff(String base, String id, String token) throws IOException, InterruptedException {
        var listing = listings.get(base);
        var entry = listing != null && listing.token.equals(token)
                ? listing.entries.get(id)
                : entries(base).stream().filter(e -> e.file.id().equals(id)).findFirst().orElse(null);
        if (entry == null) throw new IllegalArgumentException("변경 목록을 새로 고쳐 주세요.");
        return compare(base, entry);
    }

    private DiffResponse compare(String base, Entry entry) throws IOException, InterruptedException {
        String path = entry.file.path();
        if (entry.file.status().equals("U")) {
            return DiffResponse.unavailable("병합 충돌을 해결한 뒤 비교할 수 있습니다.");
        }
        if (entry.oldMode.equals("160000") || entry.mode.equals("160000")) {
            return DiffResponse.unavailable("서브모듈 변경입니다.");
        }
        byte[] after;
        if (entry.mode.equals("000000")) {
            after = new byte[0];
        } else if (base.equals("staged")) {
            after = blob(entry.hash);
        } else {
            Path file = root.resolve(path);
            if (!file.getParent().toRealPath().startsWith(root)) {
                throw new IOException("저장소 경로가 변경되었습니다.");
            }
            if (Files.isSymbolicLink(file)) {
                after = Files.readSymbolicLink(file).toString().getBytes(UTF_8);
            } else {
                try (var stream = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
                    after = stream.readAllBytes();
                }
            }
        }
        return cache.get(path, entry.oldHash, after, () -> {
            byte[] before = entry.oldMode.equals("000000") ? new byte[0] : blob(entry.oldHash);
            return DiffResponse.compare(path, before, after);
        });
    }

    private byte[] blob(String hash) throws IOException, InterruptedException {
        return run(root, List.of("cat-file", "blob", hash));
    }

    private record Entry(FileResponse file, String oldMode, String mode, String oldHash, String hash) {}

    private List<Entry> entries(String base) throws IOException, InterruptedException {
        var args = new ArrayList<>(List.of("diff", "--raw", "--numstat", "--no-abbrev", "-z",
                "--no-ext-diff", "--no-textconv", "--no-color"));
        switch (base) {
            case "work" -> {}
            case "staged" -> args.add("--cached");
            case "head" -> args.add("HEAD");
            default -> throw new IllegalArgumentException("비교 기준을 확인해 주세요.");
        }
        args.add("--");
        String[] fields = new String(run(root, args), UTF_8).split("\0");
        // Git writes all raw entries first, followed by numstat in the same order.
        int stats = 0;
        while (stats < fields.length && fields[stats].startsWith(":")) {
            stats += renamed(fields[stats]) ? 3 : 2;
        }
        var entries = new ArrayList<Entry>();
        int end = stats;
        for (int i = 0; i < end;) {
            String header = fields[i++];
            String[] meta = header.substring(1).split(" ");
            String oldPath = fields[i++];
            String path = renamed(header) ? fields[i++] : oldPath;
            String[] counts = fields[stats++].split("\t", 3);
            if (counts[2].isEmpty()) stats += 2;
            String status = header.startsWith("::") ? "U" : meta[4].substring(0, 1);
            String id = Base64.getUrlEncoder().withoutPadding().encodeToString((status + path).getBytes(UTF_8));
            var file = new FileResponse(id, path, oldPath, status, count(counts[0]), count(counts[1]));
            entries.add(new Entry(file, meta[0], meta[1], meta[2], meta[3]));
        }
        return entries;
    }

    private static boolean renamed(String header) {
        return header.matches(".* [RC][0-9]+");
    }

    private static int count(String value) {
        return value.equals("-") ? 0 : Integer.parseInt(value);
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
