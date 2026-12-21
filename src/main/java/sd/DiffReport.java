package sd;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import sd.Change.Range;
import sd.DiffOptions.Level;

record DiffReport(int schemaVersion, Comparison comparison, Stats stats, List<File> files) {
    record Comparison(String base, String target) {}
    record File(String path, String oldPath, String status, String language, String mode, String reason,
                Stats stats, List<Item> changes) {}
    record Item(String id, String kind, String node, String symbol, String parentId, Span before, Span after) {}
    record Span(int startLine, int endLine, Integer contextStartLine, List<String> lines) {
        static Span of(Range range, List<String> source, int context) {
            if (range == null) return null;
            if (source == null) return new Span(range.line(), range.endLine(), null, null);
            int start = Math.max(0, range.line() - 1 - context);
            int end = (int) Math.min(source.size(), (long) range.endLine() + context);
            return new Span(range.line(), range.endLine(), start + 1, source.subList(start, end));
        }
    }

    static final class Stats {
        int files, insert, update, move, delete, format;

        void count(String kind) {
            switch (kind) {
                case "insert" -> insert++;
                case "update" -> update++;
                case "move" -> move++;
                case "delete" -> delete++;
                case "format" -> format++;
                default -> throw new IllegalArgumentException(kind);
            }
        }
    }

    static DiffReport collect(ReviewSession session, List<GitChange> inputs, DiffOptions options)
            throws IOException, InterruptedException {
        var comparison = switch (options.base()) {
            case WORK -> new Comparison("index", "worktree");
            case STAGED -> new Comparison("HEAD", "index");
            case HEAD -> new Comparison("HEAD", "worktree");
        };
        var files = new ArrayList<File>();
        var total = new Stats();
        int next = 1;
        for (var input : inputs) {
            var file = input.file();
            boolean namesOnly = options.level() == Level.NAMES && !options.filtered();
            var diff = namesOnly ? null : session.compare(options.base(), input);
            var items = namesOnly ? List.<Item>of() : describe(diff, options, next);
            if (items.isEmpty() && options.filtered()) continue;
            next += items.size();
            var counts = new Stats();
            counts.files = 1;
            total.files++;
            for (var item : items) {
                counts.count(item.kind());
                total.count(item.kind());
            }
            files.add(new File(file.path(), file.oldPath(), status(file.status()),
                    file.path().endsWith(".java") ? "java" : "unknown", namesOnly ? null : diff.mode(),
                    namesOnly || diff.message().isEmpty() ? null : diff.message(), counts, items));
            if (options.quiet()) break;
        }
        return new DiffReport(1, comparison, total, files);
    }

    private static String status(String code) {
        return switch (code) {
            case "A" -> "added";
            case "D" -> "deleted";
            case "R" -> "renamed";
            case "C" -> "copied";
            case "T" -> "typechanged";
            case "U" -> "unmerged";
            default -> "modified";
        };
    }

    private static List<Item> describe(DiffResponse diff, DiffOptions options, int firstId) {
        var selected = new ArrayList<Change>();
        for (var change : diff.changes()) {
            if (options.matches(change.kind(), change.symbol())) selected.add(change);
        }
        for (var row : diff.rows()) {
            if (row.kind().equals("equal")) continue;
            if (row.kind().equals("format") ? !options.includeFormat() : !diff.mode().equals("text")) continue;
            if (options.matches(row.kind(), null)) {
                selected.add(new Change(row.kind(), "", line(row.left()), line(row.right()), "line", null));
            }
        }
        boolean detail = options.level() == Level.DETAIL;
        var left = detail ? diff.before().lines().toList() : null;
        var right = detail ? diff.after().lines().toList() : null;
        var moves = new ArrayList<Integer>();
        for (int i = 0; i < selected.size(); i++) {
            if (selected.get(i).kind().equals("move")) moves.add(i);
        }
        var items = new ArrayList<Item>();
        for (var change : selected) {
            String parent = null;
            int smallest = Integer.MAX_VALUE;
            for (int index : moves) {
                var move = selected.get(index);
                if (contains(move.before(), change.before()) && contains(move.after(), change.after())) {
                    int size = move.before().end() - move.before().start();
                    if (size < smallest) {
                        smallest = size;
                        parent = "c" + (firstId + index);
                    }
                }
            }
            items.add(new Item("c" + (firstId + items.size()), change.kind(), change.node(), change.symbol(),
                    parent, Span.of(change.before(), left, options.context()), Span.of(change.after(), right, options.context())));
        }
        return items;
    }

    private static Range line(Integer number) {
        return number == null ? null : new Range(0, 0, number, number);
    }

    private static boolean contains(Range outer, Range inner) {
        return outer != null && inner != null && inner.end() > 0 && outer.start() <= inner.start()
                && outer.end() >= inner.end() && !outer.equals(inner);
    }
}
